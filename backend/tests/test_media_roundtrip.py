"""Opt-in local media check using a preinstalled checkpoint and a synthetic lecture."""
import os

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.middleware.auth import get_current_user


@pytest.mark.skipif(not (os.getenv("NARRATION_FFMPEG") and os.getenv("WHISPER_MODEL_PATH")),
                    reason="requires configured offline media tools")
@pytest.mark.parametrize("kind, mime", [("podcast", "audio/wav"), ("slides", "video/mp4")])
def test_render_and_transcribe_local_lecture(kind, mime, monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_current_user, lambda: {"uid": "media-test"})
    with TestClient(app) as client:
        rendered = client.post("/api/studio/narration", json={"kind": kind, "sections": [
            {"heading": "Introduction", "text": "Plants need water and sunlight to grow."},
        ]})
        assert rendered.status_code == 200, rendered.text[:100]
        assert rendered.headers["content-type"] == mime
        captions = client.post("/api/upload/transcription?consent=true", content=rendered.content,
                               headers={"Content-Type": mime})
        assert captions.status_code == 200, captions.text
        assert "-->" in captions.text and "water" in captions.text.lower()
