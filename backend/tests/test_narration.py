import io
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.middleware.auth import get_current_user
from app.routes import narration


URL = "/api/studio/narration"
SCRIPT = {"kind": "podcast", "sections": [
    {"heading": "Water", "text": "Ice melts."},
    {"heading": "Steam", "text": "Water boils."},
]}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("NARRATION_FFMPEG", raising=False)
    app = FastAPI()
    app.include_router(narration.router, prefix="/api")
    with TestClient(app) as client:
        assert client.post(URL, json=SCRIPT).status_code in (401, 403)
        app.dependency_overrides[get_current_user] = lambda: {"uid": "student"}
        yield client


def test_unavailable_and_invalid(client):
    assert client.post(URL, json=SCRIPT).status_code == 503
    for change in [{"kind": "note"}, {"sections": []}, {"sections": SCRIPT["sections"] * 7},
                   {"sources": ["private"]}, {"sections": [{"heading": "private", "text": " "}]},
                   {"sections": [{"heading": "private", "text": "a" * 6001}]}]:
        result = client.post(URL, json={**SCRIPT, **change})
        assert result.status_code == 422
        assert "private" not in result.text
    assert client.post(URL, json={"secret": "a" * 270000}).status_code == 413


def test_busy_and_timeout(client, monkeypatch):
    monkeypatch.setenv("NARRATION_FFMPEG", sys.executable)
    monkeypatch.setattr(narration, "LIMITER", sys.executable)
    with narration.slot:
        assert client.post(URL, json=SCRIPT).status_code == 429

    folders = []

    def timeout(command, **kwargs):
        folders.append(kwargs["cwd"])
        assert "Water" not in str(command)
        assert "Water" in (folders[0] / "speech.txt").read_text()
        raise subprocess.TimeoutExpired("private", 1)

    monkeypatch.setattr(subprocess, "run", timeout)
    response = client.post(URL, json=SCRIPT)
    assert response.status_code == 504
    assert "private" not in response.text
    assert not folders[0].exists()
    assert not narration.slot.locked()


@pytest.mark.skipif(not all((shutil.which("ffmpeg"), shutil.which("ffprobe"),
                             Path(narration.FONT).is_file(), Path(narration.LIMITER).is_file())),
                    reason="needs Linux media tools and DejaVu Sans Mono")
def test_real_media(client, monkeypatch, tmp_path):
    ffmpeg = shutil.which("ffmpeg")
    if b" flite " not in subprocess.check_output([ffmpeg, "-hide_banner", "-filters"]):
        pytest.skip("needs Flite")
    monkeypatch.setenv("NARRATION_FFMPEG", ffmpeg)
    audio = client.post(URL, json=SCRIPT)
    assert audio.status_code == 200
    assert audio.headers["cache-control"] == "no-store"
    assert "attachment" in audio.headers["content-disposition"]
    with wave.open(io.BytesIO(audio.content)) as wav:
        duration = wav.getnframes() / wav.getframerate()
        assert duration > 1
        assert any(wav.readframes(wav.getnframes()))
    video = client.post(URL, json={**SCRIPT, "kind": "slides"})
    assert video.status_code == 200
    ends = [float(t) for t in video.headers["X-Section-Ends"].split(",")]
    assert 0 < ends[0] < ends[1] == pytest.approx(duration)
    assert audio.headers["X-Section-Ends"] == video.headers["X-Section-Ends"]
    path = tmp_path / "slides.mp4"
    path.write_bytes(video.content)
    probe = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                     "stream=codec_name,duration", "-of", "csv=p=0", path], text=True)
    assert {line.split(",")[0] for line in probe.splitlines()} == {"h264", "aac"}
    for line in probe.splitlines():
        assert float(line.split(",")[1]) == pytest.approx(duration, abs=0.6)
    frames = [subprocess.check_output([
        ffmpeg, "-v", "error", "-ss", str(t), "-i", path, "-frames:v", "1",
        "-pix_fmt", "gray", "-f", "rawvideo", "-",
    ]) for t in (0, duration - 0.5)]
    assert all(frame.count(255) > 100 for frame in frames)
    assert sum(abs(a - b) > 100 for a, b in zip(*frames)) > 500
