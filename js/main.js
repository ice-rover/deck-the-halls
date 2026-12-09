import * as THREE from 'three';
import { CONFIG } from './config.js';
import { bboxAround } from './geo.js';
import { fetchOverpassAny, OSM_ATTRIBUTION } from './osm.js';
import { Terrain, TERRAIN_ATTRIBUTION } from './terrain.js';
import { buildCity } from './buildings.js';
import { Targets } from './targets.js';
import { generateFallbackTown } from './fallback.js';
import { Sleigh } from './flight.js';
import { PresentSystem, Effects } from './presents.js';
import { setupSky, Snow } from './sky.js';
import { SleighView } from './sleigh.js';
import { Hud } from './hud.js';
import { InputManager } from './input/manager.js';
import { KeyboardSource } from './input/keyboard.js';
import { TouchSource } from './input/touch.js';
import { GamepadSource } from './input/gamepad.js';

const $ = (s) => document.querySelector(s);
const G = CONFIG.game;

// ---------- settings ----------
const SETTINGS_KEY = 'deck-the-halls.settings';
const settings = { invertPitch: false, assist: true, best: 0 };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
} catch {}
const saveSettings = () => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
};

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('#scene'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CONFIG.render.maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(CONFIG.render.fov, window.innerWidth / window.innerHeight, 0.3, CONFIG.render.far);
scene.add(camera);
const sky = setupSky(scene);
const snow = new Snow(scene);
const sleighView = new SleighView(camera);
const hud = new Hud($('#hud'));
const effects = new Effects(scene);

const input = new InputManager({ throttle: CONFIG.flight.startThrottle, invertPitch: settings.invertPitch });
input.addSource(new KeyboardSource());
const touch = input.addSource(new TouchSource($('#touch-controls')));
input.addSource(new GamepadSource());

const sleigh = new Sleigh(CONFIG.flight);
sleigh.reset(G.spawn);

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  hud.resize();
}
window.addEventListener('resize', onResize);
// Safe-area insets and button positions settle a moment after rotation/fullscreen.
for (const ev of ['orientationchange', 'fullscreenchange']) {
  window.addEventListener(ev, () => setTimeout(onResize, 350));
}

// ---------- world ----------
let terrain, city, targets, presents, surfaceAt;
let worldSource = '';

function status(text) {
  $('#status').textContent = text;
}

async function loadBuildings() {
  try {
    const r = await fetch(CONFIG.snapshotUrl, { cache: 'no-cache' });
    if (r.ok) {
      const s = await r.json();
      if (s.buildings?.length) return { list: s.buildings, source: `OpenStreetMap snapshot ${String(s.generated).slice(0, 10)}` };
    }
  } catch (e) {
    console.warn('snapshot unavailable', e);
  }
  status('Fetching buildings from OpenStreetMap…');
  try {
    const list = await fetchOverpassAny(bboxAround(CONFIG.buildingRadius), {
      onError: (url, e) => console.warn(`Overpass ${url}: ${e.message}`),
    });
    if (list.length) return { list, source: 'OpenStreetMap (live Overpass)' };
  } catch (e) {
    console.warn('Overpass unavailable', e);
  }
  return { list: generateFallbackTown(), source: 'Stand-in town (OpenStreetMap unavailable)', fallback: true };
}

async function loadWorld() {
  status('Loading terrain and buildings…');
  terrain = new Terrain();
  const [, b] = await Promise.all([
    terrain.load(CONFIG.terrain).catch((e) => console.warn('terrain failed', e)),
    loadBuildings(),
  ]);
  status('Building the town…');
  await new Promise((r) => setTimeout(r, 30)); // let the status paint
  scene.add(terrain.buildMesh(CONFIG.terrain));
  city = buildCity(b.list, terrain);
  scene.add(city.group);
  targets = new Targets(city.records, { max: G.maxTargets, spacing: G.targetSpacing });
  scene.add(targets.group);
  surfaceAt = (x, z) => Math.max(terrain.heightAt(x, z), city.roofAt(x, z));
  presents = new PresentSystem(scene, { onHit, onMiss, surfaceAt });

  const tiles = terrain.loadedTiles
    ? `${terrain.loadedTiles} terrain tiles${terrain.localTiles === terrain.loadedTiles ? '' : ` (${terrain.loadedTiles - terrain.localTiles} remote)`}`
    : 'flat terrain (tiles unavailable)';
  worldSource = `${b.source} · ${city.records.length} buildings · ${targets.list.length} chimneys · ${tiles}`;
  console.info(worldSource);
  $('#credits').textContent = `${b.fallback ? '' : `Map data ${OSM_ATTRIBUTION}. `}${TERRAIN_ATTRIBUTION}.`;
  status(worldSource);
  $('#btn-start').disabled = false;
  $('#btn-start').textContent = 'Start';
}

