"""Offline Studio requests through the production routers and account limiter."""
import json
from types import SimpleNamespace

import pytest

from app.middleware.rate_limit import ACCOUNT_LIMITS
from app.routes import study_tools, upload
from app.services.rag_storage import DocumentChunk
from test_core_workflow import upload_text, workflow


URL = "/api/studio/generate"
PROCESS = ["Ice -> melts into -> Liquid water", "Liquid water -> boils into -> Steam"]
QUESTION = {
    "type": "multiple-choice", "question": "Which energy source?",
    "hint": "Plants absorb it from above.",
    "options": ["Sunlight", "Stone"], "correct_answer": "Sunlight",
    "explanation": "Plants use sunlight.", "difficulty": "easy", "evidence": [0],
}
CARD = {"front": "Energy source?", "back": "Sunlight", "evidence": [0]}


@pytest.mark.parametrize("change", [
    {"value": "NaN"}, {"value": "Infinity"}, {"value": True}, {"value": 3.2},
    {"value": "3.2"}, {"value": "3.200"}, {"value": "1e99"}, {"value": "0"},
    {"value": "-3.20"}, {"unit": "kg"}, {"heading": "Oak"}, {"heading": "llow"},
    {"evidence": []}, {"evidence": [1]}, {"evidence": [0, 0]},
])
def test_table_rejects_unsupported_rows(studio, change):
    doc = upload_text(studio.client, "mass.txt", b"Willow: 3.20 g\nOak: 0 g")
    studio.output = [{"heading": "Willow", "value": "3.20", "unit": "g", "evidence": [0], **change},
                     {"heading": "Oak", "value": "0", "unit": "g", "evidence": [0]}]
    assert studio.client.post(URL, json={"kind": "table", "document_ids": [doc], "count": 2}).status_code == 502


def test_table_never_truncates_a_unit_at_excerpt_boundary(studio):
    text = b"Ash: 1 m\n" + b"x" * 382 + b"\nOak: 2 mg"
    assert text[:400].endswith(b"2 m")
    doc = upload_text(studio.client, "length.txt", text)
    studio.output = [{"heading": "Ash", "value": "1", "unit": "m", "evidence": [0]},
                     {"heading": "Oak", "value": "2", "unit": "m", "evidence": [0]}]
    assert studio.client.post(URL, json={"kind": "table", "document_ids": [doc], "count": 2}).status_code == 502
    assert "Oak: 2 mg" in studio.prompts[-1]


def test_table_rejects_reordered_rows(studio):
    doc = upload_text(studio.client, "mass.txt", b"Willow: 3.20 g\nOak: 2 g")
    studio.output = [{"heading": "Oak", "value": "2", "unit": "g", "evidence": [0]},
                     {"heading": "Willow", "value": "3.20", "unit": "g", "evidence": [0]}]
    assert studio.client.post(URL, json={"kind": "table", "document_ids": [doc], "count": 2}).status_code == 502


def test_table_rejects_mixed_units_and_single_rows(studio):
    doc = upload_text(studio.client, "mass.txt", b"Willow: 3.20 g\nOak: 2 kg")
    studio.output = [{"heading": "Willow", "value": "3.20", "unit": "g", "evidence": [0]},
                     {"heading": "Oak", "value": "2", "unit": "kg", "evidence": [0]}]
    assert studio.client.post(URL, json={"kind": "table", "document_ids": [doc], "count": 1}).status_code == 422
    assert not studio.prompts
    assert studio.client.post(URL, json={"kind": "table", "document_ids": [doc], "count": 2}).status_code == 502


@pytest.fixture
def studio(workflow, monkeypatch):
    doc = upload_text(workflow.client)

    async def complete(prompt, *, structured):
        assert structured
        workflow.prompts.append(prompt)
        return f"```json\n{json.dumps(workflow.output)}\n```"

    monkeypatch.setattr(study_tools, "generate_text_response", complete)
    workflow.output = [CARD]
    workflow.request = {"kind": "cards", "document_ids": [doc], "count": 1}
    return workflow


@pytest.mark.parametrize("change", [{"count": 1}, {"count": 3}, {"document_ids": ["a", "b", "c"]}])
def test_venn_request_limits(studio, change):
    request = {**studio.request, "kind": "venn", "count": 2, **change}
    assert studio.client.post(URL, json=request).status_code == 422
    assert not studio.prompts


