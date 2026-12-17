"""
RAG Storage Abstraction Layer

Provides a unified interface for RAG document storage with multiple backends:
- LocalJSONStorage: Development/local testing (uses JSON file)
- PostgresVectorStorage: Production (uses PostgreSQL + pgvector)

This allows the same RAG service code to work in both environments.
"""

import asyncio
import json
import logging
import os
import tempfile
from abc import ABC, abstractmethod
from typing import List, Dict, Any, Optional
from dataclasses import dataclass
from pathlib import Path
from contextlib import contextmanager

logger = logging.getLogger(__name__)


@dataclass
class DocumentChunk:
    """Represents a document chunk with embedding."""
    content: str
    embedding: Optional[List[float]]
    document_id: str
    filename: str
    chunk_index: int
    total_chunks: int
    content_type: str  # "document" or "highlight"
    user_id: str
    # Optional highlight-specific fields
    highlight_color: Optional[str] = None
    highlight_count: Optional[int] = None


@dataclass
class ChatMessage:
    """Represents a chat message."""
    role: str  # "user" or "assistant"
    content: str
    timestamp: float


class RAGStorage(ABC):
    """Abstract base class for RAG storage backends."""

    @abstractmethod
    async def check_ready(self) -> None:
        """Raise if the backing store cannot serve requests."""

    @abstractmethod
    async def add_chunks(self, chunks: List[DocumentChunk], user_id: str) -> None:
        """Add document chunks to storage."""
        pass

    @abstractmethod
    async def get_chunks(self, user_id: str) -> List[DocumentChunk]:
        """Get all chunks for a user."""
        pass

    @abstractmethod
    async def remove_document_chunks(self, document_id: str, user_id: str) -> int:
        """Remove all chunks for a document. Returns count removed."""
        pass

    @abstractmethod
    async def clear_user_chunks(self, user_id: str) -> None:
        """Clear all chunks for a user."""
        pass

    @abstractmethod
    async def get_chunk_count(self, user_id: str) -> int:
        """Get total chunk count for a user."""
        pass

    @abstractmethod
    async def get_document_info(self, user_id: str) -> Dict[str, Any]:
        """Get document info for debugging."""
        pass

    # Chat history methods
    @abstractmethod
    async def add_chat_messages(self, messages: List[ChatMessage], user_id: str) -> None:
        """Add chat messages to history."""
        pass

    @abstractmethod
    async def get_chat_history(self, user_id: str, limit: int = 6) -> List[ChatMessage]:
        """Get recent chat history for a user."""
        pass

    @abstractmethod
    async def clear_chat_history(self, user_id: str) -> None:
        """Clear chat history for a user."""
        pass


def get_data_dir() -> Path:
    """Shared root for the legacy index and originals on a persistent volume."""
    return Path(os.getenv("ACADIRA_DATA_DIR") or Path(__file__).resolve().parents[2] / "data")


def sync_directory(directory: Path) -> None:
    """Persist directory entry changes after replace or unlink on POSIX hosts."""
    if hasattr(os, "O_DIRECTORY"):
        descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)


@contextmanager
def _writer_lock(path: Path):
    # The data file itself is replaced at commit. Its inode cannot be the lock.
    # Closing the sidecar releases the OS lock, including on process failure.
    with path.open("a+b") as lock:
        if os.name == "nt":
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        yield


