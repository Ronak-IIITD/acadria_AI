"""No services or credentials required for Toolbox launcher safety tests."""

import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).resolve().parents[2] / ".toolbox" / "manage.py"


def load_toolbox():
    spec = importlib.util.spec_from_file_location("acadira_toolbox", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def private_env(tmp_path, **overrides):
    values = {
        "ACADIRA_TOOLBOX_ENVIRONMENT": "development",
        "ACADIRA_TOOLBOX_HOST": "127.0.0.1",
        "ACADIRA_TOOLBOX_PORT": "55439",
        "ACADIRA_TOOLBOX_DATABASE": "acadira_dev",
        "ACADIRA_TOOLBOX_USER": "acadira_inspector",
        "ACADIRA_TOOLBOX_PASSWORD": "synthetic-test-only",
    }
    values.update(overrides)
    path = tmp_path / ".env"
    path.write_text("\n".join(f"{key}={value}" for key, value in values.items()))
    path.chmod(0o600)
    return path


def test_loads_literal_private_development_configuration(tmp_path):
    module = load_toolbox()
    path = private_env(tmp_path, ACADIRA_TOOLBOX_PASSWORD="$(do-not-execute)")
    assert module.read_env(path)["ACADIRA_TOOLBOX_PASSWORD"] == "$(do-not-execute)"


@pytest.mark.parametrize("changes", [
    {"ACADIRA_TOOLBOX_ENVIRONMENT": "production"},
    {"ACADIRA_TOOLBOX_HOST": "db.example.com"},
    {"ACADIRA_TOOLBOX_PORT": "not-a-port"},
    {"ACADIRA_TOOLBOX_PASSWORD": ""},
    {"ACADIRA_TOOLBOX_DATABASE": "postgres"},
])
def test_refuses_unsafe_or_incomplete_connections(tmp_path, changes):
    with pytest.raises(ValueError):
        load_toolbox().read_env(private_env(tmp_path, **changes))


def test_refuses_group_readable_secret_file(tmp_path):
    path = private_env(tmp_path)
    path.chmod(0o640)
    with pytest.raises(ValueError):
        load_toolbox().read_env(path)


def test_refuses_symlinked_secret_file(tmp_path):
    path = private_env(tmp_path)
    link = tmp_path / "link"
    link.symlink_to(path)
    with pytest.raises(ValueError):
        load_toolbox().read_env(link)


def test_binary_digest_rejects_modified_binary(tmp_path):
    binary = tmp_path / "toolbox"
    binary.write_bytes(b"not-the-official-binary")
    assert not load_toolbox().verified_binary(binary)


def test_preflight_refuses_privileged_database_account(tmp_path, monkeypatch):
    module = load_toolbox()
    monkeypatch.setattr(module, "run", lambda *args, **kwargs: "f\n")
    with pytest.raises(ValueError):
        module.check_access(module.read_env(private_env(tmp_path)))


def test_preflight_accepts_database_enforced_readonly_account(tmp_path, monkeypatch):
    module = load_toolbox()
    monkeypatch.setattr(module, "run", lambda *args, **kwargs: "t\n")
    module.check_access(module.read_env(private_env(tmp_path)))
