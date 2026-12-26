import asyncio
import base64
import json
import time
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.testclient import TestClient

from app.middleware import auth as auth_middleware


def _credentials(token: str) -> HTTPAuthorizationCredentials:
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)


def _build_jwt_like_token(header: dict, payload: dict | None = None) -> str:
    """Build a syntactically valid JWT string without signing."""
    payload = payload or {}

    def _b64(data: dict) -> str:
        raw = json.dumps(data, separators=(",", ":")).encode("utf-8")
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("utf-8")

    signature = base64.urlsafe_b64encode(b"sig").rstrip(b"=").decode("utf-8")
    return f"{_b64(header)}.{_b64(payload)}.{signature}"


def test_verify_clerk_token_accepts_hs256_token(monkeypatch):
    monkeypatch.setattr(
        auth_middleware,
        "CLERK_JWT_SECRET",
        "test-secret-with-sufficient-length-32+",
    )
    monkeypatch.setattr(auth_middleware, "CLERK_JWT_AUDIENCE", "")
    monkeypatch.setattr(auth_middleware, "CLERK_JWT_ISSUER", "")

    token = jwt.encode(
        {
            "sub": "user_hs256",
            "email": "hs256@example.com",
            "exp": int(time.time()) + 3600,
        },
        "test-secret-with-sufficient-length-32+",
        algorithm="HS256",
    )

    decoded = asyncio.run(auth_middleware.verify_clerk_token(_credentials(token)))

    assert decoded["sub"] == "user_hs256"
    assert decoded["email"] == "hs256@example.com"


def test_verify_clerk_token_accepts_rs256_token_via_jwks(monkeypatch):
    class _SigningKey:
        def __init__(self, key: str):
            self.key = key

    class _FakeJWKSClient:
        def __init__(self):
            self.last_token = None

        def get_signing_key_from_jwt(self, token: str):
            self.last_token = token
            return _SigningKey("fake-rs256-public-key")

    fake_jwks = _FakeJWKSClient()
    token = _build_jwt_like_token({"alg": "RS256", "typ": "JWT"}, {"sub": "user_rs256"})

    def fake_decode(
        token_value, key, algorithms, audience=None, issuer=None, options=None
    ):
        if algorithms == ["RS256"]:
            return {"sub": "user_rs256", "email": "rs256@example.com"}
        raise jwt.InvalidTokenError("Unexpected algorithm")

    monkeypatch.setattr(auth_middleware, "CLERK_JWT_AUDIENCE", "")
    monkeypatch.setattr(auth_middleware, "CLERK_JWT_ISSUER", "")
    monkeypatch.setattr(auth_middleware, "_get_jwks_client", lambda: fake_jwks)
    monkeypatch.setattr(auth_middleware.jwt, "decode", fake_decode)

    decoded = asyncio.run(auth_middleware.verify_clerk_token(_credentials(token)))

    assert decoded["sub"] == "user_rs256"
    assert fake_jwks.last_token == token


def test_verify_clerk_token_rejects_invalid_token():
    with pytest.raises(HTTPException) as exc:
        asyncio.run(auth_middleware.verify_clerk_token(_credentials("not-a-jwt")))

    assert exc.value.status_code == 401


@pytest.fixture(scope="module")
def rsa_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def clerk_session(monkeypatch, rsa_key):
    issuer = "https://clerk.example.invalid"
    origin = "http://localhost:3174"
    public_jwk = jwt.algorithms.RSAAlgorithm.to_jwk(rsa_key.public_key(), as_dict=True)
    public_jwk.update(kid="local-test", alg="RS256", use="sig")
    jwks = jwt.PyJWKClient(f"{issuer}/.well-known/jwks.json")
    monkeypatch.setattr(jwks, "fetch_data", lambda: {"keys": [public_jwk]})
    monkeypatch.setattr(auth_middleware, "_jwks_client", jwks)
    monkeypatch.setattr(auth_middleware, "CLERK_JWT_ISSUER", issuer)
    monkeypatch.setattr(auth_middleware, "CLERK_JWT_AUDIENCE", "convex")
    # Use configured frontend origins, not a request Origin header.
    monkeypatch.setattr(auth_middleware, "ALLOWED_ORIGINS", [origin], raising=False)
    now = int(time.time())
    claims = {
        "iss": issuer,
        "sub": "user_session",
        "sid": "sess_local",
        "azp": origin,
        "iat": now - 10,
        "nbf": now - 10,
        "exp": now + 300,
    }

    def encode(payload=None, key=None):
        # Sign raw JSON so malformed claims reach the verifier even on newer PyJWT.
        return jwt.api_jws.encode(
            json.dumps(claims if payload is None else payload).encode(),
            rsa_key if key is None else key,
            algorithm="RS256",
            headers={"kid": "local-test"},
        )

    return SimpleNamespace(claims=claims, encode=encode)