class LocalJSONStorage(RAGStorage):
    """Small local deployments on a single filesystem with reliable file locks."""

    def __init__(self, storage_file: Optional[str] = None):
        self.storage_file = str(storage_file or get_data_dir() / "rag_storage.json")
        self._load_state()  # Fail at startup if an existing snapshot is unreadable.

    async def check_ready(self) -> None:
        await asyncio.to_thread(self._load_state)

    def _load_state(self):
        # Readers see either the old or new complete snapshot after atomic rename.
        try:
            with open(self.storage_file, encoding="utf-8") as stream:
                state = json.load(stream)
            if not isinstance(state, dict) or set(state) != {"documents", "chat_history"}:
                raise ValueError
            documents = {}
            for owner, chunks in state["documents"].items():
                if not isinstance(chunks, list):
                    raise ValueError
                documents[owner] = [DocumentChunk(**chunk) for chunk in chunks]
                if any(chunk.user_id != owner for chunk in documents[owner]):
                    raise ValueError
            history = {}
            for owner, messages in state["chat_history"].items():
                if not isinstance(messages, list):
                    raise ValueError
                history[owner] = [
                    ChatMessage(**{"timestamp": float(index), **msg})
                    for index, msg in enumerate(messages)
                ]
            return documents, history
        except FileNotFoundError:
            return {}, {}
        except (ValueError, TypeError, AttributeError):
            raise RuntimeError("Invalid RAG snapshot. Restore a valid backup before writing.") from None

    def _save_state(self, documents, history) -> None:
        path = Path(self.storage_file)
        state = {
            "documents": {owner: [vars(chunk) for chunk in chunks] for owner, chunks in documents.items()},
            "chat_history": {owner: [vars(msg) for msg in messages] for owner, messages in history.items()},
        }
        descriptor, temp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
                json.dump(state, stream, allow_nan=False)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp, path)
            sync_directory(path.parent)
        finally:
            Path(temp).unlink(missing_ok=True)

    def _update(self, change):
        path = Path(self.storage_file)
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with _writer_lock(path.with_name(f"{path.name}.lock")):
            documents, history = self._load_state()
            result = change(documents, history)
            self._save_state(documents, history)
            return result

    async def add_chunks(self, chunks: List[DocumentChunk], user_id: str) -> None:
        if any(chunk.user_id != user_id for chunk in chunks):
            raise ValueError("Document owner mismatch")
        if chunks:
            await asyncio.to_thread(self._update, lambda docs, _: docs.setdefault(user_id, []).extend(chunks))

    async def get_chunks(self, user_id: str) -> List[DocumentChunk]:
        documents, _ = await asyncio.to_thread(self._load_state)
        return documents.get(user_id, [])

    async def remove_document_chunks(self, document_id: str, user_id: str) -> int:
        def remove(documents, history):
            current = documents.get(user_id, [])
            remaining = [chunk for chunk in current if chunk.document_id != document_id]
            removed = len(current) - len(remaining)
            if removed:
                documents[user_id] = remaining
                # Legacy messages have no source IDs. They cannot be selectively purged.
                history.pop(user_id, None)
            return removed

        return await asyncio.to_thread(self._update, remove)

    async def clear_user_chunks(self, user_id: str) -> None:
        def clear(documents, history):
            documents.pop(user_id, None)
            history.pop(user_id, None)

        await asyncio.to_thread(self._update, clear)

    async def get_chunk_count(self, user_id: str) -> int:
        return len(await self.get_chunks(user_id))

    async def get_document_info(self, user_id: str) -> Dict[str, Any]:
        docs_to_check = await self.get_chunks(user_id)

        if not docs_to_check:
            return {"total": 0, "files": []}

        files = {}
        for chunk in docs_to_check:
            filename = chunk.filename
            if filename not in files:
                files[filename] = {
                    "filename": filename,
                    "chunks": 0,
                    "has_embeddings": 0,
                    "content_types": {}
                }
            files[filename]["chunks"] += 1
            if chunk.embedding is not None:
                files[filename]["has_embeddings"] += 1
            content_type = chunk.content_type
            files[filename]["content_types"][content_type] = \
                files[filename]["content_types"].get(content_type, 0) + 1

        return {
            "total": len(docs_to_check),
            "files": list(files.values())
        }

    async def add_chat_messages(self, messages: List[ChatMessage], user_id: str) -> None:
        if messages:
            await asyncio.to_thread(self._update, lambda _, history: history.setdefault(user_id, []).extend(messages))

    async def get_chat_history(self, user_id: str, limit: int = 6) -> List[ChatMessage]:
        _, history = await asyncio.to_thread(self._load_state)
        return history.get(user_id, [])[-limit:]

    async def clear_chat_history(self, user_id: str) -> None:
        await asyncio.to_thread(self._update, lambda _, history: history.pop(user_id, None))


