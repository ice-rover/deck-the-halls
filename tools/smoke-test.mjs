#!/usr/bin/env node
// Browser smoke test: serves the folder, loads the game in headless Chromium
// (desktop + phone landscape), plays a level-1 delivery, a crash, sunrise, a level
// clear and free flight, plus the touch stick,
// and saves screenshots.
// Usage: node tools/smoke-test.mjs [screenshot_dir]

import { mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { serveStatic } from './serve-static.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] || join(root, 'test-results');
await mkdir(shots, { recursive: true });

const server = await serveStatic(root);
const url = server.url;

let fails = 0;
const ok = (c, m) => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`);
  if (!c) fails++;
};

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

// Wait for a condition; headless software WebGL can run at ~4 fps.
const until = (page, fn, arg, timeout = 10000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

async function run(name, ctxOpts, { touch }) {
  console.log(`\n=== ${name} ===`);
  const ctx = await browser.newContext(ctxOpts);
  // Self-contained check: block every request that leaves the local server.
  const external = [];
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') return route.continue();
    external.push(u.href);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/404|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));

  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => !document.querySelector('#btn-start').disabled, null, { timeout: 120000 });
  const source = await page.evaluate(() => window.__deck.worldSource);
  ok(true, `world loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${source}`);
  ok(/snapshot/.test(source) && /25 terrain tiles/.test(source) && !/remote/.test(source) && external.length === 0,
    `loads with no outside network (${external.length} external requests${external.length ? `: ${external.slice(0, 3).join(', ')}` : ''})`);
  await page.screenshot({ path: join(shots, `${name}-1-menu.png`) });

  // Menu → level 1 briefing → Go.
  await page.click('#btn-start');
  const brief = await page.evaluate(() => ({
    state: __deck.game.state, title: document.querySelector('#ov-title').textContent,
    open: __deck.targets.remaining, time: __deck.game.timeLeft, sack: __deck.game.presents,
  }));
  ok(brief.state === 'briefing' && /Helsinki/.test(brief.title) && brief.open === 3 && brief.time >= 60 && brief.sack > 3,
    `level 1 briefing: ${brief.open} chimneys, ${brief.time} s to sunrise, ${brief.sack} presents`);
  await page.screenshot({ path: join(shots, `${name}-1b-briefing.png`) });
  await page.click('#btn-start');
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => ({ state: __deck.game.state, y: __deck.sleigh.pos.y, z: __deck.sleigh.pos.z, speed: __deck.sleigh.speed, t: __deck.game.timeLeft, t0: __deck.game.plan.time }));
  ok(st.state === 'playing' && st.z < 1800, `flying after Go (alt ${st.y.toFixed(0)} m, ${(st.speed * 3.6).toFixed(0)} km/h)`);
  ok(st.t < st.t0, `sunrise clock runs (${st.t.toFixed(1)} of ${st.t0} s left)`);
  await page.screenshot({ path: join(shots, `${name}-2-flying.png`) });

  if (touch) {
    // Simulate a landscape notch: safe-area insets push the buttons inward.
    await page.addStyleTag({ content: ':root { --safe-l: 47px !important; --safe-r: 47px !important; }' });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(300);
    const lay = await page.evaluate(() => {
      const p = document.querySelector('#btn-pause').getBoundingClientRect();
      const a = document.querySelector('#btn-assist').getBoundingClientRect();
      return { left: __deck.hud.layout.left, right: __deck.hud.layout.right, pauseRight: p.right, assistRight: a.right };
    });
    ok(lay.pauseRight > 90 && lay.left >= lay.pauseRight + 8 && Math.abs(lay.right - lay.assistRight) < 1,
      `score clears the pause button with a notch (text x ${lay.left.toFixed(0)}, button ends ${lay.pauseRight.toFixed(0)})`);
    await page.screenshot({ path: join(shots, `${name}-2b-notch.png`) });
  }

  // Frame rate under software WebGL (real GPUs are much faster).
  const fps = await page.evaluate(() => new Promise((r) => {
    let n = 0;
    const s = performance.now();
    const f = () => (++n, performance.now() - s < 2000 ? requestAnimationFrame(f) : r((n * 1000) / (performance.now() - s)));
    requestAnimationFrame(f);
  }));
  console.log(`INFO  ${fps.toFixed(1)} fps in headless software WebGL`);

  // Aim straight at a chimney 350 m away, assist off so the nose stays on it.
  await page.evaluate(() => {
    const { sleigh, targets } = __deck;
    const t = targets.list.find((x) => x.state === 'open');
    window.__t = t;
    sleigh.assist = false;
    __deck.input.setThrottle(0.5);
    const d = { x: 0, y: 120, z: 330 };
    sleigh.pos.set(t.pos.x + d.x, t.pos.y + d.y, t.pos.z + d.z);
    const dx = -d.x, dy = -d.y, dz = -d.z;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.asin(dy / Math.hypot(dx, dy, dz));
    const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), sx = Math.sin(pitch / 2), cx = Math.cos(pitch / 2);
    sleigh.quat.set(cy * sx, sy * cx, -sy * sx, cy * cx);
    sleigh.speed = 40;
    __deck.game.invuln = 5;
    targets.releaseLock(); // drop any lock from before the teleport
  });
  await page.waitForFunction(() => __deck.targets.lock.locked, null, { timeout: 15000 }).catch(() => {});
  // The lock may pick a neighbouring chimney nearer the boresight; that's fine.
  const lk = await page.evaluate(() => {
    const L = __deck.targets.lock;
    return { locked: L.locked, d: L.target ? L.target.pos.distanceTo(__deck.sleigh.pos) : -1, p: L.progress };
  });
  ok(lk.locked && lk.d > 0 && lk.d < 900, `reticle locks a chimney ahead (locked ${lk.locked}, range ${lk.d.toFixed(0)} m)`);
  await page.screenshot({ path: join(shots, `${name}-3-locked.png`) });

  if (touch) await page.tap('#btn-fire');
  else await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, `${name}-4-present.png`) });
  await until(page, () => __deck.game.delivered >= 1, null, 15000);
  // Climb away so the sleigh doesn't fly into the roof it just aimed at.
  await page.evaluate(() => __deck.sleigh.reset({ x: 0, y: 300, z: 0, heading: 0 }));
  const g = await page.evaluate(() => ({
    sack: __deck.game.plan.targets.length + 3,
    d: __deck.game.delivered, p: __deck.game.presents, s: __deck.game.score,
    marked: __deck.targets.list.filter((t) => t.state === 'delivered').length,
  }));
  ok(g.d === 1 && g.p === g.sack - 1 && g.s >= 100 && g.marked === 1, `present delivered via ${touch ? 'FIRE button' : 'Space'} (score ${g.s}, presents ${g.p})`);
  await page.screenshot({ path: join(shots, `${name}-5-delivered.png`) });

  // Steering input.
  await page.evaluate(() => {
    const s = __deck.sleigh;
    s.assist = true;
    s.reset({ x: 0, y: 300, z: 0, heading: 0 });
    __deck.game.invuln = 5;
  });
  if (touch) {
    // Drag the floating stick right with a real touch sequence via CDP.
    const cdp = await ctx.newCDPSession(page);
    const vp = page.viewportSize();
    const x0 = vp.width * 0.2, y0 = vp.height * 0.65;
    const tp = (x, y) => [{ x, y, id: 1, radiusX: 5, radiusY: 5, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(x0, y0) });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(x0 + i * 12, y0) });
    await page.waitForTimeout(800);
    const roll = await page.evaluate(() => ({ c: __deck.input.controls.roll, bank: __deck.sleigh.bank, dev: __deck.input.lastDevice }));
    await page.screenshot({ path: join(shots, `${name}-6-banking.png`) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    ok(roll.c > 0.5 && roll.bank > 0.3 && roll.dev === 'touch', `touch stick banks right (roll ${roll.c.toFixed(2)}, bank ${((roll.bank * 180) / Math.PI).toFixed(0)}°)`);
    await until(page, () => __deck.input.controls.roll === 0);
    const c = await page.evaluate(() => __deck.input.controls.roll);
    ok(c === 0, `stick recentres on release (roll ${c})`);
    // Throttle slider.
    const box = await page.locator('#throttle-track').boundingBox();
    await page.tap('#throttle-track', { position: { x: box.width / 2, y: box.height * 0.1 } });
    await until(page, () => __deck.input.throttle > 0.8);
    const thr = await page.evaluate(() => __deck.input.throttle);
    ok(thr > 0.8, `throttle slider sets throttle (${thr.toFixed(2)})`);
  } else {
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(800);
    const bank = await page.evaluate(() => __deck.sleigh.bank);
    await page.screenshot({ path: join(shots, `${name}-6-banking.png`) });
    await page.keyboard.up('KeyD');
    ok(bank > 0.3, `D key banks right (${((bank * 180) / Math.PI).toFixed(0)}°)`);
    await page.keyboard.press('KeyT');
    ok(await until(page, () => !__deck.sleigh.assist), 'T toggles steering assist');
  }

  // Crash into the ground.
  const before = await page.evaluate(() => ({ p: __deck.game.presents, n: __deck.game.crashLog.length, t: __deck.game.timeLeft }));
  await page.evaluate(() => {
    const s = __deck.sleigh;
    s.assist = false;
    s.pos.y = 3;
    s.quat.set(-0.38, 0, 0, 0.92).normalize();
    __deck.game.invuln = 0;
  });
  await until(page, (n) => __deck.game.crashLog.length > n, before.n);
  const cr = await page.evaluate(() => ({ p: __deck.game.presents, y: __deck.sleigh.pos.y, n: __deck.game.crashLog.length, t: __deck.game.timeLeft }));
  ok(cr.n === before.n + 1 && cr.p === before.p && before.t - cr.t >= 8 && cr.y > 100,
    `crash costs 8 s of night and respawns high (clock ${before.t.toFixed(0)}→${cr.t.toFixed(0)} s, alt ${cr.y.toFixed(0)})`);

  // Reindeer food: fly through a carrot ring to top up their energy; an empty tank tires them.
  const fd = await page.evaluate(async () => {
    const D = __deck, F = D.feed;
    const wait = async (secs) => { const t0 = D.game.time; while (D.game.time - t0 < secs) await new Promise((r) => setTimeout(r, 100)); };
    const out = { rings: F.rings.length, enabled: F.enabled };
    const ring = F.rings[0];
    const hd = (Math.atan2(ring.normal.x, -ring.normal.z) * 180) / Math.PI;
    D.sleigh.reset({ x: ring.pos.x - ring.normal.x * 100, y: ring.pos.y, z: ring.pos.z - ring.normal.z * 100, heading: hd });
    D.sleigh.assist = true;
    D.game.invuln = 99;
    F.jump();
    F.energy = 0.2;
    const score = D.game.score;
    await wait(1);
    out.drained = F.energy < 0.2;
    await wait(3);
    out.fed = F.energy > 0.5 && D.game.score - score === 25 && !F.ready(ring, D.game.time);
    // Away from every ring, high up, with an empty tank.
    D.sleigh.reset({ x: ring.pos.x + ring.normal.x * 300, y: ring.pos.y + 400, z: ring.pos.z + ring.normal.z * 300, heading: hd + 180 });
    F.jump();
    F.energy = 0.001;
    await wait(0.5);
    out.tired = F.tired && D.sleigh.maxThrottle < 0.5 && D.sleigh.throttle <= D.sleigh.maxThrottle;
    F.energy = 1;
    await wait(0.2);
    out.recovered = D.sleigh.maxThrottle === 1;
    D.game.invuln = 0;
    return out;
  });
  ok(fd.enabled && fd.rings >= 1 && fd.drained, `${fd.rings} carrot rings on the route, the reindeer's energy drains`);
  ok(fd.fed, 'flying through a carrot ring feeds the reindeer (+25)');
  ok(fd.tired && fd.recovered, 'an empty tank tires the reindeer and holds the throttle down');

  // Pause / resume.
  if (touch) await page.tap('#btn-pause');
  else await page.keyboard.press('Escape');
  ok(await until(page, () => __deck.game.state === 'paused' && !document.querySelector('#overlay').hidden), 'pause shows the menu');
  await page.screenshot({ path: join(shots, `${name}-7-paused.png`) });
  await page.click('#btn-start');
  ok(await until(page, () => __deck.game.state === 'playing'), 'resume');

  // Empty the sack → game over. Fly low over the sea so the dropped present lands fast.
  await page.evaluate(() => {
    __deck.game.presents = 1;
    __deck.game.invuln = 30;
    __deck.sleigh.assist = true;
    __deck.sleigh.reset({ x: 0, y: 45, z: 2600, heading: 180 });
    __deck.targets.releaseLock();
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => __deck.fire());
  await page.waitForFunction(() => __deck.game.state === 'over', null, { timeout: 25000 }).catch(() => {});
  ok(await page.evaluate(() => __deck.game.state === 'over'), 'empty sack ends the round');
  await page.screenshot({ path: join(shots, `${name}-8-gameover.png`) });

  // Retry → sunrise ends the level.
  await page.click('#btn-start'); // "Try level 1 again"
  await page.click('#btn-start'); // Go
  await page.evaluate(() => (__deck.game.timeLeft = 0.3, __deck.game.invuln = 30));
  await until(page, () => __deck.game.state === 'over', null, 15000);
  const sun = await page.evaluate(() => document.querySelector('#ov-title').textContent);
  ok(sun === 'The sun came up!', `the clock running out ends the level ("${sun}")`);

  // Retry → deliver every chimney by hand → level complete → level 2.
  await page.click('#btn-start');
  await page.click('#btn-start');
  await page.evaluate(() => {
    for (const t of __deck.targets.list) if (t.state === 'open') __deck.targets.setState(t, 'delivered');
    __deck.game.invuln = 30;
  });
  await until(page, () => __deck.game.state === 'over', null, 15000);
  const done = await page.evaluate(() => ({ title: document.querySelector('#ov-title').textContent, next: document.querySelector('#btn-start').textContent, score: __deck.game.score }));
  ok(done.title === 'Level 1 complete!' && done.next === 'Level 2' && done.score > 0, `clearing every chimney completes the level (score ${done.score} with time bonus)`);
  await page.screenshot({ path: join(shots, `${name}-9-level-complete.png`) });
  await page.click('#btn-start');
  const l2 = await page.evaluate(() => ({ title: document.querySelector('#ov-title').textContent, open: __deck.targets.remaining }));
  ok(l2.title === 'Level 2' && l2.open === 4, `level 2 has more chimneys (${l2.open})`);

  // Menu → Free flight opens every chimney with no clock.
  await page.click('#btn-restart'); // Menu
  await page.click('#btn-free');
  const free = await page.evaluate(() => ({ state: __deck.game.state, mode: __deck.game.mode, open: __deck.targets.remaining, all: __deck.targets.list.length, p: __deck.game.presents }));
  ok(free.state === 'playing' && free.mode === 'free' && free.open === free.all && free.p === 50 && !(await page.evaluate(() => __deck.feed.enabled)), `free flight opens all ${free.open} chimneys with 50 presents, no feeding`);

  if (!touch) {
    // Reaching level 7 unlocks Innsbruck: pick it on the menu, switch to Pilot, play.
    await page.keyboard.press('Escape');
    await until(page, () => __deck.game.state === 'paused');
    await page.click('#btn-free'); // Menu
    await page.evaluate(() => { __deck.settings.level = 7; __deck.showMenu(); });
    const towns = await page.evaluate(() => [...document.querySelectorAll('#towns button')].map((b) => `${b.dataset.town}:${b.disabled ? 'locked' : 'open'}`).join(' '));
    ok(towns === 'helsinki:open bergen:open innsbruck:open lauterbrunnen:locked', `menu lists unlocked towns, Lauterbrunnen is Pilot only (${towns})`);
    await page.click('#towns button[data-town="innsbruck"]');
    await page.click('.difficulty label:last-child');
    const label = await page.textContent('#btn-start');
    ok(label === 'Play level 7', `Innsbruck offers level 7 ("${label}")`);
    await page.click('#btn-start');
    ok(await until(page, () => __deck.game.state === 'briefing' && /Innsbruck/.test(__deck.worldSource), null, 60000), 'flies to Innsbruck');
    const inn = await page.evaluate(() => {
      const pilotTime = __deck.game.plan.time;
      __deck.settings.difficulty = 'cadet';
      const kidTime = __deck.planLevel(7).time;
      __deck.settings.difficulty = 'pilot';
      return { src: __deck.worldSource, title: document.querySelector('#ov-title').textContent, pilotTime, kidTime, y: __deck.world.spawn.y, sack: __deck.game.presents, n: __deck.targets.remaining };
    });
    ok(/snapshot/.test(inn.src) && /25 terrain tiles/.test(inn.src) && !/remote/.test(inn.src) && external.length === 0, `Innsbruck loads from the folder: ${inn.src}`);
    ok(/Innsbruck, Austria/.test(inn.title) && inn.y > 700, `Innsbruck briefing, spawn ${inn.y.toFixed(0)} m above sea level`);
    ok(inn.pilotTime < inn.kidTime * 0.9 && inn.sack === inn.n + 2, `Pilot: ${inn.pilotTime} s vs Cadet ${inn.kidTime} s, ${inn.sack} presents for ${inn.n} chimneys`);
    await page.screenshot({ path: join(shots, `${name}-10-innsbruck-briefing.png`) });
    await page.click('#btn-start');
    await page.waitForTimeout(2000);
    const fl = await page.evaluate(() => ({ state: __deck.game.state, assist: __deck.sleigh.assist, agl: __deck.sleigh.pos.y - 0, crashes: __deck.game.crashLog.length }));
    ok(fl.state === 'playing' && !fl.assist && fl.crashes === 0, `Pilot starts in manual and flies in the valley without crashing`);
    await page.screenshot({ path: join(shots, `${name}-11-innsbruck.png`) });
    const drop = await page.evaluate(() => ({ cfg: __deck.lockCfg(), brief: __deck.game.plan.closeDrops }));
    ok(drop.brief && drop.cfg.range < 900 && drop.cfg.maxAbove < 200, `Pilot close drops at level 7: lock within ${drop.cfg.range} m, ${drop.cfg.maxAbove} m above the roof`);

    // Pilot level 10 unlocks Lauterbrunnen, with close drops and roofs at very different heights.
    await page.keyboard.press('Escape');
    await until(page, () => __deck.game.state === 'paused');
    await page.click('#btn-free'); // Menu
    await page.evaluate(() => { __deck.settings.level = 10; __deck.showMenu(); });
    const towns2 = await page.evaluate(() => [...document.querySelectorAll('#towns button')].map((b) => `${b.dataset.town}:${b.disabled ? 'locked' : 'open'}`).join(' '));
    ok(/lauterbrunnen:open/.test(towns2), `Pilot at level 10 opens Lauterbrunnen (${towns2})`);
    await page.click('#towns button[data-town="lauterbrunnen"]');
    ok((await page.textContent('#btn-start')) === 'Play level 10', 'Lauterbrunnen offers level 10');
    await page.click('#btn-start');
    ok(await until(page, () => __deck.game.state === 'briefing' && /Lauterbrunnen/.test(__deck.worldSource), null, 60000), 'flies to Lauterbrunnen');
    const lb = await page.evaluate(() => {
      const D = __deck, T = D.targets, cfg = D.lockCfg();
      const t = D.game.plan.targets[0];
      const V = t.pos.constructor;
      const tryAt = (dist, above) => {
        Object.assign(T.lock, { locked: false, target: null, candidate: null, progress: 0 });
        const cam = new V(t.pos.x - dist, t.base.y + above, t.pos.z);
        const fwd = new V().subVectors(t.pos, cam).normalize();
        for (let i = 0; i < 40; i++) T.updateLock(0.05, cam, fwd, cfg, false);
        return T.lock.locked ? 'lock' : T.lock.tooHigh ? 'high' : 'none';
      };
      const ys = D.game.plan.targets.map((c) => c.base.y);
      const res = { src: D.worldSource, body: document.querySelector('#overlay').innerText, spread: Math.max(...ys) - Math.min(...ys),
        low: tryAt(150, cfg.maxAbove * 0.5), high: tryAt(150, cfg.maxAbove * 2), far: tryAt(cfg.range + 100, cfg.maxAbove * 0.5) };
      Object.assign(T.lock, { locked: false, target: null, candidate: null, progress: 0 });
      return res;
    });
    ok(/2\d{3} buildings/.test(lb.src) && /25 terrain tiles/.test(lb.src) && /Lauterbrunnen, Switzerland/.test(lb.body) && /Close drops/.test(lb.body), `Lauterbrunnen loads from the folder with a close-drop briefing: ${lb.src}`);
    ok(lb.spread > 300, `level 10 roofs span ${lb.spread.toFixed(0)} m of height`);
    ok(lb.low === 'lock' && lb.high === 'high' && lb.far === 'none', `close drops: low ${lb.low}, too high ${lb.high}, too far ${lb.far}`);
    await page.screenshot({ path: join(shots, `${name}-12-lauterbrunnen-briefing.png`) });
    await page.click('#btn-start');
    await page.waitForTimeout(2000);
    const fl2 = await page.evaluate(() => ({ state: __deck.game.state, crashes: __deck.game.crashLog.length }));
    ok(fl2.state === 'playing' && fl2.crashes === 0, 'flies up the Lauterbrunnen valley without crashing');
    await page.screenshot({ path: join(shots, `${name}-13-lauterbrunnen.png`) });
    await page.evaluate(() => { __deck.settings.difficulty = 'cadet'; __deck.showMenu(); });
    const towns3 = await page.evaluate(() => [...document.querySelectorAll('#towns button')].map((b) => `${b.dataset.town}:${b.disabled ? 'locked' : 'open'}`).join(' '));
    ok(/innsbruck:open lauterbrunnen:locked/.test(towns3) && /Pilot only/.test(await page.textContent('#towns')), `Cadet keeps Lauterbrunnen locked (${towns3})`);
    await page.evaluate(() => { __deck.settings.difficulty = 'cadet'; __deck.settings.level = 1; __deck.settings.town = 'helsinki'; });
  }

  ok(errors.length === 0, `no page errors${errors.length ? `:\n      ${errors.join('\n      ')}` : ''}`);
  await ctx.close();
}

// Kid mode: autopilot to a roof, walk into the chimney glow, hit every target
// inside (the glowing stockings), walk into the fireplace glow, back into the sleigh, next house.
async function runKid(name, ctxOpts, { touch }) {
  console.log(`\n=== kid mode (${name}) ===`);
  const ctx = await browser.newContext(ctxOpts);
  await ctx.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(url);
  await until(page, () => __deck.game.state === 'menu', null, 120000);
  await page.click('.difficulty label:first-child'); // Kid
  const menu = await page.textContent('#btn-start');
  ok(menu === 'Visit house 1' && (await page.evaluate(() => document.querySelector('#towns').hidden)), `Kid menu offers "${menu}" without the town picker`);
  await page.click('#btn-start');
  ok(await until(page, () => __deck.game.state === 'briefing'), 'house 1 briefing');
  if (touch) await page.tap('#btn-start');
  else await page.click('#btn-start');
  ok(await until(page, () => __deck.adventure.phase === 'fly' && __deck.adventure.flyT > 0), 'the sleigh flies itself');
  const ui = await page.evaluate(() => ({
    fire: document.querySelector('#btn-fire').textContent,
    thr: getComputedStyle(document.querySelector('#throttle-track')).display,
  }));
  ok(ui.fire === 'THROW' && ui.thr === 'none', `kid controls: ${ui.fire} button, no throttle`);
  await page.screenshot({ path: join(shots, `kid-${name}-1-flying.png`) });
  await page.evaluate(() => __deck.adventure.skipFlight());
  const roof = await page.evaluate(() => {
    const a = __deck.adventure;
    return { phase: a.phase, onRoof: Math.abs(a.pos.y - a.target.building.top - 1.7) < 0.01, d: Math.hypot(a.pos.x - a.target.base.x, a.pos.z - a.target.base.z) };
  });
  ok(roof.phase === 'roof' && roof.onRoof && roof.d < 12, `landed on the roof, ${roof.d.toFixed(1)} m from the chimney`);

  // Walk to the chimney by following the arrow: keys on desktop, the stick on the phone.
  const cdp = touch ? await ctx.newCDPSession(page) : null;
  const vp = page.viewportSize();
  for (let i = 0; i < 80 && (await page.evaluate(() => __deck.adventure.phase)) === 'roof'; i++) {
    const ang = await page.evaluate(() => __deck.adventure.hudState().arrow);
    if (touch) {
      const x0 = vp.width * 0.2, y0 = vp.height * 0.65;
      const dx = Math.abs(ang) > 0.2 ? Math.sign(ang) * 40 : 0, dy = Math.abs(ang) > 0.2 ? 0 : -50;
      const tp = (x, y) => [{ x, y, id: 1, radiusX: 5, radiusY: 5, force: 1 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(x0, y0) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(x0 + dx, y0 + dy) });
      await page.waitForTimeout(250);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      const key = ang > 0.2 ? 'KeyD' : ang < -0.2 ? 'KeyA' : 'KeyW';
      await page.keyboard.down(key);
      await page.waitForTimeout(250);
      await page.keyboard.up(key);
    }
  }
  ok(await until(page, () => __deck.adventure.phase === 'inside'), `walked into the chimney glow with the ${touch ? 'touch stick' : 'keyboard'}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, `kid-${name}-2-inside.png`) });

  // Face each stocking from 3 m away and throw.
  const total = await page.evaluate(() => __deck.adventure.inside.targets.length);
  for (let i = 0; i < total; i++) {
    await page.evaluate(() => {
      const a = __deck.adventure, t = a.inside?.targets.find((x) => !x.hit && !x.claimed);
      if (!t) return;
      const n = new t.pos.constructor(0, 0, 1).applyQuaternion(t.mesh.quaternion);
      a.pos.x = t.pos.x + n.x * 3;
      a.pos.z = t.pos.z + n.z * 3;
      a.yaw = Math.atan2(n.x, n.z);
    });
    await until(page, () => !!__deck.adventure.aimTarget(), null, 3000);
    if (touch) await page.tap('#btn-fire');
    else await page.keyboard.press('Space');
    await until(page, (k) => !__deck.adventure.inside || __deck.adventure.inside.targets.filter((t) => t.hit).length > k, i, 8000);
  }
  // Standing in front of the last stocking can already be inside the fireplace glow,
  // which (correctly) takes Santa straight back up, so read the result either way.
  const hits = await page.evaluate(() => {
    const a = __deck.adventure;
    if (!a.inside) return { hit: a.lastTargetCount, exit: a.phase === 'back' || a.fade != null };
    return { hit: a.inside.targets.filter((t) => t.hit).length, exit: a.exitOrb.visible };
  });
  ok(hits.hit === total && hits.exit, `${hits.hit} of ${total} stockings filled by throwing; the fireplace glow appears`);
  await page.evaluate(() => {
    const a = __deck.adventure;
    if (!a.inside) return;
    a.pos.x = a.inside.exitPos.x;
    a.pos.z = a.inside.exitPos.z;
  });
  ok(await until(page, () => __deck.adventure.phase === 'back'), 'the fireplace glow takes Santa back to the roof');
  await page.evaluate(() => {
    const a = __deck.adventure;
    a.pos.x = a.park.x;
    a.pos.z = a.park.z;
  });
  ok(await until(page, () => __deck.game.state === 'over'), 'climbing into the sleigh finishes the house');
  const done = await page.evaluate(() => ({ title: document.querySelector('#ov-title').textContent, next: document.querySelector('#btn-start').textContent, saved: __deck.settings.house }));
  ok(done.title === 'House 1 done!' && done.next === 'Next house' && done.saved === 2, `"${done.title}" → "${done.next}", progress saved`);
  await page.screenshot({ path: join(shots, `kid-${name}-3-done.png`) });
  await page.click('#btn-start');
  const h2 = await page.evaluate(() => ({ phase: __deck.adventure.phase, house: __deck.adventure.house }));
  ok(h2.phase === 'fly' && h2.house === 2, 'takes off for house 2');

  // Bigger houses have more rooms and targets.
  const sizes = await page.evaluate(async () => {
    const { buildInterior } = await import('/js/interior.js');
    return [1, 4, 9].map((h) => {
      const i = buildInterior(h);
      const r = `${i.rooms}r/${i.targets.length}t`;
      i.dispose();
      return r;
    }).join(' ');
  });
  ok(sizes === '1r/3t 4r/6t 9r/11t', `houses grow: ${sizes}`);
  ok(errors.length === 0, `no page errors${errors.length ? `:\n      ${errors.join('\n      ')}` : ''}`);
  await ctx.close();
}

// Offline: one online visit installs the service worker, then the network is cut.
async function runOffline() {
  console.log('\n=== offline (phone) ===');
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  const ready = await until(page, () => __deck.offline.ready, null, 60000);
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys();
    const c = await caches.open(keys.find((k) => k.startsWith('deck-the-halls-')));
    return (await c.keys()).length;
  });
  ok(ready && cached > 40, `service worker installed, ${cached} files cached`);

  await ctx.setOffline(true);
  const t0 = Date.now();
  await page.reload();
  const loaded = await until(page, () => !document.querySelector('#btn-start').disabled, null, 60000);
  const info = await page.evaluate(() => ({ src: __deck.worldSource, online: navigator.onLine, sw: !!navigator.serviceWorker.controller, note: document.querySelector('#offline').textContent }));
  ok(loaded && !info.online && info.sw && /snapshot/.test(info.src) && /25 terrain tiles/.test(info.src),
    `reloads with network off in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${info.src}`);
  await page.tap('#btn-start');
  await page.tap('#btn-start');
  ok(await until(page, () => __deck.game.state === 'playing' && __deck.sleigh.pos.z < 1790), 'plays offline');
  await until(page, () => /offline/.test(document.querySelector('#offline').textContent), null, 5000);
  await page.screenshot({ path: join(shots, 'offline-flying.png') });
  ok(errors.length === 0, `no page errors offline${errors.length ? `: ${errors.join('; ')}` : ''}`);
  await ctx.close();
}

try {
  await run('desktop', { viewport: { width: 1280, height: 720 } }, { touch: false });
  await run('phone', { ...devices['iPhone 13 landscape'] }, { touch: true });
  await runKid('desktop', { viewport: { width: 1280, height: 720 } }, { touch: false });
  await runKid('phone', { ...devices['iPhone 13 landscape'] }, { touch: true });
  await runOffline();
} finally {
  await browser.close();
  server.close();
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
console.log(`Screenshots: ${shots}`);
process.exit(fails ? 1 : 0);