LONG_SET = "🌲" * 60 + ": {" + ", ".join(str(i) * 60 for i in range(5)) + ", " + "x" * 26 + "}"


@pytest.mark.parametrize("line", [
    "No sets here", "South: {Oak}", "North: {}", "North: {Oak, Oak}", "North: {Oak,Ash}",
    "North: {Oak,  Ash}", "North : {Oak}", " North: {Oak}", "North: {Oak} ", "North:{Oak}",
    "North: {Oak: Ash}", "North: {Oak\tAsh}", "North: {Oak\x7fAsh}", "North: {{Oak}}",
    "N,orth: {Oak}", "N" * 61 + ": {Oak}", "North: {" + "🌲" * 61 + "}",
    "North: {O\u2028ak}", "North: {O\u2029ak}", "North: {\ufeffOak}", "North: {\u200b}", "North: {A\u202eB}",
    "North: {" + ", ".join(map(str, range(21))) + "}", "X" + LONG_SET,
    "North: {Oak}\nWest: {Ash}", "North: {Oak}\nWest: {Ash", "North: {Oak}\nX" + LONG_SET,
])
def test_venn_requires_exactly_two_unambiguous_sets(studio, monkeypatch, line):
    doc = studio.request["document_ids"][0]

    async def chunks(uid):
        return [DocumentChunk(f"Intro\n{line}\nSouth: {{Elm}}", None, doc, "trees.txt", 0, 1, "document", uid)]

    monkeypatch.setattr(studio.storage, "get_chunks", chunks)
    result = studio.client.post(URL, json={**studio.request, "kind": "venn", "count": 2})
    assert result.status_code == 422 and "North: {Oak, Ash}" in result.text
    assert not studio.prompts


def test_venn_preserves_complete_lines_and_requires_all_sources(studio):
    assert len(LONG_SET) == 400
    second = "south: {Oak, oak}"
    doc = upload_text(studio.client, "trees.txt", f"Intro\n{LONG_SET}\n{second}".encode())
    request = {"kind": "venn", "count": 2, "document_ids": [doc]}
    result = studio.client.post(URL, json=request)
    assert result.status_code == 200, result.text
    assert [s["quote"] for s in result.json()["sources"]] == [LONG_SET, second]
    request["document_ids"].extend(studio.request["document_ids"])
    assert studio.client.post(URL, json=request).status_code == 422
    assert not studio.prompts


@pytest.mark.parametrize("text", [
    PROCESS[0], "A -> x -> B\nb -> y -> C", "A -> x -> B\nC -> y -> D",
    "A -> x -> A\nA -> y -> B", "A -> x -> B\nB -> y -> A\nA -> z -> C",
    "A -> x -> B\nB -> y -> C\nC -> z -> B",
    "Ice -> \u2060 -> Water\nWater -> evaporates into -> Vapor",
    "Ice -> \u200d\ufe0f -> Water\nWater -> evaporates into -> Vapor",
    "\n".join(f"{i} -> x -> {i+1}" for i in range(13)),
    *["\n".join([*PROCESS, line]) for line in [
        "->", "Steam->x->D", "Steam -> x -> D -> E", "Steam ->  -> D", " Steam -> x -> D",
        "Steam -> x -> D ", "Steam -> x -> Steam", "Steam -> x -> " + "🌲" * 61,
        "x" * 401 + "->", "Steam -> x -> " + "x" * 2100,
        *[f"Steam -> x{c}y -> D" for c in ["  ", "\t", "\xa0", "\x00", "\x85", "\u2028", "\u202e",
                                          "\u2066", "\ufeff", "\u200b", "<", ">"]],
    ]],
])
def test_scientific_rejects_invalid_process(studio, monkeypatch, text):
    doc = studio.request["document_ids"][0]

    async def chunks(uid):
        return [DocumentChunk(text, None, doc, "process.txt", 0, 1, "document", uid)]

    monkeypatch.setattr(studio.storage, "get_chunks", chunks)
    result = studio.client.post(URL, json={**studio.request, "kind": "scientific"})
    assert result.status_code == 422 and PROCESS[0] in result.text
    assert not studio.prompts


