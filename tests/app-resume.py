"""Regression: backgrounding an installed weather app must preserve its radar.

Run: python3 tests/app-resume.py
"""
import asyncio
import os
from playwright.async_api import async_playwright, expect


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(
            viewport={"width": 402, "height": 591}, is_mobile=True, has_touch=True
        )
        await context.add_init_script("""
            Object.defineProperty(navigator, 'standalone', {get: () => true});
        """)
        page = await context.new_page()
        await page.goto(os.environ.get("APP_TEST_URL", "http://localhost:8080") + "/karten/radar")
        await expect(page.locator(".leaflet-container")).to_be_visible(timeout=60000)
        await page.wait_for_timeout(1500)
        before = page.url
        await page.evaluate("""() => {
            Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => 'hidden'});
            document.dispatchEvent(new Event('visibilitychange'));
        }""")
        await page.wait_for_timeout(300)
        await page.evaluate("""() => {
            Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => 'visible'});
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new Event('pageshow'));
        }""")
        await page.wait_for_timeout(1500)
        assert page.url == before, "Radar must remain open after screen lock/app switch"
        await expect(page.locator(".leaflet-container")).to_be_visible()
        await page.get_by_role("link", name="Schliessen und zur Wetterübersicht").click()
        await expect(page).to_have_url("http://localhost:8080/" if not os.environ.get("APP_TEST_URL") else os.environ["APP_TEST_URL"].rstrip("/") + "/", timeout=60000)
        print("PASS: installed-app radar survives resume; X still returns home")
        await browser.close()


asyncio.run(main())