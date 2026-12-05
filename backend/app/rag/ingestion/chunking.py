"""Section-local parent/child chunks with exact Unicode source spans.

Token counts describe the injected document BPE, not Gemini provider accounting.
"""

import hashlib
import json
import re

from app.rag.contracts import ChunkSpan, IndexedChunk, ParsedDocument

CHUNKER_VERSION = "section-bpe-v1"
DEFAULT_CHILD_TOKENS = 350
DEFAULT_PARENT_TOKENS = 1200
DEFAULT_OVERLAP_TOKENS = 50


def chunk_document(
    parsed: ParsedDocument, title: str, tokenizer, *,
    child_tokens=DEFAULT_CHILD_TOKENS, parent_tokens=DEFAULT_PARENT_TOKENS,
    overlap_tokens=DEFAULT_OVERLAP_TOKENS,
) -> tuple[IndexedChunk, ...]:
    """Use native boundaries first; split oversized blocks at BPE/Unicode offsets."""
    if (any(type(value) is not int for value in (child_tokens, parent_tokens, overlap_tokens))
            or not 0 < child_tokens <= parent_tokens or not 0 <= overlap_tokens < child_tokens):
        raise ValueError("Invalid parent/child/overlap token budgets")
    if not parsed.blocks:
        return ()
    blocks = {block.block_id: block for block in parsed.blocks}

    def encode(text):
        return tokenizer.encode(text, disallowed_special=())

    def coalesce(spans):
        result = []
        for span in spans:
            if result and result[-1].block_id == span.block_id and span.char_start <= result[-1].char_end:
                result[-1] = result[-1].model_copy(update={"char_end": max(result[-1].char_end, span.char_end)})
            else:
                result.append(span)
        return result

    def contextual(spans):
        first = blocks[spans[0].block_id]
        prefix = f"Title: {title}\nSection: {' / '.join(first.section_path)}\n"
        if first.table_rows and spans[0].char_start > 0:
            prefix += "Table header: " + " | ".join(first.table_rows[0]) + "\n"
        raw = "\n\n".join(blocks[s.block_id].raw_text[s.char_start:s.char_end] for s in spans)
        return prefix + "\n" + raw

    def count(spans):
        return len(encode(contextual(spans)))

    def split(span, budget, overlap):
        raw = blocks[span.block_id].raw_text
        start, stop = span.char_start, span.char_end
        if count([span]) <= budget:
            return [span]
        result = []
        while start < stop:
            text = raw[start:stop]
            decoded, offsets = tokenizer.decode_with_offsets(encode(text))
            if decoded != text:
                raise ValueError("Tokenizer cannot map exact original Unicode text")
            boundaries = sorted({0, *offsets, len(text)})
            # BPE offsets can repeat within a multi-byte Unicode scalar; dedup before splitting.
            low, high = 1, len(boundaries) - 1
            best = None
            while low <= high:
                middle = (low + high) // 2
                candidate = span.model_copy(update={"char_start": start, "char_end": start + boundaries[middle]})
                if count([candidate]) <= budget:
                    best = candidate
                    low = middle + 1
                else:
                    high = middle - 1
            if best is None:
                raise ValueError("Retrieval metadata exceeds the token budget")
            end = best.char_end
            if end < stop:
                # Prefer a nearby native row/paragraph boundary without dropping its separator.
                breaks = [m.end() for m in re.finditer(r"\n+", raw[start:end])]
                if breaks and breaks[-1] >= (end - start) // 2:
                    end = start + breaks[-1]
                    best = span.model_copy(update={"char_start": start, "char_end": end})
            result.append(best)
            if end == stop:
                break
            next_start = end
            if overlap:
                tail = raw[start:end]
                _, tail_offsets = tokenizer.decode_with_offsets(encode(tail))
                unique = sorted(set(tail_offsets))
                # A Unicode-safe suffix of approximately the requested BPE token count.
                if unique:
                    approximate = tail_offsets[max(0, len(tail_offsets) - overlap)]
                    for offset in unique:
                        if offset >= approximate and offset > 0 and len(encode(tail[offset:])) <= overlap:
                            next_start = start + offset
                            break
            if next_start <= start:
                raise ValueError("Overlap leaves no progress within the token budget")
            start = next_start
        return result

    config = [CHUNKER_VERSION, getattr(tokenizer, "name", type(tokenizer).__name__),
              child_tokens, parent_tokens, overlap_tokens, title]

    def make(kind, spans, parent=None):
        spans = coalesce(spans)
        retrieval = contextual(spans)
        identity = json.dumps([config, parsed.owner_id, parsed.source.model_dump(), kind,
                               [s.model_dump() for s in spans]], sort_keys=True, ensure_ascii=False)
        return IndexedChunk(
            chunk_id=hashlib.sha256(identity.encode()).hexdigest(), source=parsed.source,
            kind=kind, parent_id=parent, spans=tuple(spans), retrieval_text=retrieval,
            token_count=len(encode(retrieval)),
        )

    def groups(spans, budget):
        group = []
        for span in spans:
            candidate = coalesce([*group, span])
            if group and count(candidate) > budget:
                yield group
                group = [span]
            else:
                group = candidate
        if group:
            yield group

    result, section_spans, current = [], [], None

    def emit(spans):
        for parent_spans in groups(spans, parent_tokens):
            parent = make("parent", parent_spans)
            result.append(parent)
            parts = [part for span in parent.spans for part in split(span, child_tokens, overlap_tokens)]
            for child_spans in groups(parts, child_tokens):
                result.append(make("child", child_spans, parent.chunk_id))

    for block in sorted(parsed.blocks, key=lambda b: b.order):
        if current is not None and block.section_path != current:
            emit(section_spans)
            section_spans = []
        current = block.section_path
        span = ChunkSpan(source=parsed.source, block_id=block.block_id, char_start=0, char_end=len(block.raw_text))
        section_spans.extend(split(span, parent_tokens, 0))
    emit(section_spans)
    return tuple(result)