// ---------- game state ----------
const game = {
  state: 'loading', // loading | menu | playing | paused | over
  score: 0, presents: G.presents, delivered: 0, streak: 0, fired: 0,
  cooldown: 0, time: 0, invuln: 0, endTimer: -1, crashLog: [],
};
const multiplier = () => Math.min(5, 1 + Math.floor(game.streak / 3));

function newGame() {
  Object.assign(game, {
    state: 'playing', score: 0, presents: G.presents, delivered: 0, streak: 0, fired: 0,
    cooldown: 0, invuln: 1, endTimer: -1, crashLog: [],
  });
  targets.reset();
  presents.clear();
  sleigh.reset(G.spawn);
  sleigh.assist = settings.assist;
  input.setThrottle(CONFIG.flight.startThrottle);
  touch.setAssist(sleigh.assist);
  hud.messages.length = 0;
  hud.measure();
  hud.flash('Merry Christmas Eve! Lock a chimney and fire', { time: 3.5, color: '#ffc93c' });
  showOverlay(null);
  requestImmersive();
}

function onHit(target) {
  targets.setState(target, 'delivered');
  game.delivered++;
  game.streak++;
  const mult = multiplier();
  let pts = 100 * mult;
  let extra = '';
  if (sleigh.speed > 83) {
    pts += 50;
    extra = ' SPEEDY';
  }
  game.score += pts;
  effects.burst(target.pos, { color: 0xffd75e, count: 90 });
  effects.burst(target.pos, { color: 0x3dff8a, count: 40, speed: 5 });
  hud.flash(`DELIVERED +${pts}${extra}`, { color: '#3dff8a' });
  hud.flash(target.label, { color: 'rgba(125,255,178,0.7)', size: 0.75 });
}

function onMiss(p) {
  effects.burst(p.pos, { color: 0xffffff, count: 30, speed: 4, life: 0.9 });
  game.streak = 0;
  hud.flash('MISSED', { color: '#ff5a4f' });
}

function fire() {
  if (game.cooldown > 0) return;
  if (game.presents <= 0) {
    hud.flash('SACK IS EMPTY', { color: '#ff5a4f' });
    return;
  }
  game.cooldown = G.fireCooldown;
  game.presents--;
  game.fired++;
  const L = targets.lock;
  if (L.locked && L.target) {
    targets.setState(L.target, 'pending');
    presents.fireAt(sleigh.pos, sleigh.vel, L.target);
    targets.releaseLock();
  } else {
    presents.drop(sleigh.pos, sleigh.vel);
  }
}

function crash() {
  const p = sleigh.pos;
  const hitBuilding = city.buildingAt(p.x, p.y, p.z);
  game.crashLog.push({ t: +game.time.toFixed(2), x: +p.x.toFixed(0), y: +p.y.toFixed(1), z: +p.z.toFixed(0), building: hitBuilding?.id || null });
  effects.burst(sleigh.pos, { color: 0xffffff, count: 120, speed: 14, life: 1.6, size: 2 });
  const lost = Math.min(G.crashPenalty, game.presents);
  game.presents -= lost;
  game.streak = 0;
  hud.flash(`CRASH! −${lost} 🎁`, { color: '#ff5a4f', time: 2.5, size: 1.3 });
  const y = surfaceAt(sleigh.pos.x, sleigh.pos.z) + 150;
  sleigh.reset({ x: sleigh.pos.x, y, z: sleigh.pos.z, heading: sleigh.heading }, CONFIG.flight.startSpeed);
  input.setThrottle(CONFIG.flight.startThrottle);
  targets.releaseLock();
  game.invuln = 1.5;
}

function toggleAssist() {
  sleigh.assist = !sleigh.assist;
  settings.assist = sleigh.assist;
  saveSettings();
  touch.setAssist(sleigh.assist);
  hud.flash(sleigh.assist ? 'STEERING ASSIST ON' : 'STEERING ASSIST OFF', { time: 1.2 });
}

function step(dt) {
  game.time += dt;
  game.cooldown = Math.max(0, game.cooldown - dt);
  game.invuln = Math.max(0, game.invuln - dt);

  if (input.actions.assist) toggleAssist();
  sleigh.update(dt, input.controls, surfaceAt);

  const lock = targets.updateLock(dt, sleigh.pos, sleigh.fwd, CONFIG.lock, sleigh.assist);
  touch.setFireReady(lock.locked);
  if (input.actions.fire) fire();
  presents.update(dt);

  if (game.invuln <= 0) {
    const p = sleigh.pos;
    if (p.y < terrain.heightAt(p.x, p.z) + 1.5 || city.buildingAt(p.x, p.y, p.z)) crash();
  }

  if (game.endTimer < 0 && ((game.presents <= 0 && presents.inFlight === 0) || targets.remaining === 0)) {
    game.endTimer = 1.5;
  }
  if (game.endTimer >= 0) {
    game.endTimer -= dt;
    if (game.endTimer < 0) gameOver();
  }
}

