"""capture_res.py root out start end [probe] — nimmt die echte Kartenansicht auf (PORT=0..2 wählt Testvorschau 809x / Bildserver 910x, ZOOM_IN=n vergrössert n Stufen)."""
import asyncio, sys, os, re, json, urllib.request, datetime
from playwright.async_api import async_playwright, expect
# root mode speed seq hybridQ out start end [probe]   start/end: "Do 17:00"
root, out, start_k, end_k = sys.argv[1:5]
probe = len(sys.argv) > 5; mode = "hybrid"; PORT = os.environ.get("PORT", "0"); ZOOM_IN = int(os.environ.get("ZOOM_IN", "0"))
os.makedirs(out, exist_ok=True)
VT = """(() => { let now = 1000; const cbs = new Map(); let id = 0;
 window.__vt = { step(ms){ now += ms; const run=[...cbs.values()]; cbs.clear(); for (const cb of run) { try{cb(now)}catch(e){console.error(e)} } } };
 window.requestAnimationFrame = cb => { cbs.set(++id, cb); return id; };
 window.cancelAnimationFrame = i => { cbs.delete(i); };
 performance.now = () => now; })();"""
LABEL = """() => { const all = [...document.querySelectorAll('main *')].filter(e => e.children.length === 0 && /\\d\\d:\\d\\d$/.test(e.textContent.trim()) && /[A-Za-z]{2}, /.test(e.textContent));
  return all.length ? all[0].textContent.trim() : ''; }"""
WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
TODAY = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1))).weekday()
def tmin(wd, hm):
    return (((WD.index(wd) - TODAY) + 3) % 7 - 3) * 1440 + int(hm[:2]) * 60 + int(hm[3:])
def ltime(l):
    m = re.search(r"([A-Z][a-z]), (\d\d:\d\d)$", l)
    return tmin(m.group(1), m.group(2)) if m else None
START, END = tmin(*start_k.split(" ")), tmin(*end_k.split(" "))
STEP = 1000 / 30
async def main():
    urllib.request.urlopen(f"http://127.0.0.1:910{PORT}/__set?root={root}").read()
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        ctx = await b.new_context(viewport={"width": 402, "height": 874}, device_scale_factor=1.5, timezone_id="Europe/Zurich")
        await ctx.add_init_script(f"try{{localStorage.setItem('radar.forecastAnimation','{mode}');}}catch(e){{}}")
        await ctx.add_init_script(VT)
        page = await ctx.new_page()
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(f"http://localhost:809{PORT}/karten/radar")
        async def pump(n, wait=15):
            for _ in range(n):
                await page.evaluate(f"window.__vt.step({STEP})"); await page.wait_for_timeout(wait)
        for _ in range(40):
            await pump(10, 30)
            if await page.locator("canvas.radar-canvas").count() and await page.get_by_role("button", name="Play").count(): break
        await expect(page.get_by_role("button", name="Play")).to_be_visible()
        for _ in range(ZOOM_IN):
            await page.get_by_role("button", name="Hineinzoomen").click(); await pump(40, 30)
        await page.get_by_role("button", name="Wiedergabe-Einstellungen").click(); await pump(6, 30)
        if probe: await page.screenshot(path=f"{out}/menu.png")
        print("STATUS", await page.get_by_test_id("forecast-animation-status").inner_text())
        await page.get_by_role("button", name="Wiedergabe-Einstellungen").click(); await pump(6, 30)
        await pump(200, 40)
        await page.get_by_role("button", name="Play").click()
        seen = False; labels = []; first = None
        for i in range(9000):
            await page.evaluate(f"window.__vt.step({STEP})"); await page.wait_for_timeout(10)
            l = await page.evaluate(LABEL); t = ltime(l)
            if t is None: continue
            if first is None: first = t
            if probe and (not labels or labels[-1] != l): labels.append(l)
            if t >= END: seen = True
            if seen and t < START - 30: break
        if probe:
            print(len(labels), labels[:6], "...", [l for l in labels if not l.startswith("Messung")][:60]); await page.screenshot(path=f"{out}/probe.png"); print("errors", errs[:3]); await b.close(); return
        box = await page.locator(".leaflet-container").first.bounding_box()
        clip = {"x": 0, "y": box["y"] - 4, "width": 402, "height": 874 - (box["y"] - 4) - 66}
        n = 0; rec = False; log = []
        for i in range(12000):
            await page.evaluate(f"window.__vt.step({STEP})")
            l = await page.evaluate(LABEL); t = ltime(l)
            if t is None: continue
            if not rec and START <= t < END: rec = True
            if rec and (t > END or t < START): break
            if rec:
                await page.screenshot(path=f"{out}/{n:05d}.png", clip=clip); log.append(l); n += 1
            else: await page.wait_for_timeout(6)
        json.dump(log, open(f"{out}/labels.json", "w"))
        print(root, mode, "frames", n, "errors", errs[:2])
        await b.close()
asyncio.run(main())
