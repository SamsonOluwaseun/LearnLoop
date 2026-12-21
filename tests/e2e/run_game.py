"""Browser check of Star Runners inside the real LearnLoop extension in Chromium.
Run from the repo root:  python3 tests/e2e/run_game.py
Uses a fake camera, so no real body is tracked. Movement itself needs a manual check with a child (docs/MANUAL-CHECKS.md)."""
import asyncio, pathlib, shutil, sys, tempfile
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
def test_build():
    # a copy of the extension where the test can finish a learning session straight away
    d = pathlib.Path(tempfile.mkdtemp()) / 'ext'
    shutil.copytree(ROOT / 'extension', d)
    lj = (d / 'learn.js').read_text(); anchor = "  if (PRACTICE) { await startPractice(); return; }"
    assert anchor in lj
    (d / 'learn.js').write_text(lj.replace(anchor, "  window.__llFinish = () => { session._finish('mastery'); finish(); }; // TEST BUILD ONLY\n" + anchor))
    return d
EXT = test_build()
OUT = pathlib.Path(tempfile.mkdtemp())
MODEL = ROOT / 'extension' / 'games' / 'star-runners' / 'vendor' / 'mediapipe' / 'pose_landmarker_lite.task'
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

        async def set_db(js):
            await sw.evaluate("(async () => { const C = self.LLCore, now = Date.now(); const db = (await chrome.storage.local.get('db')).db || C.emptyDb(); " + js + "; await chrome.storage.local.set({ db }); })()")
        FAMILY = "db.parent = {test: true}; const c = C.newChild({ id: 'c1', name: 'Joy', ageBand: 'primary', today: C.dayKey(now) }); db.children = [c]; db.activeChildId = 'c1'; C.runtimeFor(db, 'c1', now);"

        # 0. off by default
        await set_db(FAMILY)
        pop = await ctx.new_page(); await pop.goto(base + 'popup.html'); await asyncio.sleep(0.8)
        check('Star Runners is off by default (popup)', not await pop.locator('#game').is_visible())
        await page.goto(base + 'games/star-runners/index.html'); await asyncio.sleep(2)
        check('Star Runners is off by default (game page)', await page.locator('#off.on').count() == 1)
        await set_db("db.games = { starRunners: true }")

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
        await pop.reload(); await asyncio.sleep(0.8)
        check('popup shows Star Runners when turned on', await pop.locator('#game').is_visible())
        await set_db(FAMILY + " db.games = { starRunners: true }; const r = db.runtime.c1; r.dayWatched = db.children[0].rules.cap * 60; r.state = 'rest'")
        learn = await ctx.new_page(); await learn.goto(base + 'learn.html'); await asyncio.sleep(1.5)
        check('end-of-day screen offers Star Runners', await learn.locator('#run').is_visible())
        await learn.screenshot(path=str(OUT / 'rest.png'))
        await learn.click('#run'); await asyncio.sleep(1.5)
        check('end-of-day button opens the game', learn.url.endswith('games/star-runners/index.html'))
        # 6. move break: learning finishes, the child is sent to Star Runners, moving is reported, video comes back
        await set_db("const c = db.children[0]; Object.assign(c.rules, { moveOn: true, moveEvery: 5, moveGoal: 2, moveMax: 5 }); const r = db.runtime.c1; Object.assign(r, { dayWatched: 300, moveWatched: 300, state: 'transition', subject: 'maths', saved: { url: 'https://www.youtube.com/watch?v=abc123', pos: 42 } }); C.beginLearning(db, 'c1', null, now)")
        await learn.goto(base + 'learn.html'); await asyncio.sleep(2)
        await learn.evaluate("window.__llFinish()"); await asyncio.sleep(1.5)
        check('after learning, a move break is offered', await learn.locator('#move').is_visible(), await learn.locator('h2').first.text_content())
        st = await sw.evaluate("chrome.storage.local.get('db').then(r => r.db.runtime.c1.state)")
        check('video stays paused during the move break', st == 'move')
        await learn.add_init_script("window.requestAnimationFrame = f => setTimeout(() => f(performance.now()), 16)")
        await learn.click('#move'); await asyncio.sleep(3)
        check('the move break opens in Star Runners', 'star-runners' in learn.url and await learn.locator('#move.on').count() == 1, await learn.locator('#mvTitle').text_content())
        check('the child gets their own runner', await learn.evaluate("who(mvPid).name") == 'Joy')
        await learn.click('#mvGo'); await asyncio.sleep(6)
        check('camera play gets ready in the move break', await learn.evaluate("mode") == 'ready', await learn.locator('#mvErr').text_content())
        await learn.screenshot(path=str(OUT / 'move-ready.png'))
        # a fake camera has no child in it, so the test reports 70 + 60 seconds of moving the way a race would
        await learn.evaluate("mvMoving = 70"); await learn.evaluate("moveSend()"); await asyncio.sleep(0.5)
        d = await sw.evaluate("chrome.storage.local.get('db').then(r => r.db)")
        check('moving time is saved as it happens', d['runtime']['c1']['state'] == 'move' and d['runtime']['c1']['move']['movingSec'] == 70)
        await learn.evaluate("mvMoving = 130; stopRace(); moveSend().then(() => mv.done && moveDone('goal'))"); await asyncio.sleep(1.5)
        d = await sw.evaluate("chrome.storage.local.get('db').then(r => r.db)")
        check('the goal ends the move break and frees the video', d['runtime']['c1']['state'] == 'entertainment' and d['moves'][-1]['reason'] == 'goal')
        check('"Back to my video" goes to the same video and place', await learn.locator('#mvBack').is_visible() and (await learn.evaluate("mv.saved.url")).endswith('abc123') and await learn.evaluate("mv.saved.pos") == 42)
        await learn.screenshot(path=str(OUT / 'move-done.png'))
        # no camera: a one-minute stretch, then the break ends
        await set_db("const r = db.runtime.c1; r.state = 'move'; r.move = { startedAt: now, movingSec: 0 }")
        await learn.add_init_script("navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))")
        await learn.goto(base + 'games/star-runners/index.html'); await asyncio.sleep(3)
        await learn.click('#mvGo'); await asyncio.sleep(4)
        check('without a camera the child gets a stretch break', await learn.locator('#stretch.on').count() == 1, await learn.locator('#mvErr').text_content())
        await asyncio.sleep(72)
        d = await sw.evaluate("chrome.storage.local.get('db').then(r => r.db)")
        info = f"{d['runtime']['c1']['state']} {d.get('moves', [{}])[-1].get('reason')} {await learn.evaluate('panel')} {await learn.locator('#stLeft').text_content()}"
        check('the stretch break ends by itself and frees the video', d['runtime']['c1']['state'] == 'entertainment' and d['moves'][-1]['reason'] == 'no_camera' and await learn.locator('#mvDone.on').count() == 1, info)

        await set_db("db.games = { starRunners: false }")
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
