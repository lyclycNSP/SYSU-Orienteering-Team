"""Read-only checks against the deployed project subpath or a local Pages build."""
import os
from html.parser import HTMLParser
from time import sleep
from urllib.parse import urljoin
from urllib.request import HTTPRedirectHandler, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.articles: list[str] = []
        self.attachments: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag != "a":
            return
        values = dict(attrs)
        href = values.get("href") or ""
        if "download" in values:
            self.attachments.append(href)
        if href.startswith(("../team/posts/", "../team/tutorials/", "../team/rules/", "../team/notices/")) and href.endswith(".html") and not href.endswith("/index.html"):
            self.articles.append(href)


def check(site: str) -> None:
    base = site.rstrip("/") + "/"
    opener = build_opener(NoRedirect)

    def read(url: str, limit: int = 8_000_000) -> bytes:
        if not url.startswith(base):
            raise ValueError("Unexpected external target")
        with opener.open(url, timeout=15) as response:
            data = response.read(limit)
            if response.status != 200 or not data:
                raise ValueError("Empty or invalid response")
            return data

    home = base + "team/"
    links = Links()
    links.feed(read(home).decode())
    if links.articles:
        read(urljoin(home, links.articles[0]))
    read(home + "about/")
    resources = home + "resources.html"
    links.feed(read(resources).decode())
    for href in links.attachments:
        target = urljoin(resources, href)
        if target.startswith(base):
            read(target, 64)
            break
    if b"sysu-orienteering-team.netlify.app/admin/" not in read(base + "admin/"):
        raise ValueError("Missing CMS redirect")


if __name__ == "__main__":
    for attempt in range(3):
        try:
            check(os.environ["SITE_URL"])
            print("Pages checks passed")
            break
        except (OSError, ValueError):
            if attempt == 2:
                raise
            sleep(12)
