"""Run after a full npm run build, using a temporary loopback server."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright
from check_published import check as check_links


def check() -> None:
    handler = partial(SimpleHTTPRequestHandler, directory="_site")
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch()
        page = browser.new_page()
        base = f"http://127.0.0.1:{server.server_port}"
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(error.name))
        page.on("response", lambda response: errors.append(str(response.status)) if response.status >= 400 else None)
        try:
            check_links(base)
            page.goto(base + "/team/")
            for width in (320, 390, 768, 1366):
                page.set_viewport_size({"width": width, "height": 844})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.set_viewport_size({"width": 390, "height": 844})
            page.locator(".menu-toggle").click()
            assert page.locator("#site-nav").is_visible()
            page.keyboard.press("Escape")
            assert not page.locator("#site-nav").is_visible()
            page.locator(".about-link").click()
            assert page.locator("main h1").inner_text() == "中山大学定向队"
            page.locator('.team-footer a[href$="resources.html"]').click()
            assert page.locator("main [download]").count()
            page.locator(".brand").click()
            page.locator("[data-filter=guide]").click()
            field = page.locator("#article-search")
            field.fill("无此文章__qa_628416")
            assert page.locator("#search-empty").is_visible()
            field.fill("")
            if page.locator(".card:visible").count():
                page.locator(".card:visible a").first.click()
                page.go_back()
            page.reload()
            assert page.locator("[data-filter=guide]").get_attribute("aria-pressed") == "true"
            page.goto(base + "/admin/")
            page.get_by_role("button", name="使用 GitHub 登录").wait_for(timeout=10000)
            assert not errors, errors
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    check()
