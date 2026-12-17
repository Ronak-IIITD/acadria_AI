"""
Embedding Service - Generates embeddings using Gemini API and calculates cosine similarity.
Uses Google's embedding API (no local models) for semantic search.
"""

import os
import logging
from time import monotonic
from typing import List, Optional
import numpy as np
import google.generativeai as genai
from app.config import EMBEDDING_MODEL


logger = logging.getLogger(__name__)


class EmbeddingService:
    """
    Service for generating embeddings and calculating similarity.
    Uses Gemini's embedding-001 model via API (no local model downloads).
    """

    def __init__(self):
        """Initialize Gemini API for embeddings"""
        api_key = os.getenv("GEMINI_API_KEY")
        self.api_available = False

        if api_key:
            genai.configure(api_key=api_key)
            self.api_available = True

    def is_available(self) -> bool:
        """Return True if remote embeddings can be generated"""
        return self.api_available

    def generate_embedding(self, text: str) -> Optional[List[float]]:
        return self.batch_generate_embeddings([text])[0]

    def generate_query_embedding(self, query: str) -> Optional[List[float]]:
        if not self.api_available:
            return None
        try:
            return genai.embed_content(
                model=EMBEDDING_MODEL, content=query, task_type="retrieval_query",
                output_dimensionality=768, request_options={"timeout": 10, "retry": None},
            )["embedding"]
        except Exception as error:
            logger.warning("Query embedding unavailable (%s)", type(error).__name__)
            return None

    def batch_generate_embeddings(self, texts: List[str]) -> List[Optional[List[float]]]:
        """Bound provider calls per source and preserve alignment for lexical fallback."""
        embeddings: List[Optional[List[float]]] = [None] * len(texts)
        if not self.api_available:
            return embeddings

        deadline = monotonic() + 30
        for start in range(0, len(texts), 16):
            remaining = deadline - monotonic()
            if remaining <= 0:
                break
            batch = texts[start:start + 16]
            try:
                vectors = genai.embed_content(
                    model=EMBEDDING_MODEL, content=batch, task_type="retrieval_document",
                    output_dimensionality=768,
                    request_options={"timeout": min(remaining, 10), "retry": None},
                )["embedding"]
                if len(vectors) != len(batch) or any(len(vector) != 768 for vector in vectors):
                    raise ValueError("Unexpected embedding dimensions")
                embeddings[start:start + len(batch)] = vectors
            except Exception as error:
                logger.warning("Using keyword retrieval for remaining text (%s)", type(error).__name__)
                break
        return embeddings

    @staticmethod
    def cosine_similarity(
        vec1: Optional[List[float]], vec2: Optional[List[float]]
    ) -> float:
        """
        Calculate cosine similarity between two vectors.

        Formula: similarity = (A · B) / (||A|| × ||B||)
        Returns value between -1 and 1 (1 = identical, 0 = orthogonal, -1 = opposite)

        Args:
            vec1: First embedding vector
            vec2: Second embedding vector

        Returns:
            Similarity score (0.0 to 1.0 typically)
        """
        if vec1 is None or vec2 is None:
            return 0.0

        try:
            # Convert to numpy arrays for efficient computation
            a = np.array(vec1, dtype=np.float32)
            b = np.array(vec2, dtype=np.float32)

            # Calculate dot product and magnitudes
            dot_product = np.dot(a, b)
            norm_a = np.linalg.norm(a)
            norm_b = np.linalg.norm(b)

            # Avoid division by zero
            if norm_a == 0 or norm_b == 0:
                return 0.0

            # Calculate cosine similarity
            similarity = dot_product / (norm_a * norm_b)

            # Clamp to [0, 1] range (in case of floating point errors)
            return float(max(0.0, min(1.0, similarity)))

        except (TypeError, ValueError):
            return 0.0

    @staticmethod
    def find_top_k_similar(
        query_embedding: List[float], document_embeddings: List[List[float]], k: int = 3
    ) -> List[tuple[int, float]]:
        """
        Find top-k most similar document embeddings to query.

        Args:
            query_embedding: Query vector
            document_embeddings: List of document vectors
            k: Number of top results to return

        Returns:
            List of (index, similarity_score) tuples, sorted by score descending
        """
        similarities = []

        for idx, doc_embedding in enumerate(document_embeddings):
            similarity = EmbeddingService.cosine_similarity(
                query_embedding, doc_embedding
            )
            similarities.append((idx, similarity))

        # Sort by similarity (descending) and take top k
        similarities.sort(key=lambda x: x[1], reverse=True)
        top_k = similarities[:k]

        return top_k


# Global instance for reuse
_embedding_service_instance = None


def get_embedding_service() -> EmbeddingService:
    """Get singleton instance of EmbeddingService"""
    global _embedding_service_instance
    if _embedding_service_instance is None:
        _embedding_service_instance = EmbeddingService()
    return _embedding_service_instance
