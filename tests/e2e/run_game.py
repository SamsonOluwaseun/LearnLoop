"""Browser check of Star Runners inside the real LearnLoop extension in Chromium.
Run from the repo root:  python3 tests/e2e/run_game.py
Uses a fake camera, so no real body is tracked. Movement itself needs a manual check with a child (docs/MANUAL-CHECKS.md)."""
import asyncio, pathlib, sys, tempfile
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
EXT = ROOT / 'extension'
OUT = pathlib.Path(tempfile.mkdtemp())
MODEL = EXT / 'games' / 'star-runners' / 'vendor' / 'mediapipe' / 'pose_landmarker_lite.task'
RESULTS = []
def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok))); print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)

async def main():
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(tempfile.mkdtemp(), headless=True, channel='chromium',
            args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--use-fake-ui-for-media-stream',
                  '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'], viewport={'width': 1280, 'height': 800})
        sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
        ext_id = sw.url.split('/')[2]
        base = f'chrome-extension://{ext_id}/'
        errors, offline = [], []
        ctx.on('weberror', lambda e: errors.append(str(e.error)))
        # nothing may leave the laptop: record any request that is not to the extension itself
        ctx.on('request', lambda r: (not r.url.startswith(('chrome-extension://', 'data:', 'blob:'))) and offline.append(r.url))
        page = await ctx.new_page()
        page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        # headless Chromium on a build machine throttles screen frames, so frames are driven by a timer in this test
        await page.add_init_script("window.requestAnimationFrame = f => setTimeout(() => f(performance.now()), 16)")

        # 1. the game opens inside LearnLoop and draws its 3D street
        await page.goto(base + 'games/star-runners/index.html')
        await asyncio.sleep(2.5)
        check('game page opens', await page.title() == 'Star Runners London')
        check('home screen shows two players', await page.locator('#roster .pl:not(.add)').count() == 2)
        check('3D street is drawn', await page.evaluate("typeof renderer !== 'undefined' && renderer.info.render.calls > 0"))
        await page.screenshot(path=str(OUT / 'game-home.png'))

        # 2. a keyboard race runs from start to finish (round shortened for the test)
        # the test machine draws 3D at about one frame a second, so drawing is switched off for the timed race
        await page.evaluate("CFG.roundSeconds = 12; renderer.render = renderer.clear = () => {}")
        await page.click('#keys')
        await asyncio.sleep(4.5)
        check('keyboard race starts', await page.evaluate("mode") == 'play')
        for k in ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'w', 's', 'ArrowUp']:
            await page.keyboard.press(k); await asyncio.sleep(0.4)
        await page.screenshot(path=str(OUT / 'game-race.png'))
        check('jumps and ducks are counted', await page.evaluate("players[0].m.jumps >= 2 && players[0].m.ducks >= 1"))
        await asyncio.sleep(11)
        check('race finishes with a results screen', await page.evaluate("mode") == 'done' and await page.locator('#done.on').count() == 1)
        saved = await page.evaluate("JSON.parse(localStorage.getItem('star-runners-2'))")
        check('stars are saved in this browser only', saved and isinstance(saved.get('players'), list))
        await page.screenshot(path=str(OUT / 'game-done.png'))

        # 3. the body tracking library runs under the extension's security rules (no download)
        r = await page.evaluate("""async () => {
          const m = await import(new URL('vendor/mediapipe/vision_bundle.mjs', location.href).href);
          const fs = await m.FilesetResolver.forVisionTasks(new URL('vendor/mediapipe/wasm', location.href).href);
          try { await m.PoseLandmarker.createFromOptions(fs, {baseOptions: {modelAssetBuffer: new Uint8Array([1,2,3,4]), delegate: 'CPU'}, runningMode: 'VIDEO'}); return 'made'; }
          catch (e) { return 'wasm ran: ' + String(e && e.message || e).slice(0, 80); } }""")
        check('body tracking library loads and runs offline', 'zip archive' in r, r)  # it reads our dummy model and rejects it

        # 4. camera play: with the model it gets ready, without it a clear message and the keyboard still works
        await page.click('#dHome'); await asyncio.sleep(0.8)
        await page.click('#play'); await asyncio.sleep(6)
        if MODEL.exists():
            check('camera play gets ready with the model', await page.evaluate("mode") == 'ready', await page.locator('#err').text_content())
            await page.screenshot(path=str(OUT / 'game-ready.png'))
            await page.keyboard.press('Escape'); await asyncio.sleep(0.5)
        else:
            msg = await page.locator('#err').text_content()
            check('missing model gives a clear message', 'missing from this copy' in msg, msg)

        # 5. LearnLoop links: popup button, parent switch, end-of-day screen
        pop = await ctx.new_page(); await pop.goto(base + 'popup.html'); await asyncio.sleep(0.8)
        check('popup shows Star Runners', await pop.locator('#game').is_visible())
        await sw.evaluate("""(async () => { const C = self.LLCore, now = Date.now(); const db = C.emptyDb(); db.parent = {test: true};
          const c = C.newChild({ id: 'c1', name: 'Joy', ageBand: 'primary', today: C.dayKey(now) }); db.children = [c]; db.activeChildId = 'c1';
          const r = C.runtimeFor(db, 'c1', now); r.dayWatched = c.rules.cap * 60; r.state = 'rest';
          await chrome.storage.local.set({ db }); })()""")
        learn = await ctx.new_page(); await learn.goto(base + 'learn.html'); await asyncio.sleep(1.5)
        check('end-of-day screen offers Star Runners', await learn.locator('#run').is_visible())
        await learn.screenshot(path=str(OUT / 'rest.png'))
        await learn.click('#run'); await asyncio.sleep(1.5)
        check('end-of-day button opens the game', learn.url.endswith('games/star-runners/index.html'))
        await sw.evaluate("chrome.storage.local.get('db').then(r => { r.db.games = { starRunners: false }; return chrome.storage.local.set({ db: r.db }); })")
        await pop.reload(); await asyncio.sleep(0.8)
        check('parent switch hides the popup button', not await pop.locator('#game').is_visible())
        await learn.goto(base + 'learn.html'); await asyncio.sleep(1.5)
        check('parent switch hides the end-of-day button', await learn.locator('#run').count() == 0)
        g2 = await ctx.new_page(); await g2.goto(base + 'games/star-runners/index.html'); await asyncio.sleep(2)
        check('game shows "turned off" when the parent switched it off', await g2.locator('#off.on').count() == 1)

        bad = [e for e in errors if 'Content Security Policy' in e or 'Refused' in e]
        check('no security-rule errors', not bad, '; '.join(bad)[:200])
        check('nothing requested from the internet', not offline, ', '.join(offline)[:200])
        await ctx.close()
    print(f"\n{sum(ok for _, ok in RESULTS)} of {len(RESULTS)} checks passed. Pictures in {OUT}")
    sys.exit(0 if all(ok for _, ok in RESULTS) else 1)

asyncio.run(main())
