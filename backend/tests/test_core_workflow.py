"""Exercise the real mounted API with local storage and deterministic AI output."""
import asyncio
import io
import json
import os
import shutil
import zipfile
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import app as production_app
from app.middleware.auth import get_current_user
from app.routes import chat, study_tools, upload
from app.services import rag_service_improved as rag_module
from app.services.document_service import DocumentService
from app.services.openrouter_service import OPENROUTER_MODELS, OpenRouterError, generate_openrouter_answer as real_completion
from app.services.rag_service_improved import RAGServiceImproved
from app.services.rag_storage import ChatMessage, DocumentChunk, LocalJSONStorage


class OfflineEmbeddings:
    def batch_generate_embeddings(self, texts):
        return [None] * len(texts)

    def is_available(self):
        return False


@pytest.fixture
def workflow(monkeypatch, tmp_path, free_catalog):
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini')
    monkeypatch.setenv('OPENROUTER_API_KEY', 'test-openrouter')
    monkeypatch.delenv('STUDY_OPENROUTER_MODEL', raising=False)
    storage_file = tmp_path / 'rag.json'
    storage = LocalJSONStorage(str(storage_file))
    embeddings = OfflineEmbeddings()
    service = DocumentService(storage=storage, upload_dir=tmp_path / 'uploads', embedding_service=embeddings)
    rag = RAGServiceImproved()
    rag.storage = storage
    rag.embedding_service = embeddings
    prompts = []

    async def complete(model, prompt, **kwargs):
        assert model in OPENROUTER_MODELS
        if kwargs.get('reasoning') is False and prompt.startswith('Choose the evidence'):
            return 'FOCUSED'
        prompts.append(prompt)
        if 'flashcards' in prompt:
            payload = [{'front': 'What is photosynthesis?', 'back': 'Plants convert sunlight to energy.', 'tags': ['biology']}]
        elif 'creating a quiz' in prompt:
            payload = [{'type': 'multiple-choice', 'question': 'What provides energy?', 'hint': 'It shines on plants.', 'options': ['Sunlight', 'Stone'], 'correct_answer': 'Sunlight', 'explanation': 'The document says so.', 'difficulty': 'easy'}]
        elif 'key takeaways' in prompt.lower():
            payload = ['Plants convert sunlight into chemical energy.']
        elif 'Student request:' in prompt:
            return 'Plants convert sunlight into chemical energy.'
        else:
            return 'Plants use sunlight to make chemical energy.'
        return json.dumps(payload)

    monkeypatch.setattr(study_tools, 'generate_openrouter_answer', complete)
    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', complete)
    monkeypatch.setattr(upload, 'document_service', service)
    monkeypatch.setattr(chat, 'rag_service', rag)
    monkeypatch.setattr(study_tools, 'rag_service', rag)
    # Preserve actual production paths and middleware, with fresh limiter state.
    app = FastAPI(middleware=production_app.user_middleware)
    app.include_router(production_app.router)
    identity = {'uid': 'learner-a', 'email': 'a@example.invalid'}
    async def current_user():
        return identity.copy()
    app.dependency_overrides[get_current_user] = current_user
    with TestClient(app) as client:
        yield SimpleNamespace(client=client, app=app, storage=storage, storage_file=storage_file,
                              identity=identity, rag=rag, service=service, prompts=prompts)


def upload_text(client, filename='biology.txt', text=b'Photosynthesis converts sunlight into chemical energy in plants.'):
    response = client.post('/api/upload', files={'files': (filename, text, 'text/plain')})
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload['successful'] == 1, payload
    return payload['documents'][0]['document_id']


@pytest.fixture
def field_study(workflow):
    folder = Path(__file__).resolve().parents[2] / 'evals/fixtures/field-study'
    pdf, correction, other = sorted(folder.glob('0*'))
    response = workflow.client.post('/api/upload', files=[
        ('files', (pdf.name, pdf.read_bytes(), 'application/pdf')),
        ('files', (correction.name, correction.read_bytes(), 'text/plain')),
        ('files', (other.name, other.read_bytes(), 'text/plain')),
    ])
    assert response.status_code == 200, response.text
    assert response.json()['successful'] == 3
    ids = {doc['filename']: doc['document_id'] for doc in response.json()['documents']}
    workflow.rag.storage = LocalJSONStorage(str(workflow.storage_file))
    return {path: ids[path.name] for path in (pdf, correction, other)}


def test_local_ollama_models_are_rejected(workflow, monkeypatch):
    monkeypatch.setenv("OLLAMA_CHAT_ENABLED", "true")
    document_id = upload_text(workflow.client)
    response = workflow.client.post("/api/chat", json={
        "model": "ollama/qwen3.5:4b", "document_ids": [document_id],
        "text": "How many hours per day was the lamp on in the North Fen experiment?",
    })
    assert response.status_code == 422
    assert response.json()["detail"]["error"] == "unsupported_model"
    assert workflow.prompts == []


def test_field_study_restore_preserves_original_grants_and_revocation(
    workflow, field_study, tmp_path, tmp_path_factory, monkeypatch,
):
    from app.services import library

    monkeypatch.setattr(library, 'get_data_dir', lambda: tmp_path)
    client = workflow.client
    pdf = next(iter(field_study))
    doc_id = field_study[pdf]
    docs = client.get('/api/documents').json()['documents']
    version = next(d['source_version'] for d in docs if d['id'] == doc_id)
    note = {'kind': 'note', 'title': 'Trial', 'body': 'Willow measurements',
            'sources': [{'document_id': doc_id, 'source_version': version,
                         'title': pdf.name, 'page_index': 1, 'quote': 'Willow'}]}
    item = client.post('/api/library', json=note).json()
    share = f"/api/library/{item['id']}/share?revision=1"
    revoked = client.post(share).json()
    assert client.delete(share).status_code == 204
    active = client.post(share).json()
    assert active != revoked

    # Snapshot after revocation, with writes paused. Reopen only the isolated copy.
    restored = tmp_path_factory.mktemp('restore') / 'volume'
    shutil.copytree(tmp_path, restored)
    assert client.delete(share).status_code == 204
    monkeypatch.setattr(library, 'get_data_dir', lambda: restored)
    storage = LocalJSONStorage(str(restored / 'rag.json'))
    service = DocumentService(storage=storage, upload_dir=restored / 'uploads',
                              embedding_service=OfflineEmbeddings())
    monkeypatch.setattr(upload, 'document_service', service)
    workflow.rag.storage = storage
    content = f'/api/documents/{doc_id}/content'
    assert client.get(content).content == pdf.read_bytes()
    assert client.get(content, params={'source_version': 'stale'}).status_code == 409
    stale = {**note, 'sources': [{**note['sources'][0], 'source_version': 'stale'}]}
    assert client.post('/api/library', json=stale).status_code == 404
    assert client.get('/api/library').json()['items'] == [{**item, 'shared': True}]
    workflow.identity['uid'] = 'learner-b'
    assert client.get(content).status_code == 404
    assert client.get('/api/library').json()['items'] == []
    assert client.post('/api/library/shared', json=revoked).status_code == 404
    assert client.post('/api/library/shared', json=active).json() == {
        key: note[key] for key in ('kind', 'title', 'body')
    }
    workflow.identity['uid'] = 'learner-a'
    assert client.delete(share).status_code == 204
    workflow.identity['uid'] = 'learner-b'
    assert client.post('/api/library/shared', json=active).status_code == 404