def test_scientific_cycle_and_limits(studio):
    nodes = ["🌲" * 60, *map(str, range(11))]
    lines = [f"{node} -> changes into -> {nodes[(i+1) % 12]}" for i, node in enumerate(nodes)]
    doc = upload_text(studio.client, "cycle.txt", "\r\n".join(["Intro", *lines]).encode())
    request = {"kind": "scientific", "count": 1, "document_ids": [doc]}
    result = studio.client.post(URL, json=request)
    assert result.status_code == 200, result.text
    assert [s["quote"] for s in result.json()["sources"]] == lines
    assert result.json()["body"] == "\n\n".join(lines)
    assert result.json()["title"] == f"Cycle starting at {nodes[0]}"
    assert "data" not in result.json()
    assert studio.client.post(URL, json={**request, "count": 2}).status_code == 422
    request["document_ids"].extend(studio.request["document_ids"])
    assert studio.client.post(URL, json=request).status_code == 422
    assert not studio.prompts


def test_studio_auth_and_account_quota(studio, monkeypatch):
    assert ACCOUNT_LIMITS["studio"] > 0
    monkeypatch.setitem(ACCOUNT_LIMITS, "studio", 1)
    assert studio.client.post(URL, json=studio.request).status_code == 200
    limited = studio.client.post(URL, json=studio.request)
    assert limited.status_code == 429 and int(limited.headers["Retry-After"]) > 0
    studio.identity["uid"] = "other"
    assert studio.client.post(URL, json=studio.request).status_code == 404
    studio.app.dependency_overrides.clear()
    assert studio.client.post(URL, json=studio.request).status_code in (401, 403)
    assert len(studio.prompts) == 1


@pytest.mark.parametrize("uid", [" ", None])
def test_studio_requires_an_account_id(studio, uid):
    studio.identity["uid"] = uid
    assert studio.client.post(URL, json=studio.request).status_code == 401
    assert not studio.prompts


@pytest.mark.parametrize("change", [
    {"kind": "note"}, {"count": 0}, {"count": 13}, {"count": True},
    {"focus": "x" * 501}, {"language": "x" * 51}, {"difficulty": "expert"},
    {"document_ids": [str(i) for i in range(9)]}, {"document_ids": [" "]},
    {"sources": [{"quote": "invented"}]},
])
def test_studio_request_limits(studio, change):
    assert studio.client.post(URL, json={**studio.request, **change}).status_code == 422
    assert not studio.prompts


@pytest.mark.parametrize("change", [{"kind": "cards"}, {"kind": "quiz", "count": 2}])
def test_essay_requires_one_question(studio, change):
    assert studio.client.post(URL, json={**studio.request, "essay": True, **change}).status_code == 422
    assert not studio.prompts


def test_studio_requires_document_text_for_every_selection(studio, monkeypatch):
    second = upload_text(studio.client, "other.txt", b"Second source")
    studio.request["document_ids"].append(second)

    async def chunks(uid):
        first = studio.request["document_ids"][0]
        return [
            DocumentChunk("First", None, first, "biology.txt", 0, 1, "document", uid),
            DocumentChunk(" ", None, second, "other.txt", 0, 1, "document", uid),
            DocumentChunk("Private", None, second, "other.txt", 0, 1, "highlight", uid),
            DocumentChunk("Other", None, second, "other.txt", 0, 1, "document", "other"),
        ]

    monkeypatch.setattr(studio.storage, "get_chunks", chunks)
    result = studio.client.post(URL, json=studio.request)
    assert result.status_code == 422
    assert result.json()["detail"]["error"] == "insufficient_evidence"
    assert not studio.prompts


def test_studio_model_cannot_support_request(studio):
    studio.output = {"error": "insufficient_evidence"}
    result = studio.client.post(URL, json=studio.request)
    assert result.status_code == 422 and result.json()["detail"]["error"] == "insufficient_evidence"


def test_studio_rejects_stale_selection_before_provider(studio):
    result = studio.client.post(URL, json={**studio.request, "source_versions": {
        studio.request["document_ids"][0]: "older",
    }})
    assert result.status_code == 409
    assert not studio.prompts


def test_comparison_must_use_all_selected_documents(studio):
    studio.request["document_ids"].append(upload_text(studio.client, "other.txt", b"Second source"))
    studio.output = [{"heading": "Comparison", "text": "Both sites.", "evidence": [0]}]
    response = studio.client.post(URL, json={**studio.request, "kind": "comparison"})
    assert response.status_code == 502


