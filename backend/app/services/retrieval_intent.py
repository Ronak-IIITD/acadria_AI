"""Identify whole-source requests separately from focused retrieval terms."""

import re


_SOURCE = (
    r"(?:the|this|these|my|our|all(?: the)?) "
    r"(?:(?:selected|uploaded|whole|entire) )?"
    r"(?:lecture notes|(?:lecture|presentation|document|source|file|pdf|note|slide)s?)"
)
_TARGET = rf"(?:{_SOURCE}|this|these|it)"
_POLITE = re.compile(r"^(?:(?:can|could|would) you )?(?:please )?", re.I)
_OVERVIEW = re.compile(
    rf"(?:give me an overview of the most important ideas in {_SOURCE}|"
    rf"how do the main ideas in {_SOURCE} connect\? explain with an example|"
    rf"explain the most challenging concept in {_SOURCE}, step by step|"
    rf"(?:make|create|give me) (?:a |\d+ )?(?:quiz|flashcards|practice questions) (?:from|on|about) {_TARGET}|"
    rf"summari[sz]e(?: {_TARGET})?|"
    rf"what (?:is|are) {_TARGET} about|"
    rf"(?:give me |provide )?(?:a (?:brief |short |detailed )?summary|an overview) of {_TARGET}|"
    rf"(?:what are |give me )?(?:the )?key (?:takeaways|points) (?:from|of) {_SOURCE})"
    r"(?: in (?:bullet points|bullets|detail))?(?: please)?[.!?]?",
    re.I,
)
_PREFIX = re.compile(
    rf"^(?:what (?:does|do) {_SOURCE} (?:say|mention|explain|tell us) about |"
    rf"according to {_SOURCE},? |summari[sz]e {_SOURCE} (?:about|on) )(?=\w)",
    re.I,
)
_SUFFIX = re.compile(rf" (?:from|according to|based on) {_SOURCE}[.!?]?$", re.I)


def _normalize(query: str) -> str:
    return _POLITE.sub("", " ".join(query.split()), count=1)


def is_source_wide_request(query: str) -> bool:
    # Require a full match so a topic or a second question cannot trigger an overview.
    return _OVERVIEW.fullmatch(_normalize(query)) is not None


def retrieval_topic(query: str) -> str:
    """Remove source references only in explicit framing, never from the model prompt."""
    normalized = _normalize(query)
    topic = _SUFFIX.sub("", _PREFIX.sub("", normalized))
    return topic or query