def test_field_study_tutor_scope_after_reload(workflow, field_study):
    report, correction, trial = field_study.values()

    def ask(ids, question, **style):
        response = workflow.client.post('/api/chat', json={
            'text': question, 'document_ids': ids, **style,
        })
        assert response.status_code == 200, response.text
        return {source['document_id'] for source in response.json()['sources']}

    question = "What was Willow's day 6 dry mass and percentage increase?"
    assert ask([report], question) == {report}
    assert '3.60' in workflow.prompts[-1] and 'LANTERN-93' not in workflow.prompts[-1]
    assert ask([report, correction], 'Recalculate with the correction and compare with Alder.',
               study_mode='learning_guide', answer_length='detailed',
               custom_instructions='Show the calculation.') == {report, correction}
    prompt = workflow.prompts[-1]
    assert 'Learning guide mode' in prompt and 'Answer length: detailed' in prompt
    assert 'Show the calculation.' in prompt and 'LANTERN-93' not in prompt
    assert '0.40' in prompt and '3.60' in prompt
    assert ask([report, correction, trial], 'Contrast the Willow measurements by trial.') == {
        report, correction, trial,
    }
    assert 'LANTERN-93' in workflow.prompts[-1]
    assert ask([correction], 'What was the initial Willow mass?') == {correction}
    assert '2.00' not in workflow.prompts[-1] and 'LANTERN-93' not in workflow.prompts[-1]
    count = len(workflow.prompts)
    assert not ask([], question)
    workflow.identity['uid'] = 'learner-b'
    assert not ask([report], question)
    assert len(workflow.prompts) == count


def test_field_study_batch_survives_reload_and_scopes_quiz_evidence(workflow, field_study):
    pdf, correction, other = field_study
    markers = {pdf: 'REED-42', correction: 'NF-17-R1', other: 'LANTERN-93'}
    for source, marker in markers.items():
        result = workflow.client.post('/api/study/quiz', json={
            'document_id': field_study[source], 'question_count': 1,
        })
        assert result.status_code == 200, result.text
        assert [value for value in markers.values() if value in workflow.prompts[-1]] == [marker]
    workflow.identity['uid'] = 'learner-b'
    assert workflow.client.get(f'/api/documents/{field_study[pdf]}/content').status_code == 404
    assert workflow.client.post('/api/study/quiz', json={'document_id': field_study[pdf]}).status_code == 404
    assert len(workflow.prompts) == 3


def test_studio_generates_from_selected_files_and_saves_validated_sources(workflow, monkeypatch, tmp_path):
    monkeypatch.setenv('ACADIRA_DATA_DIR', str(tmp_path))
    ids = [upload_text(workflow.client, name + '.txt', (name + ' notes').encode())
           for name in ('Willow', 'Alder', 'Distractor')]
    calls = []

    async def complete(model, prompt, **kwargs):
        calls.append(prompt)
        return json.dumps([{'heading': 'Comparison', 'text': 'Both trees.', 'evidence': [0, 1]}])

    monkeypatch.setattr(study_tools, 'generate_openrouter_answer', complete)
    request = {'kind': 'comparison', 'document_ids': ids[:2], 'count': 1}
    generate = '/api/studio/generate'
    response = workflow.client.post(generate, json=request)
    assert response.status_code == 200, response.text
    draft = response.json()
    assert len(calls) == 1 and 'Distractor' not in calls[0]
    assert all(name in calls[0] for name in ('Willow', 'Alder'))
    assert [s['document_id'] for s in draft['sources']] == ids[:2]
    assert draft['data']['sections'][0]['sourceIndexes'] == [0, 1]
    saved = workflow.client.post('/api/library', json=draft)
    assert saved.status_code == 200, saved.text
    assert workflow.client.get('/api/library').json()['items'] == [saved.json()]
    for selection in [[], ids[:1] * 2, [ids[0], 'missing']]:
        assert workflow.client.post(generate, json={**request, 'document_ids': selection}).status_code in (404, 422)
    workflow.identity['uid'] = 'learner-b'
    assert workflow.client.post(generate, json=request).status_code == 404
    assert workflow.client.post('/api/library', json=draft).status_code == 404
    assert workflow.client.get('/api/library').json() == {'items': []}
    assert len(calls) == 1


@pytest.mark.parametrize('payload', [
    [], [{'heading': 'Empty', 'text': ' ', 'evidence': [0]}],
    [{'heading': 'Unknown', 'text': 'Unsupported.', 'evidence': [99]}],
    [{'heading': 'Missing', 'text': 'Unsupported.', 'evidence': []}],
    [{'heading': 'Bool', 'text': 'Wrong type.', 'evidence': [False]}],
])
def test_studio_rejects_unsupported_sections(workflow, monkeypatch, payload):
    async def complete(*args, **kwargs):
        return json.dumps(payload)
    monkeypatch.setattr(study_tools, 'generate_openrouter_answer', complete)
    response = workflow.client.post('/api/studio/generate', json={
        'kind': 'guide', 'document_ids': [upload_text(workflow.client)], 'count': 1,
    })
    assert response.status_code == 502
    assert response.json()['detail']['error'] == 'invalid_generation'


def test_upload_retrieve_chat_and_all_study_tools(workflow):
    document_id = upload_text(workflow.client)
    listed = workflow.client.get('/api/documents')
    assert listed.status_code == 200
    assert listed.json()['documents'][0]['id'] == document_id
    original = workflow.client.get(f'/api/documents/{document_id}/content')
    assert original.status_code == 200
    assert b'Photosynthesis' in original.content

    response = workflow.client.post('/api/chat', json={
        'text': 'Explain photosynthesis sunlight chemical energy plants',
        'model': OPENROUTER_MODELS[0], 'document_ids': [document_id],
    })
    assert response.status_code == 200, response.text
    assert response.json()['blocks'][0]['value'] == 'Plants convert sunlight into chemical energy.'
    assert response.json()['sources'][0]['document_id'] == document_id
    # Citations must not present chunk numbers as PDF page numbers.
    assert 'page' not in response.json()['sources'][0]
    history = asyncio.run(workflow.storage.get_chat_history('learner-a'))
    assert history == []
    reloaded = LocalJSONStorage(str(workflow.storage_file))
    assert asyncio.run(reloaded.get_chat_history('learner-a')) == []
    assert asyncio.run(reloaded.get_chunks('learner-a'))[0].document_id == document_id

    for tool, fields in [('flashcards', {'count': 1}), ('quiz', {'question_count': 1}),
                         ('summary', {'mode': 'brief'}), ('takeaways', {'count': 1})]:
        result = workflow.client.post(f'/api/study/{tool}', json={'document_id': document_id, **fields})
        assert result.status_code == 200, (tool, result.text)
        assert result.json()
    assert all('Photosynthesis' in prompt for prompt in workflow.prompts)
    assert len(workflow.prompts) == 5

