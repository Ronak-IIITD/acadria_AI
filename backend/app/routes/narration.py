"""Transient English speech and slide exports. No library reads or saved media."""
import os
import subprocess
import textwrap
import time
import wave
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from app.middleware.rate_limit import enforce_account_limit
from app.routes.library import LibraryRoute, _user


router = APIRouter(prefix="/studio", route_class=LibraryRoute,
                   dependencies=[Depends(_user), Depends(enforce_account_limit)])
slot = Lock()
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
LIMITER = "/usr/bin/prlimit"
RATE = 16000
UNAVAILABLE = "Offline narration is unavailable."


class Section(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)
    heading: str = Field(min_length=1, max_length=160)
    text: str = Field(min_length=1, max_length=3000)


class Narration(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    kind: Literal["slides", "podcast"]
    sections: list[Section] = Field(min_length=1, max_length=12)


def _render(script: Narration, folder: Path) -> Response:
    video = script.kind == "slides"
    ffmpeg = os.getenv("NARRATION_FFMPEG", "")
    if (not os.path.isabs(ffmpeg) or not os.path.isfile(ffmpeg)
            or not os.access(ffmpeg, os.X_OK) or not os.access(LIMITER, os.X_OK)
            or (video and not os.path.isfile(FONT))):
        raise HTTPException(503, UNAVAILABLE)
    deadline = time.monotonic() + 25

    def run(*args: str):
        subprocess.run(
            [LIMITER, "--core=0", "--cpu=20", "--as=1073741824", "--fsize=16777216",
             "--", ffmpeg, "-nostdin", "-v", "error", "-xerror", "-cpucount", "1",
             "-filter_threads", "1", *args],
            timeout=max(0, deadline - time.monotonic()), check=True, cwd=folder,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            env={"HOME": str(folder), "LANG": "C.UTF-8"},
        )

    filters = []
    ends = []
    audio = folder / "speech.wav"
    with wave.open(str(audio), "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", ""))
        for i, section in enumerate(script.sections):
            # Private text stays out of argv and FFmpeg filter syntax.
            (folder / "speech.txt").write_text(f"{section.heading}. {section.text}", encoding="utf8")
            run("-f", "lavfi", "-i", "flite=textfile=speech.txt:voice=slt",
                "-ar", str(RATE), "-ac", "1", "-f", "s16le", "-y", "part.pcm")
            part = folder / "part.pcm"
            start = wav.tell() / RATE
            if start + part.stat().st_size / (2 * RATE) > 300:
                raise HTTPException(422, "Narration exceeds five minutes.")
            frames = part.read_bytes()
            if not any(frames):
                raise HTTPException(503, UNAVAILABLE)
            wav.writeframes(frames)
            ends.append(str(wav.tell() / RATE))
            if video:
                timing = f"enable='gte(t,{start})*lt(t,{wav.tell() / RATE})'"
                for name, value, width, rows, size, y, color in (
                    ("heading", section.heading, 46, 2, 40, 52, "0x87e8d3"),
                    ("body", section.text, 62, 13, 30, 174, "white"),
                ):
                    lines = textwrap.wrap(" ".join(value.split()), width)
                    if len(lines) > rows:
                        raise HTTPException(422, "Split long slides before exporting.")
                    filename = f"{name}{i}.txt"
                    (folder / filename).write_text("\n".join(lines), encoding="utf8")
                    filters.append(f"drawtext=fontfile={FONT}:textfile={filename}:expansion=none:"
                                   f"fontcolor={color}:fontsize={size}:line_spacing=8:x=64:y={y}:{timing}")

    output = audio
    if video:
        output = folder / "slides.mp4"
        run("-f", "lavfi", "-i", "color=c=0x112238:s=1280x720:r=4", "-i", audio.name,
            "-vf", ",".join(filters), "-c:v", "libx264", "-threads:v", "1",
            "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac",
            "-t", str(wav.tell() / RATE), output.name)
        if not output.stat().st_size:
            raise HTTPException(503, UNAVAILABLE)
    return Response(output.read_bytes(), media_type="video/mp4" if video else "audio/wav",
                     headers={"Content-Disposition": f'attachment; filename="{script.kind}{output.suffix}"',
                              "X-Section-Ends": ",".join(ends),
                              "X-Content-Type-Options": "nosniff"})


@router.post("/narration", response_class=Response)
def narrate(script: Narration):
    if sum(len(s.heading) + len(s.text) for s in script.sections) > 6000:
        raise HTTPException(422, "Use at most 6,000 characters.")
    if any("\0" in s.heading + s.text or not any(c.isascii() and c.isalnum() for c in s.text)
           for s in script.sections):
        raise HTTPException(422, "Use English text for narration.")
    if not slot.acquire(blocking=False):
        raise HTTPException(429, "Narration is busy. Try again shortly.")
    try:
        with TemporaryDirectory() as directory:
            return _render(script, Path(directory))
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "Narration timed out.") from None
    except (OSError, subprocess.CalledProcessError):
        raise HTTPException(503, UNAVAILABLE) from None
    finally:
        slot.release()
