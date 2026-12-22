"""Convert a public page to inert text in a short-lived, resource-limited process."""
import asyncio
from html.parser import HTMLParser
from pathlib import Path
import sys

DEADLINE = 12
MAX_TEXT = 100_000


class _PageText(HTMLParser):
    skip = {"head", "title", "script", "style", "template", "iframe", "object", "svg", "canvas", "form",
            "textarea", "select", "button", "video", "audio", "noscript"}
    blocks = {"article", "aside", "br", "div", "footer", "header", "hr", "li", "main", "nav", "p", "pre",
              "section", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "dd", "dt"}
    void = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
            "track", "wbr"}

    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = []

    def handle_starttag(self, tag, attrs):
        hidden = tag in self.skip or any(k == "hidden" or (k == "aria-hidden" and (v or "").lower() == "true")
                                         for k, v in attrs)
        if self.hidden or hidden:
            if tag not in self.void:
                self.hidden.append(tag)
        elif tag in self.blocks:
            self.parts.append("\n")
        elif tag in ("td", "th"):
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if self.hidden:
            if tag == self.hidden[-1]:
                self.hidden.pop()
        elif tag in self.blocks:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def extract_text(mime: str, body: bytes) -> str:
    try:
        text = body.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ValueError("Choose a UTF-8 page.") from None
    if mime == "text/html":
        parser = _PageText()
        parser.feed(text)
        parser.close()
        lines = (" ".join(line.split()) for line in "".join(parser.parts).splitlines())
        text = "\n".join(line for line in lines if line)
    elif mime != "text/plain":
        raise ValueError("Choose an HTML or plain text page.")
    text = text.strip()
    if not text or "\x00" in text:
        raise ValueError("No readable page text. Try pasting the text instead.")
    if len(text) > MAX_TEXT:
        raise ValueError("Page exceeds 100,000 characters. Paste a shorter excerpt.")
    return text


async def download_text(url: str) -> str:
    # DNS resolution and slow streams must share a wall deadline with HTML parsing.
    child = await asyncio.create_subprocess_exec(
        sys.executable, "-I", "-S", str(Path(__file__).resolve()), env={},
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        output, _ = await asyncio.wait_for(child.communicate(url.encode("ascii")), DEADLINE)
    finally:
        if child.returncode is None:
            try:
                child.kill()
            except ProcessLookupError:
                pass
            await child.communicate()
    if child.returncode == 2:
        raise ValueError(output.decode("utf-8"))
    if child.returncode or not output or len(output) > MAX_TEXT * 4:
        raise OSError("Web import unavailable")
    return output.decode("utf-8")


if __name__ == "__main__":
    if sys.platform.startswith("linux"):
        import resource
        resource.setrlimit(resource.RLIMIT_CPU, (4, 4))
        resource.setrlimit(resource.RLIMIT_AS, (192 << 20, 192 << 20))
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from web_fetch import fetch_page

    try:
        page = fetch_page(sys.stdin.buffer.read(2049).decode("ascii"))
        result = extract_text(*page)
    except ValueError as error:
        sys.stdout.buffer.write(str(error).encode("utf-8")[:512])
        sys.exit(2)
    sys.stdout.buffer.write(result.encode("utf-8"))