STUDY_CASES = [
    ('flashcards', {'count': 1}, [
        {'front': 'What is photosynthesis?', 'back': 'Plants convert sunlight to energy.', 'tags': ['biology']},
    ]),
    ('quiz', {'question_count': 1}, [
        {'type': 'short-answer', 'question': 'What provides energy?', 'hint': 'It shines on plants.',
         'options': None, 'correct_answer': 'Sunlight', 'explanation': 'The document says so.',
         'difficulty': 'easy'},
    ]),
    ('quiz', {'question_count': 1}, [
        {'type': 'multi-select', 'question': 'Which inputs?', 'options': ['Light', 'Water', 'Stone'],
         'correct_answer': ['Water', 'Light'], 'explanation': 'Both are required.', 'difficulty': 'easy'},
    ]),
    ('quiz', {'question_count': 1}, [
        {'type': 'fill-in-the-blank', 'question': 'Plants convert ___ into chemical energy.', 'options': None,
         'correct_answer': 'sunlight', 'explanation': 'Photosynthesis uses sunlight.', 'difficulty': 'easy'},
    ]),
    ('summary', {'mode': 'brief'}, {'summary': 'Plants use sunlight to make chemical energy.', 'mode': 'brief'}),
    ('takeaways', {'count': 1}, ['Plants convert sunlight into chemical energy.']),
]


@pytest.mark.parametrize('model', OPENROUTER_MODELS)
@pytest.mark.parametrize('fenced', [False, True])
@pytest.mark.parametrize('tool,fields,expected', STUDY_CASES)
def test_openrouter_study_tools_keep_response_contract(workflow, monkeypatch, model, fenced, tool, fields, expected):
    monkeypatch.setenv('STUDY_OPENROUTER_MODEL', model)
    document_id = upload_text(workflow.client)
    upload_text(workflow.client, 'private.txt', b'UNSELECTED_PRIVATE_CONTENT')
    calls = []

    async def complete(model_id, prompt, **kwargs):
        assert kwargs == {'reasoning': False}
        calls.append((model_id, prompt))
        if tool == 'summary':
            return expected['summary']
        text = json.dumps(expected)
        return f'```json\n{text}\n```' if fenced else text

    monkeypatch.setattr(study_tools, 'generate_openrouter_answer', complete, raising=False)
    response = workflow.client.post(f'/api/study/{tool}', json={'document_id': document_id, **fields})
    assert response.status_code == 200, response.text
    assert response.json() == expected
    [(sent_model, prompt)] = calls
    assert sent_model == model
    assert 'Photosynthesis converts sunlight' in prompt
    assert tool != 'quiz' or ('short hint' in prompt and 'multi-select' in prompt)
    assert tool != 'quiz' or ('fill-in-the-blank' in prompt and '___' in prompt)
    assert 'UNSELECTED_PRIVATE_CONTENT' not in prompt
    assert workflow.prompts == []  # Never fall back to Gemini.


def test_quiz_response_includes_hint_only_when_present(workflow, monkeypatch):
    monkeypatch.setenv('STUDY_OPENROUTER_MODEL', OPENROUTER_MODELS[0])
    document_id = upload_text(workflow.client)
    base = {'type': 'short-answer', 'question': 'What provides energy?', 'options': None,
            'correct_answer': 'Sunlight', 'explanation': 'The document says so.', 'difficulty': 'easy'}
    for payload, expected in [({**base, 'hint': 'It shines on plants.'}, 'It shines on plants.'), (base, None)]:
        async def complete(model_id, prompt, **kwargs):
            return json.dumps([payload])
        monkeypatch.setattr(study_tools, 'generate_openrouter_answer', complete, raising=False)
        response = workflow.client.post('/api/study/quiz', json={'document_id': document_id, 'question_count': 1})
        assert response.status_code == 200, response.text
        body = response.json()[0]
        assert body.get('hint') == expected
        if expected is None:
            assert 'hint' not in body


@pytest.mark.parametrize('tool,fields,expected', STUDY_CASES)
@pytest.mark.parametrize('status,error', [
    (429, 'model_overload'), (503, 'provider_configuration'),
    (504, 'provider_timeout'), (502, 'provider_error'),
])
def test_openrouter_study_provider_errors_are_structured(workflow, monkeypatch, tool, fields, expected, status, error):
    monkeypatch.setenv('STUDY_OPENROUTER_MODEL', OPENROUTER_MODELS[0])
    document_id = upload_text(workflow.client)
    failure = OpenRouterError(status, error, 'The AI service is unavailable.', 'Please try again later.', retry_after=30)

    async def fail(*args, **kwargs):
        assert kwargs == {'reasoning': False}
        raise failure

    monkeypatch.setattr(study_tools, 'generate_openrouter_answer', fail, raising=False)
    response = workflow.client.post(f'/api/study/{tool}', json={'document_id': document_id, **fields})
    assert response.status_code == status
    assert response.json() == {'detail': failure.detail}
    assert workflow.prompts == []


@pytest.mark.parametrize('tool,fields,expected', STUDY_CASES)
def test_openrouter_study_missing_key_and_document_access(workflow, monkeypatch, tool, fields, expected):
    monkeypatch.setattr(study_tools, 'generate_openrouter_answer', real_completion)
    monkeypatch.setenv('STUDY_OPENROUTER_MODEL', OPENROUTER_MODELS[0])
    monkeypatch.delenv('OPENROUTER_API_KEY', raising=False)
    document_id = upload_text(workflow.client)
    body = {'document_id': document_id, **fields}
    response = workflow.client.post(f'/api/study/{tool}', json=body)
    assert response.status_code == 503
    assert response.json()['detail']['error'] == 'provider_configuration'
    workflow.identity['uid'] = 'learner-b'
    assert workflow.client.post(f'/api/study/{tool}', json=body).status_code == 404
    workflow.app.dependency_overrides.clear()
    assert workflow.client.post(f'/api/study/{tool}', json=body).status_code in (401, 403)
    assert workflow.prompts == []


@pytest.mark.parametrize('model', ['unlisted/model:free', 'google/gemma-4-31b-it'])
def test_openrouter_study_rejects_unlisted_and_paid_models(workflow, monkeypatch, model):
    monkeypatch.setenv('STUDY_OPENROUTER_MODEL', model)
    document_id = upload_text(workflow.client)

    async def no_completion(*args, **kwargs):
        pytest.fail('Unsupported study models must not reach any provider')

    monkeypatch.setattr(study_tools, 'generate_openrouter_answer', no_completion, raising=False)
    response = workflow.client.post('/api/study/summary', json={'document_id': document_id})
    assert response.status_code == 503
    assert response.json()['detail']['error'] == 'provider_configuration'
    assert workflow.prompts == []


