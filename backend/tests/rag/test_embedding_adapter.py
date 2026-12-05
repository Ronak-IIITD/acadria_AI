import asyncio
import json

import httpx
import pytest

from app.rag.contracts import ChunkSpan, IndexedChunk, SourceRef, VersionMetadata
from app.rag.embeddings import GeminiEmbeddingAdapter


def metadata():
    return VersionMetadata(
        source=SourceRef(document_id="doc", source_version="v1"), filename="notes.txt",
        mime_type="text/plain", byte_size=10, content_sha256="a" * 64,
        index_config_sha256="b" * 64, parser_version="p1", chunker_version="c1",
        tokenizer_id="cl100k_base", embedding_model="models/gemini-embedding-001",
    )


def children(count):
    meta = metadata()
    return tuple(IndexedChunk(
        chunk_id=f"c-{i}", source=meta.source, kind="child", parent_id="parent",
        spans=(ChunkSpan(source=meta.source, block_id="b", char_start=0, char_end=5),),
        retrieval_text=f"Evidence {i}", token_count=3,
    ) for i in range(count))


def vector(first=2.0):
    return {"values": [first] + [0.0] * 767}


def test_real_batch_contract_order_dimensions_tasks_and_normalization():
    requests = []

    def handler(request):
        requests.append(request)
        assert request.headers["x-goog-api-key"] == "synthetic-key"
        body = json.loads(request.content)
        if request.url.path.endswith(":batchEmbedContents"):
            assert len(body["requests"]) <= 2
            for entry in body["requests"]:
                assert entry["model"] == metadata().embedding_model
                assert entry["embedContentConfig"] == {
                    "taskType": "RETRIEVAL_DOCUMENT", "outputDimensionality": 768,
                    "autoTruncate": False,
                }
            return httpx.Response(200, json={"embeddings": [vector()] * len(body["requests"])})
        assert body["embedContentConfig"]["taskType"] == "RETRIEVAL_QUERY"
        return httpx.Response(200, json={"embedding": vector()})

    async def scenario():
        adapter = GeminiEmbeddingAdapter("synthetic-key", batch_size=2,
                                         transport=httpx.MockTransport(handler))
        outcomes = await adapter.embed_chunks(children(3), metadata())
        assert [e.chunk_id for e in outcomes] == ["c-0", "c-1", "c-2"]
        assert all(e.vector[0] == 1.0 and len(e.vector) == 768 for e in outcomes)
        query = await adapter.embed_query("What is the evidence?", metadata())
        assert query.vector[0] == 1.0

    asyncio.run(scenario())
    assert len(requests) == 3


@pytest.mark.parametrize("bad", [
    {"embeddings": []}, {"embeddings": [{"values": [1]}]},
    {"embeddings": [{"values": [0.0] * 768}]}, {"unknown": "private upstream text"},
])
def test_bad_provider_output_never_becomes_a_ready_vector(bad):
    async def scenario():
        adapter = GeminiEmbeddingAdapter("key", transport=httpx.MockTransport(
            lambda request: httpx.Response(200, json=bad)))
        [outcome] = await adapter.embed_chunks(children(1), metadata())
        assert outcome.vector is None and outcome.error_code == "embedding_invalid_response"
    asyncio.run(scenario())


def test_missing_key_and_permanent_http_error_do_not_retry_or_leak():
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(403, text="PRIVATE_UPSTREAM_BODY")

    async def scenario():
        no_key = GeminiEmbeddingAdapter(None, transport=httpx.MockTransport(handler))
        [missing] = await no_key.embed_chunks(children(1), metadata())
        assert missing.error_code == "embedding_unavailable"
        assert await no_key.embed_query("question", metadata()) is None
        assert calls == []
        adapter = GeminiEmbeddingAdapter("key", transport=httpx.MockTransport(handler))
        [failed] = await adapter.embed_chunks(children(1), metadata())
        assert failed.error_code == "embedding_configuration"
        assert "PRIVATE" not in failed.model_dump_json()

    asyncio.run(scenario())
    assert len(calls) == 1


def test_transient_retry_is_bounded_and_cancellation_propagates():
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(503)

    async def scenario():
        adapter = GeminiEmbeddingAdapter("key", max_attempts=2, retry_delay=0,
                                         transport=httpx.MockTransport(handler))
        [failed] = await adapter.embed_chunks(children(1), metadata())
        assert failed.error_code == "embedding_unavailable"
        assert len(calls) == 2
        async def waiting(request):
            raise asyncio.CancelledError()
        cancelled = GeminiEmbeddingAdapter("key", transport=httpx.MockTransport(waiting))
        with pytest.raises(asyncio.CancelledError):
            await cancelled.embed_chunks(children(1), metadata())

    asyncio.run(scenario())


def test_timeout_and_untrusted_model_path_are_rejected():
    async def slow(request):
        await asyncio.sleep(1)
        return httpx.Response(200, json={"embeddings": [vector()]})

    async def scenario():
        adapter = GeminiEmbeddingAdapter("key", timeout_seconds=.01, max_attempts=1,
                                         transport=httpx.MockTransport(slow))
        [failed] = await adapter.embed_chunks(children(1), metadata())
        assert failed.error_code == "embedding_timeout"
        bad = metadata().model_copy(update={"embedding_model": "models/../../outside"})
        with pytest.raises(ValueError, match="model"):
            await adapter.embed_chunks(children(1), bad)

    asyncio.run(scenario())


def test_queued_batches_receive_their_own_bounded_request_budget():
    async def handler(request):
        await asyncio.sleep(.12)
        return httpx.Response(200, json={"embeddings": [vector()]})

    async def scenario():
        adapter = GeminiEmbeddingAdapter("key", timeout_seconds=.2, max_attempts=1,
                                         batch_size=1, concurrency=1,
                                         transport=httpx.MockTransport(handler))
        outcomes = await adapter.embed_chunks(children(3), metadata())
        assert all(outcome.vector is not None for outcome in outcomes)

    asyncio.run(scenario())
