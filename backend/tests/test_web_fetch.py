import io
import socket
import ssl
from unittest.mock import MagicMock

import pytest

from app.services.web_fetch import fetch_page, validate_url


URL = "https://docs.python.org/"
LIMIT = 1024 * 1024


@pytest.mark.parametrize("url", [
    "http://docs.python.org", "https://user:secret@docs.python.org",
    "https://docs.python.org:444", "https://docs.python.org:",
    "https://127.0.0.1", "https://[::1]", "https://127.1", "https://0x7f.0x01",
    "https://localhost", "https://a.localhost", "https://metadata.google.internal",
    "https://printer.local", "https://a.home.arpa", "https://a.test", "https://a.onion",
    "https://bad..org", "https://-bad.org", "https://bad.org.", "https://é.org",
    "https://docs.python.org\\@evil.org", "\t" + URL, URL + "a" * (2049 - len(URL)),
    *[URL + path for path in ("?", "#", "?token=secret", "#a", "//evil.org", "a b",
                              "\n", "\x7f", "\\", "%", "%ffg%z", "%0D", "%5c", "%7F")],
])
def test_rejects_invalid_url(url):
    with pytest.raises(ValueError, match="^Use a public HTTPS URL"):
        validate_url(url)


def test_canonical_url():
    assert validate_url("HTTPS://Docs.Python.Org:443") == URL
    longest = URL + "a" * (2048 - len(URL))
    assert validate_url(longest) == longest


def answer(ip):
    family = socket.AF_INET6 if ":" in ip else socket.AF_INET
    return family, socket.SOCK_STREAM, 6, "", (ip, 443)


@pytest.fixture
def network(monkeypatch):
    net = MagicMock()
    net.resolve.return_value = [answer("1.1.1.1")]
    net.socket.return_value.__enter__.return_value = net.raw
    net.context.wrap_socket.return_value.__enter__.return_value = net.tls
    monkeypatch.setattr(socket, "getaddrinfo", net.resolve)
    monkeypatch.setattr(socket, "socket", net.socket)
    monkeypatch.setattr(ssl, "create_default_context", lambda: net.context)
    return net


@pytest.mark.parametrize("ip", [
    "0.0.0.0", "127.0.0.1", "10.0.0.1", "100.64.0.1", "169.254.169.254",
    "168.63.129.16", "192.0.0.9", "192.88.99.1", "224.0.0.1", "240.0.0.1",
    "::1", "fe80::1", "fc00::1", "ff02::1", "::ffff:1.1.1.1", "64:ff9b::101:101",
    "64:ff9b:1::1", "2001::1", "2001:db8::1", "2002:7f00:1::", "3fff::1",
    "2606:4700::5efe:7f00:1", "2606:4700::200:5efe:101:101",
])
def test_rejects_entire_mixed_answer_before_connect(network, ip):
    network.resolve.return_value.append(answer(ip))
    with pytest.raises(ValueError, match="^Could not fetch"):
        fetch_page(URL)
    network.socket.assert_not_called()


def respond(net, headers, body=b"ok", status="200 OK"):
    wire = f"HTTP/1.1 {status}\r\n{headers}\r\n\r\n".encode() + body
    net.tls.makefile.return_value = io.BytesIO(wire)


@pytest.mark.parametrize("ip", ["1.1.1.1", "2606:4700:4700::1111"])
def test_pins_single_resolution_and_keeps_hostname(network, ip):
    network.resolve.side_effect = [[answer(ip)], [answer("127.0.0.1")]]
    respond(network, 'Content-Type: Text/HTML; charset="UTF-8"', b"caf\xc3\xa9")
    assert fetch_page(URL + "My%20Page") == ("text/html", b"caf\xc3\xa9")
    assert network.resolve.call_count == 1
    assert network.resolve.call_args.args[:2] == ("docs.python.org.", 443)
    network.raw.connect.assert_called_once_with((ip, 443))
    assert 0 < network.raw.settimeout.call_args.args[0] <= 5
    network.context.wrap_socket.assert_called_once_with(network.raw, server_hostname="docs.python.org")
    network.tls.sendall.assert_called_once_with(
        b"GET /My%20Page HTTP/1.0\r\nHost: docs.python.org\r\n"
        b"Accept-Encoding: identity\r\nConnection: close\r\n\r\n"
    )


def test_maximum_body(network):
    body = b"a" * LIMIT
    respond(network, f"Content-Type: text/plain; charset=us-ascii\r\nContent-Length: {LIMIT}", body)
    assert fetch_page(URL) == ("text/plain", body)


@pytest.mark.parametrize("headers,body", [
    ("Server: foo", b""), ("Content-Type: application/json", b"{}"),
    ("Content-Type: text/html; charset=latin1", b"a"),
    ("Content-Type: text/plain; charset=ascii", b"\xc3\xa9"),
    ("Content-Type: text/plain", b"\xff"),
    ("Content-Type: text/plain", b"a" * (LIMIT + 1)),
    *[("Content-Type: text/html\r\n" + extra, b"ok") for extra in (
        "Content-Type: text/plain", "Content-Encoding: gzip", "Transfer-Encoding: gzip",
        "Content-Length: -1", "Content-Length: 3", "Content-Length: 1048577",
        "Content-Length: 2\r\nContent-Length: 2", "Content-Length: 2\r\nTransfer-Encoding: chunked",
        "Content-Length : 2", "Content-Range: bytes 0-1/9",
    )],
], ids=lambda value: str(len(value)) if isinstance(value, bytes) else None)
def test_rejects_unsafe_response(network, headers, body):
    respond(network, headers, body)
    with pytest.raises(ValueError, match="^Could not fetch"):
        fetch_page(URL)


@pytest.mark.parametrize("status", ["301 Moved", "206 Partial", "404 Missing"])
def test_requires_success_without_redirect(network, status):
    respond(network, "Content-Type: text/html\r\nLocation: https://other.org", status=status)
    with pytest.raises(ValueError, match="^Could not fetch"):
        fetch_page(URL)
    assert network.resolve.call_count == network.tls.sendall.call_count == 1


@pytest.mark.parametrize("stage", ["dns", "connect", "tls", "read"])
def test_errors_do_not_disclose_details(network, stage):
    network.tls.makefile.return_value = io.BytesIO(b"secret\r\n")
    if stage == "dns":
        network.resolve.side_effect = socket.gaierror("secret")
    elif stage == "connect":
        network.raw.connect.side_effect = TimeoutError("secret")
    elif stage == "tls":
        network.context.wrap_socket.side_effect = ssl.SSLCertVerificationError("secret")
    with pytest.raises(ValueError, match="^Could not fetch") as error:
        fetch_page(URL)
    assert "secret" not in str(error.value)