@pytest.mark.parametrize('tool,payload', [
    ('flashcards', 'not JSON: PRIVATE_UPSTREAM_BODY'),
    ('flashcards', '[]'),
    ('flashcards', '{}'),
    ('flashcards', '[{"front": "Question"}]'),
    ('flashcards', '[{"front": 12, "back": "Answer"}]'),
    ('quiz', '[{"type": "unsupported", "question": "Q", "correct_answer": "A", "explanation": "E", "difficulty": "easy"}]'),
    ('quiz', '[{}]'),
    ('quiz', '[{"type":"multiple-choice","question":"Q","options":["A","B"],"correct_answer":"C","explanation":"E","difficulty":"easy"}]'),
    ('quiz', '[{"type":"true-false","question":"Q","correct_answer":"Maybe","explanation":"E","difficulty":"easy"}]'),
    ('quiz', '[{"type":"short-answer","question":"Q","correct_answer":" ","explanation":"E","difficulty":"easy"}]'),
    ('takeaways', '["One", "Two"]'),
    ('takeaways', '[12]'),
    ('takeaways', '{"takeaways": ["One"]}'),
    ('summary', '   '),
])
def test_openrouter_study_rejects_malformed_generation(workflow, monkeypatch, tool, payload):
    monkeypatch.setenv('STUDY_OPENROUTER_MODEL', OPENROUTER_MODELS[0])
    document_id = upload_text(workflow.client)

    async def complete(*args, **kwargs):
        assert kwargs == {'reasoning': False}
        return payload

    monkeypatch.setattr(study_tools, 'generate_openrouter_answer', complete, raising=False)
    response = workflow.client.post(f'/api/study/{tool}', json={
        'document_id': document_id, 'count': 1, 'question_count': 1,
    })
    assert response.status_code == 502
    detail = response.json()['detail']
    assert detail['error'] == 'invalid_generation'
    assert detail['message'] and detail['suggestion']
    assert 'PRIVATE_UPSTREAM_BODY' not in response.text
    assert workflow.prompts == []


@pytest.mark.parametrize('count', [0, 1])
def test_v2_quiz_rejects_incomplete_sets(workflow, monkeypatch, count):
    monkeypatch.setattr(study_tools, '_v2_enabled', lambda: True)
    monkeypatch.setattr(study_tools, '_v2_runtime', lambda: SimpleNamespace(storage=None, tokenizer=None))

    async def partial(*args, **kwargs):
        return SimpleNamespace(items=[{'question': 'Q', 'correct_answer': 'A'}] * count)

    monkeypatch.setattr(study_tools, 'quiz_from_source', partial)
    response = workflow.client.post('/api/study/quiz', json={'document_id': 'demo', 'question_count': 2})
    assert response.status_code == 502
    assert response.json()['detail']['error'] == 'invalid_generation'


def test_account_and_selected_document_boundaries(workflow):
    document_id = upload_text(workflow.client)
    # An explicitly empty selection must not silently search every uploaded file.
    no_selection = workflow.client.post('/api/chat', json={'text': 'photosynthesis sunlight', 'document_ids': []})
    assert no_selection.json()['sources'] == []
    assert workflow.prompts == []
    workflow.identity['uid'] = 'learner-b'
    assert workflow.client.get('/api/documents').json()['documents'] == []
    assert workflow.client.get(f'/api/documents/{document_id}/content').status_code == 404
    assert workflow.client.delete(f'/api/documents/{document_id}').status_code == 404
    assert workflow.client.post('/api/study/flashcards', json={'document_id': document_id}).status_code == 404
    workflow.identity['uid'] = 'learner-a'
    assert workflow.client.delete(f'/api/documents/{document_id}').status_code == 200
    assert workflow.client.get('/api/documents').json()['documents'] == []
    assert workflow.client.get(f'/api/documents/{document_id}/content').status_code == 404


def test_selected_sources_exclude_other_documents(workflow):
    selected_id = upload_text(workflow.client)
    upload_text(workflow.client, 'unrelated.txt', b'PRIVATE_UNSELECTED_CONTENT about geology and sedimentary rock.')
    response = workflow.client.post('/api/chat', json={
        'text': 'Explain photosynthesis sunlight chemical energy plants', 'document_ids': [selected_id],
    })
    assert response.status_code == 200
    assert workflow.prompts
    assert 'PRIVATE_UNSELECTED_CONTENT' not in workflow.prompts[-1]
    assert {source['document_id'] for source in response.json()['sources']} == {selected_id}
    assert response.json()['sources'][0]['quote'] == 'Photosynthesis converts sunlight into chemical energy in plants.'
    assert 'PRIVATE_UNSELECTED_CONTENT' not in response.text


def test_unrelated_chunks_do_not_ground_an_answer(workflow):
    document_id = upload_text(workflow.client)
    context, sources, _ = asyncio.run(workflow.rag._retrieve_context_hybrid(
        'Who discovered quasars?', 'learner-a', document_ids=[document_id],
    ))
    assert context == '' and sources == []
    result = workflow.client.post('/api/chat', json={
        'text': 'Who discovered quasars?', 'document_ids': [document_id],
    })
    assert result.status_code == 200
    assert result.json()['sources'] == []
    assert workflow.prompts == []


@pytest.mark.parametrize('query', [
    'please summarize the lecture',
    'summarize the doc please',
    'Can you summarise these docs?',
    'Give me a summary of this doc.',
    'summarize this presentation',
    'give me an overview of these documents',
    'What are the key takeaways from the selected documents?',
    'Can you summarize the entire lecture?',
])
def test_source_wide_intent_is_explicit(query):
    assert RAGServiceImproved._is_source_wide_request(query)


@pytest.mark.parametrize('query', [
    'summarize the causes of inflation',
    "summarize the lecture's discussion of inflation",
    'summarize this presentation and explain quasars',
    'summarize the lecture about inflation',
    'summarize the doc about inflation',
    'summarize my highlights',
    'give me an overview of these documents and my annotations',
    'help me upload documents',
    'What are the key points to remember?',
])
def test_focused_mixed_and_help_requests_keep_retrieval(query):
    assert not RAGServiceImproved._is_source_wide_request(query)


@pytest.mark.parametrize('extension', ['txt', 'pptx'])
@pytest.mark.parametrize('model', OPENROUTER_MODELS)
def test_source_wide_chat_uses_indexed_beginning_and_end(workflow, monkeypatch, extension, model):
    text = 'OPENING_EVIDENCE ' + ('Plants store solar energy in sugars. ' * 280) + ' LATE_EVIDENCE'
    data = text.encode()
    if extension == 'pptx':
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, 'w') as archive:
            archive.writestr('ppt/slides/slide1.xml',
                            '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
                            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                            f'<a:t>{text}</a:t></p:sld>')
        data = stream.getvalue()
    document_id = upload_text(workflow.client, f'lecture.{extension}', data)
    upload_text(workflow.client, 'private.txt', b'PRIVATE_UNSELECTED_CONTENT')
    asyncio.run(workflow.storage.add_chunks([
        DocumentChunk('PRIVATE_HIGHLIGHT', None, document_id, f'lecture.{extension}', 0, 1,
                      'highlight', 'learner-a'),
    ], 'learner-a'))
    asyncio.run(workflow.storage.add_chat_messages([
        ChatMessage('user', 'UNRELATED_PAST_HELP_REQUEST help me upload documents', 1.0),
    ], 'learner-a'))
    indexed = [chunk for chunk in asyncio.run(workflow.storage.get_chunks('learner-a'))
               if chunk.document_id == document_id and chunk.content_type == 'document']
    before = [(chunk.chunk_index, chunk.content) for chunk in indexed]
    calls = []

    async def complete(model_id, prompt):
        calls.append((model_id, prompt))
        return 'A source-grounded summary.'

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', complete)
    response = workflow.client.post('/api/chat', json={
        'text': 'please summarize the lecture', 'model': model, 'document_ids': [document_id],
    })
    assert response.status_code == 200, response.text
    assert workflow.prompts == []
    assert calls[0][0] == model
    prompt = calls[0][1]
    assert 'OPENING_EVIDENCE' in prompt and 'LATE_EVIDENCE' in prompt
    assert all(json.dumps(chunk.content, ensure_ascii=False)[1:-1] in prompt for chunk in indexed)
    assert f'lecture.{extension}' not in prompt  # The display filename need not leave the app.
    assert 'PRIVATE_UNSELECTED_CONTENT' not in prompt and 'PRIVATE_HIGHLIGHT' not in prompt
    assert 'UNRELATED_PAST_HELP_REQUEST' not in prompt
    sources = response.json()['sources']
    assert [source['chunk_index'] for source in sources] == [chunk.chunk_index for chunk in indexed]
    assert {source['document_id'] for source in sources} == {document_id}
    assert all('page' not in source for source in sources)
    after = [(chunk.chunk_index, chunk.content)
             for chunk in asyncio.run(workflow.storage.get_chunks('learner-a'))
             if chunk.document_id == document_id and chunk.content_type == 'document']
    assert after == before  # Reuse the index, without reingestion.