def test_accepts_signed_clerk_session_without_audience(clerk_session):
    decoded = asyncio.run(
        auth_middleware.verify_clerk_token(_credentials(clerk_session.encode()))
    )
    assert decoded == clerk_session.claims


@pytest.mark.parametrize(
    ("claim", "value"),
    [
        ("aud", "other-api"),
        ("aud", ""),
        ("aud", None),
        ("aud", []),
        ("aud", [""]),
        ("iss", "https://other.example.invalid"),
        ("iss", None),
        ("sub", None),
        ("sub", ""),
        ("sub", " "),
        ("sid", None),
        ("sid", ""),
        ("sid", " "),
        ("sid", 123),
        ("azp", None),
        ("azp", ""),
        ("azp", "https://other.example.invalid"),
        ("azp", "http://localhost:3174/"),
        ("azp", ["http://localhost:3174"]),
        ("exp", 1),
        ("nbf", int(time.time()) + 3600),
        ("iat", int(time.time()) + 3600),
    ],
)
def test_rejects_invalid_signed_session_claims(clerk_session, claim, value):
    claims = {**clerk_session.claims, claim: value}
    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            auth_middleware.verify_clerk_token(_credentials(clerk_session.encode(claims)))
        )
    assert exc.value.status_code == 401


@pytest.mark.parametrize("claim", ["iss", "sub", "sid", "azp", "exp", "nbf"])
def test_rejects_signed_session_missing_required_claim(clerk_session, claim):
    claims = clerk_session.claims.copy()
    del claims[claim]
    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            auth_middleware.verify_clerk_token(_credentials(clerk_session.encode(claims)))
        )
    assert exc.value.status_code == 401


def test_rejects_session_signed_by_another_key(clerk_session):
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            auth_middleware.verify_clerk_token(
                _credentials(clerk_session.encode(key=other_key))
            )
        )
    assert exc.value.status_code == 401


def test_session_fallback_requires_pinned_issuer(clerk_session, monkeypatch):
    monkeypatch.setattr(auth_middleware, "CLERK_JWT_ISSUER", "")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            auth_middleware.verify_clerk_token(_credentials(clerk_session.encode()))
        )
    assert exc.value.status_code == 401


@pytest.mark.parametrize("audience", ["convex", ["convex", "other-api"]])
def test_explicit_audience_keeps_existing_contract(clerk_session, audience):
    claims = clerk_session.claims.copy()
    del claims["sid"]
    del claims["azp"]
    claims["aud"] = audience
    decoded = asyncio.run(
        auth_middleware.verify_clerk_token(_credentials(clerk_session.encode(claims)))
    )
    assert decoded == claims


def test_no_audience_configuration_keeps_existing_contract(clerk_session, monkeypatch):
    monkeypatch.setattr(auth_middleware, "CLERK_JWT_AUDIENCE", "")
    claims = clerk_session.claims.copy()
    del claims["sid"]
    del claims["azp"]
    decoded = asyncio.run(
        auth_middleware.verify_clerk_token(_credentials(clerk_session.encode(claims)))
    )
    assert decoded == claims


def test_hs256_does_not_use_session_fallback(clerk_session, monkeypatch):
    secret = "test-secret-with-sufficient-length-32+"
    monkeypatch.setattr(auth_middleware, "CLERK_JWT_SECRET", secret)
    token = jwt.encode(clerk_session.claims, secret, algorithm="HS256")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(auth_middleware.verify_clerk_token(_credentials(token)))
    assert exc.value.status_code == 401


def test_mounted_documents_route_verifies_real_session(clerk_session, monkeypatch):
    from app.routes import upload

    users = []

    async def list_documents(user_id):
        users.append(user_id)
        return []

    monkeypatch.setattr(
        upload, "document_service", SimpleNamespace(list_documents=list_documents)
    )
    app = FastAPI()
    app.include_router(upload.router, prefix="/api")
    with TestClient(app) as client:
        anonymous = client.get("/api/documents")
        assert anonymous.status_code == 401
        assert anonymous.headers["www-authenticate"] == "Bearer"
        response = client.get(
            "/api/documents",
            headers={"Authorization": f"Bearer {clerk_session.encode()}"},
        )
        assert response.status_code == 200, response.text
        assert response.json() == {"documents": [], "total": 0}
        claims = {**clerk_session.claims, "azp": "https://other.example.invalid"}
        rejected = client.get(
            "/api/documents",
            headers={
                "Authorization": f"Bearer {clerk_session.encode(claims)}",
                "Origin": "http://localhost:3174",
            },
        )
        assert rejected.status_code == 401
    assert users == ["user_session"]
