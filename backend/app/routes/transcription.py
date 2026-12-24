"""Ephemeral, authenticated caption generation. No model names or remote fallbacks."""
import asyncio
import os
import shutil
import signal
import wave
from contextlib import suppress
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from app.middleware.rate_limit import enforce_account_limit

router = APIRouter(dependencies=[Depends(enforce_account_limit)])
MAX_BYTES = 25 * 1024 * 1024
MAX_SECONDS = 600
UNAVAILABLE = "Local transcription is unavailable. Import SRT or VTT captions instead."
INVALID = "Choose a playable WAV, MP3, M4A or MP4 file with audio."
_slot = asyncio.Lock()


def _model():
    path = Path(os.getenv("WHISPER_MODEL_PATH", ""))
    with suppress(OSError):
        if (os.name == "posix" and path.is_absolute() and path.suffix == ".pt"
                and path.is_file() and os.access(path, os.R_OK) and path.stat().st_size
                and shutil.which("ffmpeg") and shutil.which("whisper")):
            return path
    return None


@router.get("/upload/transcription")
async def configuration(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"configured": _model() is not None}


async def _run(args: list[str], directory: Path, timeout: float):
    devnull = asyncio.subprocess.DEVNULL
    process = await asyncio.create_subprocess_exec(
        *args, cwd=directory, start_new_session=True, stdin=devnull, stdout=devnull,
        stderr=devnull, env={"PATH": os.environ["PATH"], "HOME": str(directory)},
    )
    try:
        return await asyncio.wait_for(process.wait(), timeout)
    except asyncio.TimeoutError:
        raise HTTPException(504, "Transcription timed out. Try a shorter clip.") from None
    finally:
        if process.returncode is None:
            # Whisper may have spawned its own decoder.
            with suppress(ProcessLookupError):
                os.killpg(process.pid, signal.SIGKILL)
            await asyncio.wait_for(process.wait(), 5)


async def _receive(request: Request, target: Path):
    length = request.headers.get("content-length", "0")
    if len(length) > 18 or not length.isdecimal() or int(length) > MAX_BYTES:
        raise HTTPException(413, "Choose a recording up to 25 MiB.")
    with target.open("wb") as stream:
        async for chunk in request.stream():
            if stream.tell() + len(chunk) > MAX_BYTES:
                raise HTTPException(413, "Choose a recording up to 25 MiB.")
            stream.write(chunk)
    with target.open("rb") as stream:
        header = stream.read(12)
    mime = request.headers.get("content-type")
    if mime in ("audio/wav", "audio/x-wav") and header[:4] == b"RIFF" and header[8:] == b"WAVE":
        return ["-f", "wav"]
    if mime == "audio/mpeg" and (header.startswith(b"ID3") or int.from_bytes(header[:2], "big") & 0xffe0 == 0xffe0):
        return ["-f", "mp3"]
    if mime in ("video/mp4", "audio/mp4", "audio/x-m4a") and header[4:8] == b"ftyp":
        return ["-f", "mov", "-enable_drefs", "0", "-use_absolute_path", "0"]
    raise HTTPException(415, INVALID)


async def _captions(request: Request, directory: Path, model: Path):
    # Force a single demuxer, never let FFmpeg auto-detect playlists or URLs.
    options = await asyncio.wait_for(_receive(request, directory / "source"), 60)
    failed = await _run([
        "ffmpeg", "-nostdin", "-xerror", "-protocol_whitelist", "file", *options,
        "-threads", "1", "-i", "source", "-map", "0:a:0", "-map_metadata", "-1",
        "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
        "-fs", str((MAX_SECONDS + 1) * 32000), "clip.wav",
    ], directory, 30)
    if failed:
        raise HTTPException(422, INVALID)
    with wave.open(str(directory / "clip.wav")) as audio:
        if not audio.getnframes():
            raise HTTPException(422, INVALID)
        if audio.getnframes() > MAX_SECONDS * 16000:
            raise HTTPException(413, "Split the recording into clips of 10 minutes or less.")
    failed = await _run([
        "whisper", "clip.wav", "--model", str(model), "--output_format", "srt",
        "--device", "cpu", "--threads", "2", "--fp16", "False", "--verbose", "False",
    ], directory, 300)
    result = directory / "clip.srt"
    if failed or not result.is_file():
        raise HTTPException(503, UNAVAILABLE)
    if result.stat().st_size > 400_000:
        raise HTTPException(413, "Caption output too large. Try a shorter clip.")
    captions = result.read_text(encoding="utf-8")
    if "-->" not in captions:
        raise HTTPException(422, "No captions found. Try a clearer recording.")
    return Response(captions, media_type="text/plain", headers={"Cache-Control": "no-store"})


@router.post("/upload/transcription")
async def transcribe(request: Request):
    if request.query_params.getlist("consent") != ["true"]:
        raise HTTPException(400, "Consent is required to process the recording.")
    model = _model()
    if not model:
        raise HTTPException(503, UNAVAILABLE)
    if _slot.locked():
        raise HTTPException(429, "Transcription is busy. Try again later.", headers={"Retry-After": "30"})
    async with _slot:
        try:
            with TemporaryDirectory() as directory:
                return await _captions(request, Path(directory), model)
        except asyncio.TimeoutError:
            raise HTTPException(408, "Recording upload timed out.") from None
        except (OSError, UnicodeError, EOFError, wave.Error):
            raise HTTPException(503, UNAVAILABLE) from None