def test_repeated_cards_are_not_a_complete_deck(studio):
    studio.output = [CARD, {**CARD, "front": " energy  SOURCE? "}]
    result = studio.client.post(URL, json={**studio.request, "count": 2})
    assert result.status_code == 502


@pytest.mark.parametrize("kind", [
    "guide", "plan", "glossary", "faq", "outline", "timeline",
    "slides", "mindmap", "podcast", "summary", "takeaways",
])
def test_studio_sections_use_real_excerpts(studio, kind):
    studio.output = [{"heading": "Plantes", "text": "La lumière.", "evidence": [0]}]
    result = studio.client.post(URL, json={**studio.request, "kind": kind,
                                          "focus": "chlorophylle", "language": "French"})
    assert result.status_code == 200, result.text
    draft = result.json()
    assert draft["kind"] == kind and draft["title"]
    assert "Plantes" in draft["body"] and "La lumière." in draft["body"]
    assert "biology.txt" not in draft["title"] and "chlorophylle" not in draft["title"]
    assert draft["data"] == {"sections": [
        {"heading": "Plantes", "text": "La lumière.", "sourceIndexes": [0]},
    ]}
    assert draft["sources"] == [{
        "document_id": studio.request["document_ids"][0], "title": "biology.txt",
        "quote": "Photosynthesis converts sunlight into chemical energy in plants.",
    }]
    [prompt] = studio.prompts
    assert "French" in prompt and "chlorophylle" in prompt and "biology.txt" not in prompt


def test_studio_cards_only_return_cited_excerpts_and_remap_indexes(studio):
    text = "Willow " * 100
    second = upload_text(studio.client, "willow.txt", text.encode())
    studio.request["document_ids"].append(second)
    studio.output = [{"front": "Tree?", "back": "Willow", "evidence": [1]}]
    result = studio.client.post(URL, json=studio.request)
    assert result.status_code == 200, result.text
    draft = result.json()
    [source] = draft["sources"]
    assert source["document_id"] == second and 0 < len(source["quote"]) <= 400
    assert source["quote"] in text and source["quote"] in studio.prompts[0]
    assert draft["data"] == {"cards": [{"front": "Tree?", "back": "Willow", "sourceIndexes": [0]}]}
    assert "Tree?" in draft["body"] and "Willow" in draft["body"]


def test_comparison_requires_two_separate_documents(studio):
    assert studio.client.post(URL, json={**studio.request, "kind": "comparison"}).status_code == 422
    assert not studio.prompts


def test_duplicate_sections_are_rejected(studio):
    studio.output = [{"heading": "Idea", "text": "Same", "evidence": [0]}] * 2
    assert studio.client.post(URL, json={**studio.request, "kind": "guide", "count": 2}).status_code == 502


def test_studio_quiz_is_playable(studio):
    studio.output = [
        QUESTION,
        {**QUESTION, "type": "true-false", "question": "Plants use sunlight.",
         "options": None, "correct_answer": "True"},
        {**QUESTION, "type": "short-answer", "question": "What do plants use?", "options": None},
    ]
    result = studio.client.post(URL, json={**studio.request, "kind": "quiz", "count": 3})
    assert result.status_code == 200, result.text
    draft = result.json()
    questions = draft["data"]["questions"]
    assert [q["correctAnswer"] for q in questions] == ["Sunlight", "True", "Sunlight"]
    assert questions[0]["options"] == QUESTION["options"]
    assert questions[0]["hint"] == "Plants absorb it from above."
    assert all(q["sourceIndexes"] == [0] and "correct_answer" not in q for q in questions)
    assert all(q["question"] in draft["body"] for q in questions)
    assert "Hint: Plants absorb it from above." in draft["body"]


CODING = {"question": "Write a function returning the energy input named in the excerpt.", "evidence": [0],
          "rubric": ["Return a string.", "Identify the input from the excerpt.", "Handle missing text."],
          "exampleInput": "'Plants use sunlight'", "expectedOutput": "'sunlight'",
          "sample": "def energy(text):\n    return 'sunlight' if 'sunlight' in text else ''"}