@pytest.mark.parametrize('code,status', [
    ('model_overload', 429), ('model_unavailable', 503),
    ('provider_timeout', 504), ('provider_error', 502),
])
def test_busy_auto_summary_shows_only_selected_passages(workflow, monkeypatch, code, status):
    chosen = upload_text(workflow.client)
    upload_text(workflow.client, 'other.txt', b'PRIVATE content about other research.')

    async def busy(*args, **kwargs):
        raise OpenRouterError(status, code, 'Unavailable', 'Try later')

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', busy)
    body = {'text': 'summarize the doc please', 'document_ids': [chosen], 'model': 'openrouter/free'}
    result = workflow.client.post('/api/chat', json=body)
    assert result.status_code == 200
    data = result.json()
    assert data['status'] == 'degraded'
    assert 'excerpts' in data['blocks'][0]['value']
    assert data['blocks'][1]['value'] == '• Photosynthesis converts sunlight into chemical energy in plants.'
    assert 'PRIVATE' not in result.text
    assert {source['document_id'] for source in data['sources']} == {chosen}
    for change in [{'text': 'What is photosynthesis?'}, {'model': 'google/gemma-4-31b-it:free'}]:
        assert workflow.client.post('/api/chat', json={**body, **change}).status_code == status

    async def exhausted(*args, **kwargs):
        raise OpenRouterError(429, 'daily_limit_exceeded', 'Daily quota reached', 'Try tomorrow')

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', exhausted)
    assert workflow.client.post('/api/chat', json=body).status_code == 429


def test_source_wide_budget_spreads_over_multiple_long_documents(workflow, monkeypatch):
    monkeypatch.setattr(rag_module, 'MAX_CONTEXT_CHARS', 9000)
    ids = []
    for name in ['first', 'second']:
        ids.append(upload_text(workflow.client, f'{name}.txt',
                               (f'{name}_BEGIN ' + ('Grounded evidence. ' * 4000) + f' {name}_END').encode()))
    context, sources, quality = asyncio.run(workflow.rag._retrieve_context_hybrid(
        'give me an overview of these documents', 'learner-a', document_ids=ids,
    ))
    assert len(context) <= 9000
    assert quality >= workflow.rag.min_similarity_threshold
    assert {source['document_id'] for source in sources} == set(ids)
    assert all(f'{name}_BEGIN' in context and f'{name}_END' in context for name in ['first', 'second'])
    assert 'do not claim complete coverage' in context.lower()
    for document_id in ids:
        indices = [source['chunk_index'] for source in sources if source['document_id'] == document_id]
        assert indices == sorted(set(indices))
    # The compatibility entry point must share source-wide routing.
    assert asyncio.run(workflow.rag._retrieve_context(
        'give me an overview of these documents', 'learner-a', document_ids=ids,
    )) == (context, sources)


def test_source_wide_cap_and_source_metadata_match_excerpts(workflow, monkeypatch):
    monkeypatch.setattr(rag_module, 'MAX_CONTEXT_CHARS', 1000000)
    chunks = [
        DocumentChunk(f'EXCERPT_{index}_START ' + ('evidence ' * 400) + f' EXCERPT_{index}_END',
                      None, 'selected', 'notes.txt', index, 30, 'document', 'learner-a')
        for index in range(30)
    ]
    context, sources = workflow.rag._build_source_wide_context(list(reversed(chunks)), ['selected'])
    assert len(context) <= 24000
    indices = [source['chunk_index'] for source in sources]
    assert indices == sorted(set(indices)) and indices[0] == 0 and indices[-1] == 29
    assert len(indices) < len(chunks)
    for index in range(30):
        assert (f'EXCERPT_{index}_START' in context) == (index in indices)
        assert (f'EXCERPT_{index}_END' in context) == (index in indices)
    assert all(source['title'] == 'notes.txt' and source['document_id'] == 'selected' for source in sources)


@pytest.mark.parametrize('question,excerpt', [
    ('What do neurons do?', 'A neuron transmits signals.'),
    ('What is a neuron?', 'Neurons transmit signals.'),
    ('Explain batteries', 'A battery stores energy.'),
    ('Explain a battery', 'Batteries store energy.'),
])
def test_keyword_retrieval_matches_regular_plurals(workflow, question, excerpt):
    selected = upload_text(workflow.client, 'notes.txt', excerpt.encode())
    upload_text(workflow.client, 'other.txt', question.encode())
    context, sources, _ = asyncio.run(workflow.rag._retrieve_context_hybrid(
        question, 'learner-a', document_ids=[selected],
    ))
    assert excerpt in context
    assert {source['document_id'] for source in sources} == {selected}


def test_keyword_retrieval_prefers_exact_terms_and_rejects_substrings(workflow):
    ids = [upload_text(workflow.client, f'{word}.txt', word.encode())
           for word in ['neuronal', 'neurons', 'neuron']]
    _, sources, _ = asyncio.run(workflow.rag._retrieve_context_hybrid(
        'Explain neuron', 'learner-a', document_ids=ids,
    ))
    assert [source['document_id'] for source in sources] == [ids[2], ids[1]]


def test_highlight_requests_keep_highlight_retrieval(workflow):
    document_id = upload_text(workflow.client)
    asyncio.run(workflow.storage.add_chunks([
        DocumentChunk('SELECTED_HIGHLIGHT', None, document_id, 'biology.txt', 0, 1,
                      'highlight', 'learner-a', highlight_color='yellow'),
        DocumentChunk('UNSELECTED_HIGHLIGHT', None, 'another-id', 'private.txt', 0, 1,
                      'highlight', 'learner-a', highlight_color='yellow'),
    ], 'learner-a'))
    context, sources, _ = asyncio.run(workflow.rag._retrieve_context_hybrid(
        'summarize my yellow highlights', 'learner-a', document_ids=[document_id],
    ))
    assert 'SELECTED_HIGHLIGHT' in context
    assert 'UNSELECTED_HIGHLIGHT' not in context and 'Photosynthesis' not in context
    assert {source['document_id'] for source in sources} == {document_id}


@pytest.mark.parametrize('content_type,content', [('highlight', 'HIGHLIGHT_ONLY'), ('document', ' \n ')])
def test_source_wide_needs_readable_real_document_chunks(workflow, content_type, content):
    asyncio.run(workflow.storage.add_chunks([
        DocumentChunk(content, None, 'selected', 'notes.txt', 0, 1, content_type, 'learner-a'),
    ], 'learner-a'))
    context, sources, quality = asyncio.run(workflow.rag._retrieve_context_hybrid(
        'please summarize the lecture', 'learner-a', document_ids=['selected'],
    ))
    assert (context, sources, quality) == ('', [], 0.0)


