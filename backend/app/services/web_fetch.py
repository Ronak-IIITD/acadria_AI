"""Single-use HTTPS fetch for the ingestion worker, which enforces the wall deadline."""

import ipaddress
import re
import socket
import ssl
from http.client import HTTPException, HTTPResponse


_INVALID = "Use a public HTTPS URL without credentials, query strings or fragments."
_FAILED = "Could not fetch this page. Use a direct link to UTF-8 HTML or plain text up to 1 MiB."
_LIMIT = 1024 * 1024
_LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
_URL = re.compile(
    rf"https://((?:{_LABEL}\.)+[a-z]{{2,63}})(?::443)?"
    r"(/(?!/)(?:[a-z0-9._~!$&'()*+,;=:@/-]|%(?![01][0-9a-f]|7f|5c)[0-9a-f]{2})*)?",
    re.ASCII | re.IGNORECASE,
)
_SPECIAL = (
    ".localhost", ".local", ".internal", ".intranet", ".home", ".lan", ".corp",
    ".test", ".invalid", ".example", ".onion", ".arpa", ".alt", ".localdomain",
)
_TYPE = re.compile(
    r'(text/html|text/plain)(?:[ \t]*;[ \t]*charset[ \t]*=[ \t]*("?)'
    r'(utf-8|us-ascii|ascii)\2)?[ \t]*', re.ASCII | re.IGNORECASE,
)


def validate_url(url: str) -> str:
    """Validate syntax without DNS. Preserve the path exactly as sent."""
    if not isinstance(url, str) or len(url) > 2048 or not (match := _URL.fullmatch(url)):
        raise ValueError(_INVALID)
    host = match[1].lower()
    if len(host) > 253 or host.endswith(_SPECIAL):
        raise ValueError(_INVALID)
    return f"https://{host}{match[2] or '/'}"


# Cover special assignments that vary across Python versions, including Azure's
# platform address, deprecated relays, protocol assignments and documentation.
_BLOCKED = tuple(map(ipaddress.ip_network, (
    "168.63.129.16/32", "192.0.0.0/24", "192.31.196.0/24", "192.52.193.0/24",
    "192.88.99.0/24", "192.175.48.0/24", "2001::/23", "2002::/16",
    "2620:4f:8000::/48", "3fff::/20",
)))
_UNICAST = ipaddress.ip_network("2000::/3")


def _resolve(host):
    answers = socket.getaddrinfo(host + ".", 443, type=socket.SOCK_STREAM)
    if not answers:
        raise ValueError
    for family, _, _, _, address in answers:
        ip = ipaddress.ip_address(address[0])
        # ISATAP interface identifiers can occur under any IPv6 prefix.
        isatap = ip.version == 6 and ip.packed[8:12] in (b"\x00\x00\x5e\xfe", b"\x02\x00\x5e\xfe")
        if (
            not ip.is_global or ip.is_multicast or ip.is_reserved
            or (ip.version == 6 and (ip not in _UNICAST or ip.scope_id or isatap))
            or any(ip in network for network in _BLOCKED)
            or family != (socket.AF_INET if ip.version == 4 else socket.AF_INET6)
        ):
            raise ValueError
    return answers[0][0], answers[0][4][0]


def _read(response: HTTPResponse) -> tuple[str, bytes]:
    response.begin()
    headers = response.headers
    types = headers.get_all("Content-Type", [])
    lengths = headers.get_all("Content-Length", [])
    if (
        response.status != 200 or headers.defects
        or any(name in headers for name in ("Transfer-Encoding", "Content-Encoding", "Content-Range"))
        or len(types) != 1 or not (mime := _TYPE.fullmatch(types[0]))
        or len(lengths) > 1
    ):
        raise ValueError
    if lengths and (not re.fullmatch(r"[0-9]{1,7}", lengths[0]) or int(lengths[0]) > _LIMIT):
        raise ValueError

    body = response.read(_LIMIT + 1)
    if len(body) > _LIMIT or (lengths and len(body) != int(lengths[0])):
        raise ValueError
    body.decode(mime[3] or "utf-8")
    return mime[1].lower(), body


def fetch_page(url: str) -> tuple[str, bytes]:
    host, path = validate_url(url).removeprefix("https://").split("/", 1)
    try:
        family, ip = _resolve(host)
        # A numeric socket destination prevents a second lookup; TLS uses the DNS name.
        with socket.socket(family, socket.SOCK_STREAM) as raw:
            raw.settimeout(5)
            raw.connect((ip, 443))
            with ssl.create_default_context().wrap_socket(raw, server_hostname=host) as tls:
                tls.sendall((
                    f"GET /{path} HTTP/1.0\r\nHost: {host}\r\n"
                    "Accept-Encoding: identity\r\nConnection: close\r\n\r\n"
                ).encode("ascii"))
                with HTTPResponse(tls) as response:
                    return _read(response)
    except (OSError, HTTPException, ValueError, OverflowError):
        raise ValueError(_FAILED) from None