def test_coding_prompt_preserves_examples_citations_and_private_solution(studio):
    task = {**CODING, "exampleInput": "  first\nsecond\n", "expectedOutput": "  result\n",
            "sample": CODING["sample"] + "\n"}
    studio.output = [task]
    response = studio.client.post(URL, json={**studio.request, "kind": "quiz", "code_language": "Python"})
    assert response.status_code == 200
    draft = response.json()
    assert draft["data"]["coding"] == {**{k: v for k, v in task.items() if k != "evidence"},
                                      "sourceIndexes": [0], "language": "Python"}
    assert draft["sources"][0]["document_id"] == studio.request["document_ids"][0]
    assert "sunlight" in draft["sources"][0]["quote"]
    assert CODING["sample"] not in draft["body"]
    assert all(value in draft["body"] for value in ["Python", task["exampleInput"], task["expectedOutput"], *task["rubric"]])
    assert all(value in studio.prompts[-1] for value in ["Python", "rubric", "exampleInput", "expectedOutput"])


@pytest.mark.parametrize("change", [{"kind": "cards"}, {"count": 2}, {"essay": True}, {"code_language": "unknown"}])
def test_coding_requires_one_supported_language_and_task(studio, change):
    request = {**studio.request, "kind": "quiz", "code_language": "Python", **change}
    assert studio.client.post(URL, json=request).status_code == 422
    assert not studio.prompts


@pytest.mark.parametrize("change", [{"exampleInput": ""}, {"expectedOutput": " "}, {"sample": " "},
                                    {"rubric": ["One", "Two", " two "]}, {"rubric": ["One", "Two"]},
                                    {"evidence": [99]}, {"language": "Java"}, {"grade": 100}])
def test_coding_rejects_invalid_tasks(studio, change):
    studio.output = [{**CODING, **change}]
    request = {**studio.request, "kind": "quiz", "code_language": "Python"}
    assert studio.client.post(URL, json=request).status_code == 502


ESSAY = {"question": "Explain the energy conversion in plants.", "evidence": [0],
         "rubric": ["Name the source of energy.", "Explain how it changes form."],
         "sample": "Plants convert sunlight into chemical energy."}


def test_essay_uses_selected_excerpts_and_keeps_sample_out_of_prompt_body(studio):
    studio.output = [ESSAY]
    result = studio.client.post(URL, json={**studio.request, "kind": "quiz", "essay": True})
    assert result.status_code == 200, result.text
    draft = result.json()
    assert draft["data"]["essay"]["sourceIndexes"] == [0]
    assert draft["sources"][0]["document_id"] == studio.request["document_ids"][0]
    assert draft["sources"][0]["quote"]
    assert draft["data"]["essay"]["sample"] == ESSAY["sample"]
    assert ESSAY["sample"] not in draft["body"]
    assert all(rule in draft["body"] for rule in ESSAY["rubric"])
    assert "rubric" in studio.prompts[-1] and "essay" in studio.prompts[-1]


@pytest.mark.parametrize("change", [
    {"evidence": []}, {"evidence": [999]}, {"rubric": []}, {"rubric": ["Only one"]},
    {"rubric": ["A claim", " a  CLAIM "]}, {"rubric": ["A", " "]}, {"sample": ""},
    {"rubric": ["x" * 301, "Other"]}, {"grade": 100},
])
def test_essay_rejects_bad_evidence_or_rubric(studio, change):
    studio.output = [{**ESSAY, **change}]
    assert studio.client.post(URL, json={**studio.request, "kind": "quiz", "essay": True}).status_code == 502


def test_blank_preserves_key_and_references_and_rejects_missing_gap(studio):
    studio.output = [{**QUESTION, "type": "fill-in-the-blank", "options": None,
                      "question": "___ powers photosynthesis."}]
    payload = {**studio.request, "kind": "quiz"}
    result = studio.client.post(URL, json=payload)
    assert result.status_code == 200, result.text
    question = result.json()["data"]["questions"][0]
    assert question["sourceIndexes"] == [0] and question["correctAnswer"] == "Sunlight"
    assert "fill-in-the-blank" in studio.prompts[-1] and "___" in studio.prompts[-1]
    studio.output[0]["question"] = "Missing blank"
    assert studio.client.post(URL, json=payload).status_code == 502


def test_multi_select_preserves_key_and_references(studio):
    studio.output = [{**QUESTION, "type": "multi-select", "options": ["Water", "Sunlight", "Stone"],
                      "correct_answer": ["Sunlight", "Water"]}]
    result = studio.client.post(URL, json={**studio.request, "kind": "quiz"})
    assert result.status_code == 200, result.text
    question = result.json()["data"]["questions"][0]
    assert question["sourceIndexes"] == [0] and question["correctAnswer"] == ["Sunlight", "Water"]
    assert "✓ Sunlight\n✓ Water" in result.json()["body"]
    assert "multi-select" in studio.prompts[-1]