@pytest.mark.parametrize('selection', [None, [], ['foreign-id']])
def test_source_wide_requires_accessible_explicit_selection(workflow, selection):
    upload_text(workflow.client)
    response = workflow.client.post('/api/chat', json={
        'text': 'please summarize the lecture', 'document_ids': selection,
    })
    assert response.status_code == 200
    assert response.json()['sources'] == []
    assert 'topic' not in response.json()['blocks'][0]['value'].lower()
    assert workflow.prompts == []


def test_source_wide_does_not_use_other_users_index(workflow):
    document_id = upload_text(workflow.client)
    workflow.identity['uid'] = 'learner-b'
    response = workflow.client.post('/api/chat', json={
        'text': 'summarize this presentation', 'document_ids': [document_id],
    })
    assert response.status_code == 200
    assert response.json()['sources'] == []
    assert workflow.prompts == []


@pytest.mark.parametrize('query', [
    'summarize the causes of quasars',
    "summarize the lecture's discussion of quasars",
    'summarize this presentation and explain quasars',
])
def test_source_wide_does_not_pad_unknown_focused_requests(workflow, query):
    document_id = upload_text(workflow.client)
    response = workflow.client.post('/api/chat', json={'text': query, 'document_ids': [document_id]})
    assert response.status_code == 200
    assert response.json()['sources'] == []
    assert workflow.prompts == []


@pytest.mark.parametrize('model', [
    'nvidia/nemotron-3.5-lightning:free',
    'google/gemma-4-31b-it:free',
])
def test_openrouter_chat_uses_only_relevant_selected_content(workflow, monkeypatch, model):
    selected_id = upload_text(workflow.client)
    irrelevant_id = upload_text(workflow.client, 'unrelated.txt', b'SELECTED_BUT_UNRELATED about sedimentary rock.')
    upload_text(workflow.client, 'unselected.txt', b'UNSELECTED_CONTENT also discusses photosynthesis.')
    asyncio.run(workflow.storage.add_chat_messages([ChatMessage('user', 'PAST_PRIVATE_MESSAGE', 1.0)], 'learner-a'))
    calls = []

    async def complete(model_id, prompt, **kwargs):
        if kwargs.get('reasoning') is False:
            assert 'PRIVATE' not in prompt and 'UNSELECTED' not in prompt
            return 'SEARCH: photosynthesis'
        calls.append((model_id, prompt))
        return 'Plants convert sunlight into chemical energy.'

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', complete, raising=False)
    result = workflow.client.post('/api/chat', json={
        'text': 'What is photosynthesis?', 'model': model,
        'document_ids': [selected_id, irrelevant_id],
    })
    assert result.status_code == 200, result.text
    assert result.json()['blocks'][0]['value'] == 'Plants convert sunlight into chemical energy.'
    assert {source['document_id'] for source in result.json()['sources']} == {selected_id}
    [(sent_model, prompt)] = calls
    assert sent_model == model
    assert 'What is photosynthesis?' in prompt and 'Photosynthesis converts sunlight' in prompt
    assert 'SELECTED_BUT_UNRELATED' not in prompt and 'UNSELECTED_CONTENT' not in prompt
    assert 'PAST_PRIVATE_MESSAGE' not in prompt
    assert workflow.prompts == []
    history = asyncio.run(workflow.storage.get_chat_history('learner-a'))
    assert [message.content for message in history] == ['PAST_PRIVATE_MESSAGE']


def test_openrouter_does_not_send_unselected_or_other_users_documents(workflow, monkeypatch):
    document_id = upload_text(workflow.client)

    async def no_completion(*args):
        pytest.fail('Unselected or inaccessible content must not reach OpenRouter')

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', no_completion, raising=False)
    body = {'text': 'Explain photosynthesis sunlight chemical energy plants', 'model': 'google/gemma-4-31b-it:free'}
    unselected = workflow.client.post('/api/chat', json=body)
    workflow.identity['uid'] = 'learner-b'
    unauthorized = workflow.client.post('/api/chat', json={**body, 'document_ids': [document_id]})
    for response in [unselected, unauthorized]:
        assert response.status_code == 200
        assert response.json()['sources'] == []
    assert workflow.prompts == []


def test_openrouter_missing_key_returns_a_clean_error_and_no_history(workflow, monkeypatch):
    monkeypatch.delenv('OPENROUTER_API_KEY', raising=False)
    document_id = upload_text(workflow.client)
    response = workflow.client.post('/api/chat', json={
        'text': 'What is photosynthesis?', 'model': 'google/gemma-4-31b-it:free',
        'document_ids': [document_id],
    })
    assert response.status_code == 503
    assert response.json()['detail']['error'] == 'provider_configuration'
    assert workflow.prompts == []
    assert asyncio.run(workflow.storage.get_chat_history('learner-a')) == []


def test_unknown_free_model_is_rejected_not_routed_to_gemini(workflow):
    document_id = upload_text(workflow.client)
    response = workflow.client.post('/api/chat', json={
        'text': 'Explain photosynthesis sunlight chemical energy plants',
        'model': 'unlisted/model:free', 'document_ids': [document_id],
    })
    assert response.status_code == 422
    assert workflow.prompts == []


def test_openrouter_decisions_model_is_explained_without_a_chat_call(workflow, monkeypatch):
    document_id = upload_text(workflow.client)
    calls = []

    async def complete(*args):
        calls.append(args)
        return "Should not generate an answer."

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', complete)
    response = workflow.client.post('/api/chat', json={
        'text': 'What is photosynthesis?', 'model': 'perplexity/pplx-decider-v1.3:free',
        'document_ids': [document_id],
    })
    assert response.status_code == 422
    assert response.json()['detail']['error'] == 'model_not_for_chat'
    assert 'Decisions API' in response.json()['detail']['suggestion']
    assert calls == [] and workflow.prompts == []


def test_clear_history_preserves_other_user(workflow):
    for user in ['learner-a', 'learner-b']:
        asyncio.run(workflow.storage.add_chat_messages([ChatMessage('user', 'saved', 1.0)], user))
    response = workflow.client.delete('/api/chat/history')
    assert response.status_code == 200
    assert asyncio.run(workflow.storage.get_chat_history('learner-a')) == []
    assert len(asyncio.run(workflow.storage.get_chat_history('learner-b'))) == 1


def document_bytes(extension):
    if extension == 'pdf':
        import fitz
        document = fitz.open()
        document.new_page().insert_text((72, 72), 'Photosynthesis uses sunlight.')
        data = document.tobytes()
        document.close()
        return data
    if extension == 'docx':
        from docx import Document
        document = Document()
        document.add_paragraph('Photosynthesis uses sunlight.')
        stream = io.BytesIO()
        document.save(stream)
        return stream.getvalue()
    if extension == 'pptx':
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, 'w') as archive:
            archive.writestr('ppt/slides/slide1.xml', '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:t>Photosynthesis uses sunlight.</a:t></p:sld>')
        return stream.getvalue()
    if extension == 'rtf':
        return br'{\rtf1\ansi Photosynthesis uses \b sunlight\b0.}'
    return b'Photosynthesis uses sunlight.'