class PostgresVectorStorage(RAGStorage):
    """Legacy PostgreSQL + pgvector storage configured through DATABASE_URL."""

    def __init__(self):
        self._pool = None
        self._pool_lock = asyncio.Lock()

    async def check_ready(self) -> None:
        pool = await self._get_pool()
        async with pool.acquire() as conn:
            await conn.execute("SELECT embedding FROM rag_documents LIMIT 0")
            await conn.execute("SELECT timestamp FROM rag_chat_history LIMIT 0")
            vector = await conn.fetchval("SELECT $1::vector(768)", [0.0] * 768)
            if vector.dimensions() != 768:
                raise RuntimeError("Invalid embedding dimension")

    async def _get_pool(self):
        import asyncpg
        from pgvector.asyncpg import register_vector

        async with self._pool_lock:
            if self._pool is None:
                database_url = os.getenv("DATABASE_URL")
                if not database_url:
                    raise RuntimeError("DATABASE_URL environment variable required for PostgresVectorStorage")
                # The codec must find the vector type before the first pool connection.
                bootstrap = await asyncpg.connect(database_url, timeout=10, command_timeout=30)
                try:
                    await self._init_schema(bootstrap)
                finally:
                    await bootstrap.close()
                self._pool = await asyncpg.create_pool(
                    database_url, min_size=1, max_size=10, init=register_vector,
                    timeout=10, command_timeout=30,
                )
            return self._pool

    @staticmethod
    async def _init_schema(conn) -> None:
        async with conn.transaction():
            # Serialize the first DDL across workers on a fresh database.
            await conn.execute("SELECT pg_advisory_xact_lock(hashtext('acadira_legacy_schema'))")
            await conn.execute("CREATE EXTENSION IF NOT EXISTS vector")

            # Create documents table
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS rag_documents (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    user_id TEXT NOT NULL,
                    document_id TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    chunk_index INT NOT NULL,
                    total_chunks INT NOT NULL,
                    content_type TEXT NOT NULL,
                    content TEXT NOT NULL,
                    embedding VECTOR(768),
                    highlight_color TEXT,
                    highlight_count INT,
                    created_at TIMESTAMPTZ DEFAULT NOW(),
                    UNIQUE(document_id, chunk_index)
                )
            """)

            # Create index for user lookups
            await conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_rag_documents_user_id
                ON rag_documents(user_id)
            """)

            # Create index for document lookups
            await conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_rag_documents_document_id
                ON rag_documents(document_id)
            """)

            # Create chat history table
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS rag_chat_history (
                    id BIGSERIAL PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    timestamp DOUBLE PRECISION NOT NULL,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                )
            """)

            await conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_rag_chat_history_user_id
                ON rag_chat_history(user_id)
            """)

        logger.info("PostgreSQL RAG schema initialized")

    async def add_chunks(self, chunks: List[DocumentChunk], user_id: str) -> None:
        if not chunks:
            return
        if any(chunk.user_id != user_id for chunk in chunks):
            raise ValueError("Document owner mismatch")

        pool = await self._get_pool()
        async with pool.acquire() as conn:
            async with conn.transaction():
                for chunk in chunks:
                    result = await conn.execute("""
                        INSERT INTO rag_documents
                        (user_id, document_id, filename, chunk_index, total_chunks,
                         content_type, content, embedding, highlight_color, highlight_count)
                        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                        ON CONFLICT (document_id, chunk_index) DO UPDATE SET
                            content = EXCLUDED.content,
                            embedding = EXCLUDED.embedding,
                            highlight_color = EXCLUDED.highlight_color,
                            highlight_count = EXCLUDED.highlight_count
                        WHERE rag_documents.user_id = EXCLUDED.user_id
                    """,
                        user_id,
                        chunk.document_id,
                        chunk.filename,
                        chunk.chunk_index,
                        chunk.total_chunks,
                        chunk.content_type,
                        chunk.content,
                        chunk.embedding,
                        chunk.highlight_color,
                        chunk.highlight_count
                    )
                    if result == "INSERT 0 0":
                        raise ValueError("Document identifier conflict")

    async def get_chunks(self, user_id: str) -> List[DocumentChunk]:
        pool = await self._get_pool()
        async with pool.acquire() as conn:
            rows = await conn.fetch("""
                SELECT document_id, filename, chunk_index, total_chunks,
                       content_type, content, embedding, highlight_color, highlight_count
                FROM rag_documents
                WHERE user_id = $1
                ORDER BY document_id, chunk_index
            """, user_id)

        return [
            DocumentChunk(
                content=row["content"],
                embedding=row["embedding"].to_list() if row["embedding"] is not None else None,
                document_id=row["document_id"],
                filename=row["filename"],
                chunk_index=row["chunk_index"],
                total_chunks=row["total_chunks"],
                content_type=row["content_type"],
                user_id=user_id,
                highlight_color=row["highlight_color"],
                highlight_count=row["highlight_count"]
            )
            for row in rows
        ]

    async def remove_document_chunks(self, document_id: str, user_id: str) -> int:
        pool = await self._get_pool()
        async with pool.acquire() as conn, conn.transaction():
            result = await conn.execute("""
                DELETE FROM rag_documents WHERE document_id = $1 AND user_id = $2
            """, document_id, user_id)
            removed = int(result.split()[-1])
            if removed:
                await conn.execute("DELETE FROM rag_chat_history WHERE user_id = $1", user_id)
            return removed

    async def clear_user_chunks(self, user_id: str) -> None:
        pool = await self._get_pool()
        async with pool.acquire() as conn, conn.transaction():
            await conn.execute("DELETE FROM rag_documents WHERE user_id = $1", user_id)
            await conn.execute("DELETE FROM rag_chat_history WHERE user_id = $1", user_id)

    async def get_chunk_count(self, user_id: str) -> int:
        pool = await self._get_pool()
        async with pool.acquire() as conn:
            count = await conn.fetchval(
                "SELECT COUNT(*) FROM rag_documents WHERE user_id = $1", user_id
            )
        return count or 0

    async def get_document_info(self, user_id: str) -> Dict[str, Any]:
        pool = await self._get_pool()
        async with pool.acquire() as conn:
            rows = await conn.fetch("""
                SELECT filename, COUNT(*) as chunks,
                       COUNT(embedding) as has_embeddings,
                       content_type
                FROM rag_documents
                WHERE user_id = $1
                GROUP BY filename, content_type
            """, user_id)

        files = {}
        for row in rows:
            filename = row["filename"]
            if filename not in files:
                files[filename] = {
                    "filename": filename,
                    "chunks": 0,
                    "has_embeddings": 0,
                    "content_types": {}
                }
            files[filename]["chunks"] += row["chunks"]
            files[filename]["has_embeddings"] += row["has_embeddings"]
            content_type = row["content_type"]
            files[filename]["content_types"][content_type] = \
                files[filename]["content_types"].get(content_type, 0) + row["chunks"]

        return {
            "total": sum(f["chunks"] for f in files.values()),
            "files": list(files.values())
        }

    async def add_chat_messages(self, messages: List[ChatMessage], user_id: str) -> None:
        pool = await self._get_pool()
        async with pool.acquire() as conn:
            async with conn.transaction():
                for msg in messages:
                    await conn.execute("""
                        INSERT INTO rag_chat_history (user_id, role, content, timestamp)
                        VALUES ($1, $2, $3, $4)
                    """, user_id, msg.role, msg.content, msg.timestamp)

    async def get_chat_history(self, user_id: str, limit: int = 6) -> List[ChatMessage]:
        pool = await self._get_pool()
        async with pool.acquire() as conn:
            rows = await conn.fetch("""
                SELECT role, content, timestamp
                FROM rag_chat_history
                WHERE user_id = $1
                ORDER BY timestamp DESC
                LIMIT $2
            """, user_id, limit)

        return [
            ChatMessage(role=row["role"], content=row["content"], timestamp=row["timestamp"])
            for row in reversed(rows)  # Return in chronological order
        ]

    async def clear_chat_history(self, user_id: str) -> None:
        pool = await self._get_pool()
        async with pool.acquire() as conn:
            await conn.execute("DELETE FROM rag_chat_history WHERE user_id = $1", user_id)

    async def close(self) -> None:
        """Close connection pool."""
        async with self._pool_lock:
            if self._pool is not None:
                await self._pool.close()
                self._pool = None


# Factory function to get the appropriate storage backend
def get_rag_storage() -> RAGStorage:
    """
    Get the appropriate RAG storage backend based on environment.
    Uses PostgresVectorStorage if DATABASE_URL is set, otherwise LocalJSONStorage.
    """
    if os.getenv("DATABASE_URL"):
        logger.info("Using PostgreSQL + pgvector for RAG storage")
        return PostgresVectorStorage()
    else:
        logger.info("Using local JSON storage for RAG (development mode)")
        return LocalJSONStorage()


# Singleton instance
_rag_storage_instance: Optional[RAGStorage] = None


def get_rag_storage_instance() -> RAGStorage:
    """Get singleton RAG storage instance."""
    global _rag_storage_instance
    if _rag_storage_instance is None:
        _rag_storage_instance = get_rag_storage()
    return _rag_storage_instance
