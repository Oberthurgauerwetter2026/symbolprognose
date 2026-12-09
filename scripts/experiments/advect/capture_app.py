import asyncio, sys, os, re, json, urllib.request
from playwright.async_api import async_playwright, expect
case, variant, pace, start_lbl, end_lbl = sys.argv[1:6]   # z.B. west 4 fast "Do, 17:00" "Fr, 09:00"
probe = len(sys.argv) > 6
MODE = {"1": "fluid", "2": "sequence", "3": "advect", "4": "advect"}[variant]
SPEED = {("1", "fast"): "4×", ("1", "slow"): "2×"}.get((variant, pace), "1×" if pace == "fast" else "0.5×")
out = f"/tmp/adv/cap/{case}-{pace}-{variant}"; os.makedirs(out, exist_ok=True)
VT = """(() => { let now = 1000; const cbs = new Map(); let id = 0;
 window.__vt = { step(ms){ now += ms; const run=[...cbs.values()]; cbs.clear(); for (const cb of run) { try{cb(now)}catch(e){console.error(e)} } } };
 window.requestAnimationFrame = cb => { cbs.set(++id, cb); return id; };
 window.cancelAnimationFrame = i => { cbs.delete(i); };
 performance.now = () => now; })();"""
LABEL = """() => { const s = document.querySelector('[role=slider][aria-label="Radar-Zeit"]'); const box = s && s.parentElement && s.parentElement.parentElement;
  const all = [...document.querySelectorAll('main *')].filter(e => e.children.length === 0 && /\\d\\d:\\d\\d$/.test(e.textContent.trim()) && /[A-Za-z]{2}, /.test(e.textContent));
  return all.length ? all[0].textContent.trim() : ''; }"""
STEP = 1000 / 30
async def main():
    urllib.request.urlopen(f"http://127.0.0.1:9100/__set?root={case}-{variant}").read()
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        ctx = await b.new_context(viewport={"width": 402, "height": 874}, device_scale_factor=1.5, timezone_id="Europe/Zurich")
        await ctx.add_init_script(f"try{{localStorage.setItem('radar.forecastAnimation','{MODE}');localStorage.setItem('radar.sequenceStepMs','350')}}catch(e){{}}")
        await ctx.add_init_script(VT)
        page = await ctx.new_page()
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto("http://localhost:8090/karten/radar")
        async def pump(n, wait=15):
            for _ in range(n):
                await page.evaluate(f"window.__vt.step({STEP})"); await page.wait_for_timeout(wait)
        for _ in range(40):
            await pump(10, 30)
            if await page.locator("canvas.radar-canvas").count() and await page.get_by_role("button", name="Play").count(): break
        await expect(page.get_by_role("button", name="Play")).to_be_visible()
        await page.get_by_role("button", name="Herauszoomen").click(); await pump(40, 30)
        await page.get_by_role("button", name="Wiedergabe-Einstellungen").click(); await pump(6, 30)
        await page.get_by_role("button", name=SPEED, exact=True).click(); await pump(4, 30)
        await page.get_by_role("button", name="Wiedergabe-Einstellungen").click(); await pump(6, 30)
        await pump(150, 40)   # Bilder laden lassen
        await page.get_by_role("button", name="Play").click()
        def incase(l): return bool(l) and not l.startswith(("Messung", "Nowcast"))
        # Aufwärmrunde: einmal ganz durch, damit alle Bilder geladen sind
        seen = False; labels = []
        for i in range(6000):
            await page.evaluate(f"window.__vt.step({STEP})"); await page.wait_for_timeout(12)
            l = await page.evaluate(LABEL); 
            if probe and (not labels or labels[-1] != l): labels.append(l)
            if incase(l) and end_lbl in l: seen = True
            if seen and l.startswith("Messung"): break
        if probe:
            print(labels); await page.screenshot(path=f"{out}/probe.png"); await b.close(); return
        # Aufnahme: ab erstem Bild des Falls bis zurück zur Messung
        box = await page.locator(".leaflet-container").first.bounding_box()
        clip = {"x": 0, "y": box["y"] - 4, "width": 402, "height": 874 - (box["y"] - 4) - 66}
        n = 0; rec = False; log = []
        for i in range(8000):
            await page.evaluate(f"window.__vt.step({STEP})")
            l = await page.evaluate(LABEL)
            if not rec and incase(l) and (", " in l):
                wd, hm = l.split(": ")[1].split(", ")
                if (wd == start_lbl.split(", ")[0] and hm >= start_lbl.split(", ")[1]) or wd == "Fr": rec = True
            if rec and l.startswith("Messung"): break
            if rec:
                await page.screenshot(path=f"{out}/{n:05d}.png", clip=clip); log.append(l); n += 1
            else: await page.wait_for_timeout(8)
        json.dump(log, open(f"{out}/labels.json", "w"))
        print(case, variant, pace, "frames", n, "errors", errs[:2])
        await b.close()
asyncio.run(main())