@pytest.mark.parametrize('extension', ['txt', 'md', 'pdf', 'docx', 'pptx', 'rtf'])
def test_supported_formats_are_extracted_and_indexed(workflow, extension):
    document_id = upload_text(workflow.client, f'notes.{extension}', document_bytes(extension))
    chunks = asyncio.run(workflow.storage.get_chunks('learner-a'))
    content = ' '.join(chunk.content for chunk in chunks if chunk.document_id == document_id)
    assert 'Photosynthesis' in content and 'sunlight' in content
    assert '\\rtf' not in content


def test_errors_and_auth_are_not_disguised_as_success(workflow, monkeypatch):
    assert workflow.client.post('/api/upload', files={'files': ('bad.xyz', b'bad', 'text/plain')}).status_code == 400
    monkeypatch.setattr(upload, 'MAX_FILE_SIZE_BYTES', 4)
    assert workflow.client.post('/api/upload', files={'files': ('large.txt', b'large content', 'text/plain')}).status_code == 413
    assert workflow.client.get('/api/documents').json()['documents'] == []
    workflow.app.dependency_overrides.clear()
    assert workflow.client.post('/api/chat', json={'text': 'hello'}).status_code in (401, 403)
    assert workflow.client.get('/api/documents').status_code in (401, 403)


def test_failed_persistence_does_not_report_a_ready_document(workflow, monkeypatch):
    def fail_save(*args):
        raise OSError("disk full")
    monkeypatch.setattr(workflow.storage, '_save_state', fail_save)
    response = workflow.client.post('/api/upload', files={'files': ('notes.txt', b'Useful study notes.', 'text/plain')})
    assert response.status_code == 200
    assert response.json()['failed'] == 1
    assert response.json()['successful'] == 0
    assert workflow.client.get('/api/documents').json()['documents'] == []
    assert not any(path.is_file() for path in workflow.service.upload_dir.rglob('*'))


def test_legacy_history_without_timestamps_is_readable(tmp_path):
    path = tmp_path / 'legacy.json'
    path.write_text(json.dumps({'documents': {}, 'chat_history': {
        'learner-a': [{'role': 'user', 'content': 'An older conversation'}],
    }}))
    storage = LocalJSONStorage(str(path))
    messages = asyncio.run(storage.get_chat_history('learner-a'))
    assert messages[0].content == 'An older conversation'


def test_provider_failure_is_an_error_and_does_not_save_an_answer(workflow, monkeypatch):
    document_id = upload_text(workflow.client)
    async def fail_generation(*args, **kwargs):
        raise OpenRouterError(503, "provider_configuration", "Unavailable", "Try later")
    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', fail_generation)
    result = workflow.client.post('/api/chat', json={
        'text': 'Explain photosynthesis sunlight chemical energy plants', 'document_ids': [document_id],
    })
    assert result.status_code == 503
    assert result.json()['detail']['error'] == 'provider_configuration'
    assert asyncio.run(workflow.storage.get_chat_history('learner-a')) == []


def test_legacy_user_history_never_enters_a_new_openrouter_prompt(workflow):
    first = upload_text(workflow.client, 'first.txt', b'PRIVATE_A')
    selected = upload_text(workflow.client)
    asyncio.run(workflow.storage.add_chat_messages([
        ChatMessage('assistant', 'PRIVATE_A', 1.0)
    ], 'learner-a'))

    for deleted in [False, True]:
        if deleted:
            assert workflow.client.delete(f'/api/documents/{first}').status_code == 200
        response = workflow.client.post('/api/chat', json={
            'text': 'Explain photosynthesis', 'document_ids': [selected],
        })
        assert response.status_code == 200
        assert {source['document_id'] for source in response.json()['sources']} == {selected}
        assert 'Photosynthesis' in workflow.prompts[-1]
        assert 'PRIVATE_A' not in workflow.prompts[-1]


@pytest.mark.parametrize("question", [
    "Summarize this PDF", "Give me a summary of this", "What is this document about?",
    "Summarise it", "Summarize", "What are these slides about?",
])
def test_plain_overview_uses_only_selected_material(workflow, question):
    chosen = upload_text(workflow.client)
    upload_text(workflow.client, 'other.txt', b'Unselected geological material.')
    result = workflow.client.post('/api/chat', json={'text': question, 'document_ids': [chosen]})
    assert result.status_code == 200
    assert [s['document_id'] for s in result.json()['sources']] == [chosen]
    assert 'Photosynthesis' in workflow.prompts[0]
    assert 'Unselected geological' not in workflow.prompts[0]


def test_query_boilerplate_is_not_evidence(workflow):
    chosen = upload_text(workflow.client, 'lecture.txt', b'This document contains lecture notes on biology.')
    result = workflow.client.post('/api/chat', json={
        'text': 'What does this document say about quasars?', 'document_ids': [chosen],
    })
    assert result.json()['sources'] == []
    assert workflow.prompts == []


@pytest.mark.parametrize("question", [
    "summarize the doc please",
    "Can you please summarize the uploaded PDF?",
    "Give me a brief summary of this PDF.",
    "Summarize this PDF in bullet points",
])
def test_pdf_overview_across_pages(workflow, question):
    import fitz

    with fitz.open() as pdf:
        for text in ("First evidence: roots absorb water.", "Last evidence: leaves release oxygen."):
            pdf.new_page().insert_text((72, 72), text)
        data = pdf.tobytes()
    response = workflow.client.post('/api/upload', files={'files': ('biology.pdf', data, 'application/pdf')})
    chosen = response.json()['documents'][0]['document_id']
    assert chosen
    result = workflow.client.post('/api/chat', json={'text': question, 'document_ids': [chosen]})
    assert result.status_code == 200
    assert {s['document_id'] for s in result.json()['sources']} == {chosen}
    assert 'roots absorb water' in workflow.prompts[0]
    assert 'leaves release oxygen' in workflow.prompts[0]


@pytest.mark.parametrize("question", [
    "What does the lecture say about quasars?",
    "Summarize the lecture about quasars",
    "According to this PDF, what are quasars?",
    "Can you explain quasars from the uploaded PDF?",
])
def test_lecture_words_alone_do_not_trigger_generation(workflow, question):
    chosen = upload_text(workflow.client, 'lecture.txt', b'This uploaded PDF contains a lecture on botany.')
    result = workflow.client.post('/api/chat', json={'text': question, 'document_ids': [chosen]})
    assert result.json()['sources'] == []
    assert not workflow.prompts


@pytest.mark.parametrize('question', [
    'Give me an overview of the most important ideas in my selected sources.',
    'How do the main ideas in my selected sources connect? Explain with an example.',
    'Explain the most challenging concept in my selected sources, step by step.',
    'Create 3 practice questions from this PDF.',
    'Turn these notes into a dialogue between two skeptical classmates.',
    'Highlight the main points for me!',
    'just the highlights pls',
])
def test_whole_source_tasks_keep_the_exact_request(workflow, question, monkeypatch):
    selected = upload_text(workflow.client)
    upload_text(workflow.client, 'other.txt', b'PRIVATE_OTHER')
    async def complete(model, prompt, **kwargs):
        if kwargs.get('reasoning') is False:
            assert 'Photosynthesis' not in prompt and 'PRIVATE_OTHER' not in prompt
            assert prompt.endswith(json.dumps(question))
            return 'WHOLE'
        workflow.prompts.append(prompt)
        return 'Student-facing response'

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', complete)
    result = workflow.client.post('/api/chat', json={'text': question, 'document_ids': [selected]})
    assert result.status_code == 200
    [prompt] = workflow.prompts
    assert prompt.endswith(question)
    assert 'Photosynthesis' in prompt and 'PRIVATE_OTHER' not in prompt


