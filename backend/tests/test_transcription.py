import asyncio
import io
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.middleware.auth import get_current_user
from app.routes import transcription as media

URL = "/api/upload/transcription"
POST = URL + "?consent=true"
HEADERS = {"content-type": "audio/wav"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("WHISPER_MODEL_PATH", raising=False)
    app = FastAPI()
    app.include_router(media.router, prefix="/api")
    with TestClient(app) as client:
        assert client.get(URL).status_code in (401, 403)
        assert client.post(POST).status_code in (401, 403)
        app.dependency_overrides[get_current_user] = lambda: {"uid": "student"}
        yield client


def test_consent_and_owner_quota(client, monkeypatch):
    monkeypatch.setenv("WHISPER_MODEL_PATH", "/" + "x" * 300 + ".pt")
    assert client.get(URL).json() == {"configured": False}
    monkeypatch.setenv("WHISPER_MODEL_PATH", "tiny")
    assert client.get(URL).json() == {"configured": False}
    assert client.post(URL).status_code == 400
    for _ in range(9):
        assert client.post(POST).status_code == 503
    assert client.post(POST).status_code == 429
    client.app.dependency_overrides[get_current_user] = lambda: {"uid": "other"}
    assert client.post(POST).status_code == 503


@pytest.fixture
def configured(client, tmp_path, monkeypatch):
    model = tmp_path / "tiny.pt"
    model.write_bytes(b"synthetic")
    monkeypatch.setenv("WHISPER_MODEL_PATH", str(model))
    whisper = tmp_path / "whisper"
    whisper.write_text(f"""#!{sys.executable}
import pathlib, sys
assert sys.argv[sys.argv.index('--model') + 1] == {str(model)!r}
assert pathlib.Path('clip.wav').read_bytes().startswith(b'RIFF')
pathlib.Path({str(tmp_path / 'location')!r}).write_text(str(pathlib.Path.cwd()))
pathlib.Path('clip.srt').write_text('1\\n00:00:00,000 --> 00:00:00,500\\nExample')
""")
    whisper.chmod(0o700)
    monkeypatch.setenv("PATH", f"{tmp_path}:/usr/bin:/bin")
    return client


def test_reject_playlist_and_bound_stream(client, monkeypatch, tmp_path):
    # Validation precedes decoding, even on test hosts without the optional binaries.
    monkeypatch.setattr(media, "_model", lambda: tmp_path / "unused.pt")
    monkeypatch.setattr(media, "_run", lambda *args: pytest.fail("Invalid media reached a decoder"))
    for data in (b"#EXTM3U\nhttps://invalid.test", b"file:///secret", b""):
        assert client.post(POST, content=data, headers=HEADERS).status_code == 415
    monkeypatch.setattr(media, "MAX_BYTES", 4)
    assert client.post(POST, content=iter([b"123", b"45"]), headers=HEADERS).status_code == 413


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="optional local FFmpeg")
def test_decode_and_discard(configured, tmp_path, monkeypatch):
    data = io.BytesIO()
    with wave.open(data, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", ""))
        wav.writeframes(bytes(32000))
    response = configured.post(POST, content=data.getvalue(), headers=HEADERS)
    assert response.status_code == 200
    assert "Example" in response.text
    assert response.headers["cache-control"] == "no-store"
    assert not Path((tmp_path / "location").read_text()).exists()
    monkeypatch.setattr(media, "MAX_SECONDS", 0)
    assert configured.post(POST, content=data.getvalue(), headers=HEADERS).status_code == 413


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="optional local FFmpeg")
def test_video_with_audio(configured, tmp_path):
    video = tmp_path / "test.mp4"
    subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=size=64x64",
        "-f", "lavfi", "-i", "sine", "-t", "1", "-c:v", "mpeg4", "-c:a", "aac", str(video),
    ], check=True, timeout=10)
    response = configured.post(POST, content=video.read_bytes(), headers={"content-type": "video/mp4"})
    assert response.status_code == 200
    assert "Example" in response.text


def test_timeout(tmp_path):
    with pytest.raises(HTTPException) as error:
        asyncio.run(media._run([sys.executable, "-c", "import time; time.sleep(30)"], tmp_path, 0.1))
    assert error.value.status_code == 504
