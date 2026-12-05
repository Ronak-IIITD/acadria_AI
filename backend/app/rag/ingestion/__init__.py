"""Pure native extraction and BPE-measured chunking; no jobs or provider calls."""

from .chunking import CHUNKER_VERSION, chunk_document
from .parsing import PARSER_VERSION, parse_document

__all__ = ["PARSER_VERSION", "CHUNKER_VERSION", "parse_document", "chunk_document"]