@pytest.mark.parametrize('question,plan', [
    ('yo gimme the gist pls', 'WHOLE'),
    ('whats fotosinthesis lol', 'SEARCH: photosynthesis'),
    ('what process turns sunshine into food?', 'SEARCH: photosynthesis'),
])
def test_informal_questions_reach_model_without_literal_hits(workflow, monkeypatch, question, plan):
    chosen = upload_text(workflow.client)
    upload_text(workflow.client, 'private.txt', b'PRIVATE_OTHER photosynthesis')
    calls = []

    async def complete(model, prompt, **kwargs):
        calls.append(prompt)
        return plan if kwargs.get('reasoning') is False else 'Grounded answer'

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', complete)
    result = workflow.client.post('/api/chat', json={'text': question, 'document_ids': [chosen]})
    assert result.status_code == 200
    planning, answer = calls
    assert question in planning and 'Plants' not in planning
    assert answer.endswith(question) and 'Photosynthesis converts' in answer
    assert 'PRIVATE_OTHER' not in planning + answer
    assert {s['document_id'] for s in result.json()['sources']} == {chosen}


@pytest.mark.parametrize('endpoint', ['/api/chat', '/api/chat/stream'])
def test_scoped_follow_up_uses_history_as_hints_only(workflow, monkeypatch, endpoint):
    monkeypatch.setattr(chat.config, 'RAG_V2_PLANNING_ENABLED', True)
    chosen = upload_text(workflow.client)
    calls = []

    async def complete(model, prompt, **kwargs):
        calls.append(prompt)
        return 'SEARCH: photosynthesis' if kwargs.get('reasoning') is False else 'Grounded answer'

    async def stream(model, prompt, **kwargs):
        calls.append(prompt)
        yield 'Grounded answer'

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', complete)
    monkeypatch.setattr(rag_module, 'stream_openrouter_answer', stream)
    result = workflow.client.post(endpoint, json={
        'text': 'and why tho?', 'document_ids': [chosen], 'recent_questions': ['Explain photosynthesis'],
    })
    assert result.status_code == 200 and 'Grounded answer' in result.text
    planning, answer = calls
    assert 'Explain photosynthesis' in planning and 'Photosynthesis converts' not in planning
    assert 'Photosynthesis converts' in answer and answer.endswith('and why tho?')
    assert 'Explain photosynthesis' not in answer


def test_planner_timeout_is_not_insufficient_evidence(workflow, monkeypatch):
    chosen = upload_text(workflow.client)

    async def timeout(*args, **kwargs):
        raise asyncio.TimeoutError

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', timeout)
    result = workflow.client.post('/api/chat', json={'text': 'gimme the gist', 'document_ids': [chosen]})
    assert result.status_code == 504
    assert result.json()['detail']['error'] == 'provider_timeout'


def test_unmatched_rewrite_keeps_literal_evidence_and_excludes_private_marks(workflow, monkeypatch):
    chosen = upload_text(workflow.client)
    asyncio.run(workflow.storage.add_chunks([
        DocumentChunk('PRIVATE_HIGHLIGHT photosynthesis', None, chosen, 'biology.txt', 0, 1,
                      'highlight', 'learner-a'),
    ], 'learner-a'))

    async def complete(model, prompt, **kwargs):
        if kwargs.get('reasoning') is False:
            return 'SEARCH: chlorophyll'
        assert 'Photosynthesis converts' in prompt and 'PRIVATE_HIGHLIGHT' not in prompt
        return 'Grounded answer'

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', complete)
    result = workflow.client.post('/api/chat', json={'text': 'Explain photosynthesis', 'document_ids': [chosen]})
    assert result.status_code == 200 and 'Grounded answer' in result.text


def test_specific_question_preserves_format_and_answer(workflow, monkeypatch):
    selected = upload_text(workflow.client)
    question = 'What does photosynthesis convert sunlight into? Two words only.'

    async def answer(model, prompt, **kwargs):
        if kwargs.get('reasoning') is False:
            assert question in prompt
            return 'SEARCH: photosynthesis sunlight'
        assert prompt.endswith(question)
        assert "Follow their instructions" in prompt
        assert 'Photosynthesis converts sunlight into chemical energy' in prompt
        return 'Chemical energy'

    monkeypatch.setattr(rag_module, 'generate_openrouter_answer', answer)
    result = workflow.client.post('/api/chat', json={'text': question, 'document_ids': [selected]})
    assert result.json()['blocks'][0]['value'] == 'Chemical energy'


@pytest.mark.skipif(os.getenv("ACADIRA_LIVE_OPENROUTER") != "1", reason="Opt-in live provider check")
@pytest.mark.parametrize("model", OPENROUTER_MODELS)
def test_live_openrouter_exact_answer(workflow, monkeypatch, model):
    # The workflow fixture always replaces OPENROUTER_API_KEY with a synthetic key.
    key = os.getenv("ACADIRA_LIVE_KEY", "").strip()
    if not key:
        pytest.fail("Set ACADIRA_LIVE_KEY for this opt-in check")
    monkeypatch.setenv("OPENROUTER_API_KEY", key)
    monkeypatch.setattr(rag_module, "generate_openrouter_answer", real_completion)
    chosen = upload_text(workflow.client, "inventory.txt", b"The Oriole shelf has 17 blue books and 9 red books.")
    upload_text(workflow.client, "other.txt", b"The Oriole shelf has 42 blue books.")
    for question, expected in [
        ("How many blue books are on the Oriole shelf? Reply with digits only.", "17"),
        ("How many more blue books than red books are on the Oriole shelf? Reply with digits only.", "8"),
    ]:
        response = workflow.client.post("/api/chat", json={
            "model": model, "text": question, "document_ids": [chosen],
        })
        assert response.status_code == 200, response.text
        assert response.json()["blocks"][0]["value"].strip() == expected
        assert {source["document_id"] for source in response.json()["sources"]} == {chosen}


@pytest.mark.parametrize("decision", ["FOCUSED", "WHOLE plus more text", "invalid", "SEARCH:   ",
                                      "SEARCH: biology\nWHOLE", "SEARCH: " + "x" * 301])
def test_planner_cannot_select_sources_or_author_answers(workflow, monkeypatch, decision):
    chosen = upload_text(workflow.client)
    calls = []

    async def complete(model, prompt, **kwargs):
        calls.append(prompt)
        return decision

    monkeypatch.setattr(rag_module, "generate_openrouter_answer", complete)
    response = workflow.client.post("/api/chat", json={
        "text": "Find the quasar evidence in these notes.", "document_ids": [chosen],
    })
    if decision == "FOCUSED":
        assert response.status_code == 200
        assert response.json()["sources"] == []
        assert response.json()["status"] == "insufficient_evidence"
    else:
        assert response.status_code == 502
        assert response.json()["detail"]["error"] == "provider_error"
    [plan] = calls
    assert "Photosynthesis" not in plan
    assert decision not in response.text