function gameOver() {
  game.state = 'over';
  const best = Math.max(settings.best || 0, game.score);
  const newBest = game.score > (settings.best || 0);
  settings.best = best;
  saveSettings();
  const acc = game.fired ? Math.round((game.delivered / game.fired) * 100) : 0;
  const allDone = targets.remaining === 0;
  showOverlay({
    title: allDone ? 'Every chimney delivered!' : 'The sack is empty',
    sub: `Score ${game.score}${newBest ? ' · new best!' : ` · best ${best}`}`,
    body: `Delivered ${game.delivered} of ${targets.list.length} · accuracy ${acc}%`,
    primary: 'Play again',
  });
}

// ---------- overlay / menus ----------
function showOverlay(opts) {
  const ov = $('#overlay');
  if (!opts) {
    ov.hidden = true;
    return;
  }
  ov.hidden = false;
  $('#ov-title').textContent = opts.title;
  $('#ov-sub').textContent = opts.sub || '';
  $('#ov-body').textContent = opts.body || '';
  $('#btn-start').textContent = opts.primary;
  $('#btn-restart').hidden = !opts.restart;
}

function pause() {
  if (game.state !== 'playing') return;
  game.state = 'paused';
  showOverlay({ title: 'Paused', sub: `Score ${game.score} · 🎁 ${game.presents}`, primary: 'Resume', restart: true });
}

function resume() {
  game.state = 'playing';
  showOverlay(null);
}

$('#btn-start').addEventListener('click', () => {
  if (game.state === 'paused') resume();
  else if (targets) newGame();
});
$('#btn-restart').addEventListener('click', () => newGame());

const optInvert = $('#opt-invert');
const optAssist = $('#opt-assist');
optInvert.checked = settings.invertPitch;
optAssist.checked = settings.assist;
optInvert.addEventListener('change', () => {
  settings.invertPitch = input.invertPitch = optInvert.checked;
  saveSettings();
});
optAssist.addEventListener('change', () => {
  settings.assist = optAssist.checked;
  if (game.state === 'paused') {
    sleigh.assist = settings.assist;
    touch.setAssist(sleigh.assist);
  }
  saveSettings();
});
touch.setAssist(settings.assist);

document.addEventListener('visibilitychange', () => document.hidden && pause());

function requestImmersive() {
  const el = document.documentElement;
  if (matchMedia('(pointer: coarse)').matches && !document.fullscreenElement && el.requestFullscreen) {
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape').catch(() => {}))
      .catch(() => {});
  }
}

// ---------- main loop ----------
let last = performance.now();
let clock = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  clock += dt;

  input.update(dt);
  if (input.actions.pause) {
    if (game.state === 'playing') pause();
    else if (game.state === 'paused') resume();
  }
  if (game.state === 'playing') step(dt);

  camera.position.copy(sleigh.pos);
  camera.quaternion.copy(sleigh.quat);
  camera.updateMatrixWorld();
  sky.update(camera.position);
  snow.update(dt, camera.position);
  sleighView.update(clock, sleigh.speed);
  effects.update(dt);
  if (targets) targets.updateBeacons(camera.position, clock);
  renderer.render(scene, camera);

  if (targets && (game.state === 'playing' || game.state === 'paused')) {
    const p = sleigh.pos;
    hud.draw(
      {
        camera, sleigh, targets,
        lock: targets.lock,
        nearest: targets.nearestOpen(p),
        agl: p.y - surfaceAt(p.x, p.z),
        outOfBounds: Math.hypot(p.x, p.z) > G.boundary,
        score: game.score,
        presents: game.presents,
        delivered: game.delivered,
        totalTargets: targets.list.length,
        multiplier: multiplier(),
      },
      game.state === 'playing' ? dt : 0,
    );
  } else {
    hud.ctx.clearRect(0, 0, hud.w, hud.h);
  }
}
requestAnimationFrame(frame);

loadWorld()
  .then(() => {
    game.state = 'menu';
  })
  .catch((e) => {
    console.error(e);
    status(`Could not build the world: ${e.message}`);
  });

// ---------- offline support ----------
// The service worker precaches every game file, so after one visit the game
// loads with no connection (and can be installed to the home screen).
const offline = { ready: false };
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker
    .register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      offline.ready = true;
      $('#offline').textContent = navigator.onLine ? '✓ Ready to play offline' : '✓ Playing offline';
    })
    .catch((e) => console.warn('service worker failed', e));
}

// Debug handle for the console and automated smoke tests.
window.__deck = { game, sleigh, input, offline, hud, get targets() { return targets; }, get city() { return city; }, get worldSource() { return worldSource; }, fire, newGame };