def test_studio_quiz_hint_is_optional(studio):
    question = {key: value for key, value in QUESTION.items() if key != "hint"}
    studio.output = [question]
    result = studio.client.post(URL, json={**studio.request, "kind": "quiz", "count": 1})
    assert result.status_code == 200, result.text
    assert "hint" not in result.json()["data"]["questions"][0]
    assert "Hint:" not in result.json()["body"]


@pytest.mark.parametrize("change", [
    {"correct_answer": "Missing"}, {"options": ["Sunlight", "Sunlight"]},
    {"type": "short-answer"}, {"type": "true-false", "options": None, "correct_answer": "Yes"},
    {"difficulty": "hard"}, {"explanation": " "}, {"hint": " "}, {"hint": 3}, {"evidence": [0, -1]},
])
def test_studio_rejects_bad_quiz_item_even_after_valid_one(studio, change):
    studio.output = [QUESTION, {**QUESTION, "question": "Second?", **change}]
    result = studio.client.post(URL, json={**studio.request, "kind": "quiz",
                                          "difficulty": "easy", "count": 2})
    assert result.status_code == 502 and result.json()["detail"]["error"] == "invalid_generation"


@pytest.mark.parametrize("output", [
    [CARD, CARD], [{**CARD, "back": " "}], [{**CARD, "evidence": ["0"]}],
    [{**CARD, "evidence": [0, 0]}], [{**CARD, "back": "x" * 30000}],
    [{**CARD, "quote": "PRIVATE_UPSTREAM"}], "PRIVATE_UPSTREAM",
])
def test_studio_rejects_bad_cards_and_count(studio, output):
    studio.output = output
    result = studio.client.post(URL, json=studio.request)
    assert result.status_code == 502 and result.json()["detail"]["error"] == "invalid_generation"
    assert "PRIVATE_UPSTREAM" not in result.text


@pytest.mark.parametrize("version", ["v1", "stale"])
@pytest.mark.parametrize("kind", ["cards", "venn", "scientific"])
def test_studio_v2_uses_only_current_version_and_real_page(studio, monkeypatch, version, kind):
    from rag.test_study import BLOCKS, Storage, Tok

    async def listing(user):
        assert user["uid"] == "alice"
        return {"documents": [SimpleNamespace(id="doc", source_version=version,
                                              filename="margin.pdf", status="partial")]}

    studio.identity["uid"] = "alice"
    lines = PROCESS if kind == "scientific" else ["North: {Oak, Ash}", "north: {Oak, ash}"]
    blocks = BLOCKS if kind == "cards" else [b.model_copy(update={"raw_text": line}) for b, line in zip(BLOCKS, lines)]
    runtime = SimpleNamespace(storage=Storage(blocks), tokenizer=Tok())
    monkeypatch.setattr(upload, "list_documents", listing)
    monkeypatch.setattr(study_tools, "_v2_enabled", lambda: True)
    monkeypatch.setattr(study_tools, "_v2_runtime", lambda: runtime)
    studio.output = [{"front": "Slack?", "back": "No.", "evidence": [1]}]
    result = studio.client.post(URL, json={"kind": kind, "count": 2 if kind == "venn" else 1,
                                           "document_ids": ["doc"], "source_versions": {"doc": version}})
    if version == "stale":
        assert result.status_code == 404 and not studio.prompts
        return
    assert result.status_code == 200, result.text
    if kind != "cards":
        assert result.json()["title"] == ("Venn: North and north" if kind == "venn" else "Process: Ice to Steam")
        assert result.json()["sources"][1] == {
            "title": "margin.pdf", "document_id": "doc", "source_version": version,
            "page_index": 1, "quote": lines[1],
        }
        assert not studio.prompts
        return
    assert result.json()["sources"] == [{
        "title": "margin.pdf", "document_id": "doc", "source_version": version,
        "page_index": 1, "quote": BLOCKS[1].raw_text,
    }]
    assert BLOCKS[1].raw_text in studio.prompts[0] and "Photosynthesis" not in studio.prompts[0]
