import * as THREE from 'three';
import { CONFIG, DEG } from './config.js';
import { bboxAround, setOrigin } from './geo.js';
import { LOCATIONS, locationForLevel, locationById, firstLevelOf, dataDir } from './locations.js';
import { fetchOverpassAny, OSM_ATTRIBUTION } from './osm.js';
import { Terrain, TERRAIN_ATTRIBUTION } from './terrain.js';
import { buildCity } from './buildings.js';
import { Targets } from './targets.js';
import { planLevel, scoreClutter } from './levels.js';
import { generateFallbackTown } from './fallback.js';
import { Sleigh } from './flight.js';
import { PresentSystem, Effects } from './presents.js';
import { setupSky, Snow } from './sky.js';
import { SleighView } from './sleigh.js';
import { Hud } from './hud.js';
import { Adventure } from './adventure.js';
import { Feed } from './feed.js';
import { InputManager } from './input/manager.js';
import { KeyboardSource } from './input/keyboard.js';
import { TouchSource } from './input/touch.js';
import { GamepadSource } from './input/gamepad.js';

const $ = (s) => document.querySelector(s);
const G = CONFIG.game;

// ---------- settings ----------
const SETTINGS_KEY = 'deck-the-halls.settings';
const settings = {
  invertPitch: false, assist: true, best: 0, bestRun: 0, bestRunPilot: 0, level: 1, town: 'helsinki',
  difficulty: 'cadet', house: 1, v: 2,
};
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  // Before v2, "kid" meant the gentle simulator, which is now called Cadet.
  if (!saved.v && saved.difficulty === 'kid') saved.difficulty = 'cadet';
  Object.assign(settings, saved, { v: 2 });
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
const feed = new Feed(scene);

const input = new InputManager({ throttle: CONFIG.flight.startThrottle, invertPitch: settings.invertPitch });
input.addSource(new KeyboardSource());
const touch = input.addSource(new TouchSource($('#touch-controls')));
input.addSource(new GamepadSource());

const sleigh = new Sleigh(CONFIG.flight);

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
// One town is loaded at a time; switching levels between towns rebuilds it.
let terrain, city, targets, terrainMesh, presents;
let world = null; // { loc, spawn, boundary }
let worldSource = '';
let loading = null;
const surfaceAt = (x, z) => Math.max(terrain.heightAt(x, z), city.roofAt(x, z));

function status(text) {
  $('#status').textContent = text;
}

async function loadBuildings(loc) {
  try {
    const r = await fetch(`${dataDir(loc)}/buildings.json`, { cache: 'no-cache' });
    if (r.ok) {
      const s = await r.json();
      if (s.buildings?.length) return { list: s.buildings, source: `OpenStreetMap snapshot ${String(s.generated).slice(0, 10)}` };
    }
  } catch (e) {
    console.warn('snapshot unavailable', e);
  }
  status(`Fetching ${loc.name} buildings from OpenStreetMap…`);
  try {
    const list = await fetchOverpassAny(bboxAround(loc.radius), {
      onError: (url, e) => console.warn(`Overpass ${url}: ${e.message}`),
    });
    if (list.length) return { list, source: 'OpenStreetMap (live Overpass)' };
  } catch (e) {
    console.warn('Overpass unavailable', e);
  }
  return { list: generateFallbackTown(), source: 'Stand-in town (OpenStreetMap unavailable)', fallback: true };
}

function disposeTree(obj) {
  if (!obj) return;
  scene.remove(obj);
  obj.traverse((o) => {
    o.geometry?.dispose();
    for (const m of [o.material].flat()) {
      if (!m) continue;
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      m.dispose();
    }
  });
}

// Start high enough to clear everything in the first stretch of flight.
function findSpawn(loc) {
  const h = (loc.spawn.heading * Math.PI) / 180;
  const fx = Math.sin(h), fz = -Math.cos(h);
  let top = 0;
  for (let d = -200; d <= 1600; d += 50) {
    for (let s = -300; s <= 300; s += 100) {
      top = Math.max(top, surfaceAt(loc.spawn.x + fx * d - fz * s, loc.spawn.z + fz * d + fx * s));
    }
  }
  return { x: loc.spawn.x, z: loc.spawn.z, heading: loc.spawn.heading, y: top + 180 };
}

function loadWorld(loc) {
  if (world?.loc === loc) return Promise.resolve();
  if (loading?.loc === loc) return loading.promise;
  feed.clear();
  const promise = (async () => {
    status(`Flying to ${loc.name}…`);
    $('#btn-start').disabled = true;
    setOrigin(loc.origin);
    const t = new Terrain();
    const [, b] = await Promise.all([
      t.load(loc.terrain, dataDir(loc)).catch((e) => console.warn('terrain failed', e)),
      loadBuildings(loc),
    ]);
    status(`Building ${loc.name}…`);
    await new Promise((r) => setTimeout(r, 30)); // let the status paint

    disposeTree(terrainMesh);
    disposeTree(city?.group);
    disposeTree(targets?.group);
    presents?.clear();
    terrain = t;
    terrainMesh = terrain.buildMesh(loc.terrain);
    scene.add(terrainMesh);
    city = buildCity(b.list, terrain);
    scene.add(city.group);
    targets = new Targets(city.records, { max: G.maxTargets, spacing: G.targetSpacing });
    scene.add(targets.group);
    scoreClutter(targets, city.records, terrain);
    presents ??= new PresentSystem(scene, { onHit, onMiss, surfaceAt });
    world = { loc, spawn: findSpawn(loc), boundary: loc.terrain.extent * 0.85 };
    sleigh.reset(world.spawn);

    const tiles = terrain.loadedTiles
      ? `${terrain.loadedTiles} terrain tiles${terrain.localTiles === terrain.loadedTiles ? '' : ` (${terrain.loadedTiles - terrain.localTiles} remote)`}`
      : 'flat terrain (tiles unavailable)';
    worldSource = `${loc.name}: ${b.source} · ${city.records.length} buildings · ${targets.list.length} chimneys · ${tiles}`;
    console.info(worldSource);
    $('#credits').textContent = `${b.fallback ? '' : `Map data ${OSM_ATTRIBUTION}. `}${TERRAIN_ATTRIBUTION}.`;
    status(worldSource);
    $('#btn-start').disabled = false;
  })();
  loading = { loc, promise };
  return promise.finally(() => {
    if (loading?.promise === promise) loading = null;
  });
}

// ---------- game state ----------
// Two modes: 'levels' (Santa's missed presents, against the clock) and
// 'free' (every chimney, no clock, the original game).
const game = {
  state: 'loading', // loading | menu | briefing | playing | paused | over
  mode: 'levels',
  level: 1, plan: null, timeLeft: 0, levelStartScore: 0,
  score: 0, presents: G.presents, delivered: 0, streak: 0, fired: 0,
  cooldown: 0, time: 0, invuln: 0, endTimer: -1, endReason: '', crashLog: [],
};
const multiplier = () => Math.min(5, 1 + Math.floor(game.streak / 3));

// Simulator difficulties. Cadet keeps it fair for young pilots; Pilot is for
// people who've flown sims. (Kid is the house adventure, js/adventure.js.)
const DIFFICULTY = {
  cadet: {
    name: 'Cadet', slack: [1.9, 1.35], crashTime: 8, spare: (n) => Math.max(3, Math.ceil(n / 2)),
    feed: { radius: 30, clearance: 45, tank: 100, refill: 0.6, regrow: 25 },
    lock: CONFIG.lock, startManual: false,
  },
  pilot: {
    name: 'Pilot', slack: [1.15, 0.9], crashTime: 15, spare: () => 2,
    feed: { radius: 16, clearance: 20, tank: 65, refill: 0.45, regrow: 30 },
    lock: { ...CONFIG.lock, cone: 4.5 * DEG, keepCone: 9 * DEG, acquireTime: 0.5, assistConeBonus: 1 * DEG },
    startManual: true, closeDrops: true,
  },
};
const diff = () => DIFFICULTY[settings.difficulty] || DIFFICULTY.cadet;
const kidMode = () => settings.difficulty === 'kid';
// The lock rules for this moment: a Pilot level adds its close-drop limits.
function lockCfg() {
  if (game.mode !== 'levels') return CONFIG.lock;
  const p = game.plan;
  if (!p?.closeDrops) return diff().lock;
  return { ...diff().lock, range: p.drop.range, maxAbove: p.drop.height };
}
const pilotMode = () => settings.difficulty === 'pilot';
const townFor = (level) => locationForLevel(level, { pilot: pilotMode() });
const bestKey = () => (settings.difficulty === 'pilot' ? 'bestRunPilot' : 'bestRun');

// Reset the round. `active` limits which chimneys are open (a level's list).
function resetRound(active, presentsInSack) {
  Object.assign(game, {
    presents: presentsInSack, delivered: 0, streak: 0, fired: 0,
    cooldown: 0, invuln: 1, endTimer: -1, endReason: '', lastWarn: 0, crashLog: [],
  });
  targets.reset(active);
  presents.clear();
  // Reindeer food rings along the level's route (not in free flight).
  if (game.mode === 'levels' && game.plan) feed.setup(world.spawn, game.plan.order, surfaceAt, diff().feed);
  else feed.clear();
  sleigh.maxThrottle = 1;
  sleigh.reset(world.spawn);
  sleigh.assist = game.mode === 'levels' && diff().startManual ? false : settings.assist;
  input.setThrottle(CONFIG.flight.startThrottle);
  touch.setAssist(sleigh.assist);
  hud.messages.length = 0;
  hud.measure();
}

function setWeather(spec) {
  sky.setFog(spec ? spec.fog : world?.loc.fog);
  sky.setDawn(0);
  snow.fall = spec ? spec.snow : 1;
}

// Show the level briefing; the clock starts when the player presses Go.
// Loads the level's town first if the sleigh is somewhere else.
async function briefLevel(level, { freshRun = false } = {}) {
  const loc = townFor(level);
  if (world?.loc !== loc) {
    game.state = 'loading';
    showOverlay({ title: `Flying to ${loc.name}…`, sub: loc.country });
    await loadWorld(loc);
  }
  if (freshRun) game.score = 0;
  game.mode = 'levels';
  game.level = level;
  game.levelStartScore = game.score;
  settings.town = loc.id;
  saveSettings();
  game.plan = planLevel(level, targets, world.spawn, { loc, slack: diff().slack, closeDrops: !!diff().closeDrops });
  const n = game.plan.targets.length;
  game.timeLeft = game.plan.time;
  resetRound(game.plan.targets, n + diff().spare(n));
  setWeather(game.plan);
  game.state = 'briefing';
  const arriving = level === firstLevelOf(loc);
  let extra = level % 3 === 0 ? ' Some chimneys are tucked away where they are hard to reach.' : '';
  extra += ' Keep the reindeer fed: fly through the glowing carrot rings 🥕 on the way, or they tire and the sleigh slows right down.';
  if (game.plan.closeDrops) extra += ` Close drops: presents lock within ${game.plan.drop.range} m, and only from ${game.plan.drop.height} m or less above the roof.`;
  showOverlay({
    title: arriving ? `${loc.name}, ${loc.country}` : `Level ${level}`,
    sub: `${arriving ? `Level ${level} · ` : ''}Santa missed ${n} present${n === 1 ? '' : 's'}!`,
    body: `${arriving ? `${loc.blurb} ` : ''}Deliver them before sunrise: you have ${clockText(game.timeLeft)}.${extra} Follow the gold arrow to the next chimney. ${game.presents} presents in the sack.`,
    primary: ['Go!', startPlaying],
    secondary: ['Menu', showMenu],
  });
}

function startPlaying() {
  game.state = 'playing';
  showOverlay(null);
  requestImmersive();
  if (game.mode === 'levels') {
    hud.flash(`LEVEL ${game.level}: ${game.plan.targets.length} chimneys before sunrise`, { time: 3.5, color: '#ffc93c' });
  } else {
    hud.flash('Merry Christmas Eve! Lock a chimney and fire', { time: 3.5, color: '#ffc93c' });
  }
}

async function startFreeFlight(loc = world.loc) {
  if (world?.loc !== loc) {
    game.state = 'loading';
    showOverlay({ title: `Flying to ${loc.name}…`, sub: loc.country });
    await loadWorld(loc);
  }
  game.mode = 'free';
  game.score = 0;
  game.plan = null;
  resetRound(null, G.presents);
  setWeather(null);
  startPlaying();
}

// Kept for the console and the smoke test: starts a fresh run at level 1.
async function newGame() {
  await briefLevel(1, { freshRun: true });
  startPlaying();
}

const clockText = (s) => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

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
  const left = targets.remaining;
  if (game.mode === 'levels' && left > 0) hud.flash(`${left} to go`, { color: '#ffc93c', size: 0.75 });
  else hud.flash(target.label, { color: 'rgba(125,255,178,0.7)', size: 0.75 });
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
  game.streak = 0;
  if (game.mode === 'levels') {
    // Against the clock a crash costs time, not presents.
    game.timeLeft = Math.max(0, game.timeLeft - diff().crashTime);
    hud.flash(`CRASH! −${diff().crashTime} s`, { color: '#ff5a4f', time: 2.5, size: 1.3 });
  } else {
    const lost = Math.min(G.crashPenalty, game.presents);
    game.presents -= lost;
    hud.flash(`CRASH! −${lost} 🎁`, { color: '#ff5a4f', time: 2.5, size: 1.3 });
  }
  const y = surfaceAt(sleigh.pos.x, sleigh.pos.z) + 150;
  sleigh.reset({ x: sleigh.pos.x, y, z: sleigh.pos.z, heading: sleigh.heading }, CONFIG.flight.startSpeed);
  feed.jump();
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

// Reindeer energy: drains as they fly; a carrot ring tops it up.
function updateFeed(dt) {
  if (!feed.enabled) return;
  const before = feed.energy;
  const ring = feed.update(dt, sleigh.pos, input.controls.throttle, game.time);
  if (ring) {
    game.score += 25;
    effects.burst(ring.pos, { color: 0xff9a3c, count: 50, speed: 8, life: 1.0, size: 1.5 });
    effects.burst(ring.pos, { color: 0x6dff7a, count: 30, speed: 6, life: 0.9, size: 1.2 });
    hud.flash('🥕 REINDEER FED +25', { color: '#ff9a3c', time: 1.5 });
  }
  if (before >= 0.25 && feed.energy < 0.25) hud.flash('REINDEER HUNGRY! FLY THROUGH A CARROT RING', { color: '#ff9a3c', time: 3 });
  if (before > 0 && feed.energy <= 0) hud.flash('REINDEER TIRED: THE SLEIGH IS SLOWING', { color: '#ff5a4f', time: 3 });
  sleigh.maxThrottle = feed.tired ? 0.3 : 1;
}

function step(dt) {
  game.time += dt;
  game.cooldown = Math.max(0, game.cooldown - dt);
  game.invuln = Math.max(0, game.invuln - dt);

  if (input.actions.assist) toggleAssist();
  sleigh.update(dt, input.controls, surfaceAt);

  updateFeed(dt);
  const lock = targets.updateLock(dt, sleigh.pos, sleigh.fwd, lockCfg(), sleigh.assist);
  touch.setFireReady(lock.locked);
  if (input.actions.fire) fire();
  presents.update(dt);

  if (game.invuln <= 0) {
    const p = sleigh.pos;
    if (p.y < terrain.heightAt(p.x, p.z) + 1.5 || city.buildingAt(p.x, p.y, p.z)) crash();
  }

  if (game.mode === 'levels' && game.endTimer < 0) {
    game.timeLeft = Math.max(0, game.timeLeft - dt);
    sky.setDawn(1 - game.timeLeft / game.plan.time);
    const t = Math.ceil(game.timeLeft);
    if (t !== game.lastWarn && (t === 30 || t === 10)) {
      game.lastWarn = t;
      hud.flash(`${t} SECONDS TO SUNRISE!`, { color: '#ff5a4f', time: 2 });
    }
  }

  if (game.endTimer < 0) {
    const sackEmpty = game.presents <= 0 && presents.inFlight === 0;
    if (targets.remaining === 0) game.endReason = 'done';
    else if (game.mode === 'levels' && game.timeLeft <= 0) game.endReason = 'sunrise';
    else if (sackEmpty) game.endReason = 'sack';
    if (game.endReason) game.endTimer = game.endReason === 'sunrise' ? 0.6 : 1.5;
  }
  if (game.endTimer >= 0) {
    game.endTimer -= dt;
    if (game.endTimer < 0) gameOver();
  }
}

function gameOver() {
  game.state = 'over';
  if (game.mode === 'free') return freeFlightOver();
  const L = game.level;
  const n = game.plan.targets.length;
  if (game.endReason === 'done') {
    const secs = Math.ceil(game.timeLeft);
    const bonus = secs * 20 + game.presents * 25;
    game.score += bonus;
    settings.level = Math.max(settings.level || 1, L + 1);
    const k = bestKey();
    const newBest = game.score > (settings[k] || 0);
    settings[k] = Math.max(settings[k] || 0, game.score);
    saveSettings();
    const nextLoc = townFor(L + 1);
    const moving = nextLoc !== world.loc;
    showOverlay({
      title: `Level ${L} complete!`,
      sub: `Score ${game.score}${newBest ? ' · new best!' : ` · best ${settings[k]}`}`,
      body: `All ${n} presents delivered with ${clockText(game.timeLeft)} to spare. Bonus +${bonus} (${secs} s × 20, ${game.presents} spare presents × 25).${moving ? ` Next stop: ${nextLoc.name}! ${nextLoc.name} is unlocked on the menu.` : ''}`,
      primary: [moving ? `Fly to ${nextLoc.name}` : `Level ${L + 1}`, () => briefLevel(L + 1)],
      secondary: ['Menu', showMenu],
    });
  } else {
    settings[bestKey()] = Math.max(settings[bestKey()] || 0, game.score);
    saveSettings();
    showOverlay({
      title: game.endReason === 'sunrise' ? 'The sun came up!' : 'The sack is empty',
      sub: `Delivered ${game.delivered} of ${n} on level ${L}`,
      body: game.endReason === 'sunrise'
        ? 'Santa has to be home by sunrise. Try a shorter route, or more throttle between chimneys.'
        : 'Only fire when the reticle turns red and locks on.',
      primary: [`Try level ${L} again`, () => {
        game.score = game.levelStartScore;
        briefLevel(L);
      }],
      secondary: ['Menu', showMenu],
    });
  }
}

function freeFlightOver() {
  const best = Math.max(settings.best || 0, game.score);
  const newBest = game.score > (settings.best || 0);
  settings.best = best;
  saveSettings();
  const acc = game.fired ? Math.round((game.delivered / game.fired) * 100) : 0;
  showOverlay({
    title: game.endReason === 'done' ? 'Every chimney delivered!' : 'The sack is empty',
    sub: `Score ${game.score}${newBest ? ' · new best!' : ` · best ${best}`}`,
    body: `Delivered ${game.delivered} of ${targets.activeCount} · accuracy ${acc}%`,
    primary: ['Play again', () => startFreeFlight()],
    secondary: ['Menu', showMenu],
  });
}

// ---------- kid mode: house visits ----------
const adventure = new Adventure({
  scene, camera, sky, sleighView, input, touch,
  getWorld: () => ({ targets, surfaceAt, terrain, city }),
  onHouseDone: houseDone,
});

function setKidControls(on) {
  document.body.classList.toggle('kid-mode', on);
  $('#btn-fire').textContent = on ? 'THROW' : 'FIRE';
}

function leaveKid() {
  if (adventure.phase === 'idle') return;
  adventure.clearHouse();
  adventure.phase = 'idle';
  sleighView.group.visible = true;
  camera.near = 0.3;
  camera.updateProjectionMatrix();
  setKidControls(false);
}

async function briefHouse(house) {
  const loc = locationForLevel(house);
  leaveKid();
  feed.clear();
  if (world?.loc !== loc) {
    game.state = 'loading';
    showOverlay({ title: `Flying to ${loc.name}…`, sub: loc.country });
    await loadWorld(loc);
  }
  game.mode = 'kid';
  game.house = house;
  targets.reset([]);
  setWeather(null);
  sleigh.reset(world.spawn);
  game.state = 'briefing';
  showOverlay({
    title: `House ${house}`,
    sub: `${loc.name} · Santa's sleigh flies itself`,
    body: 'The reindeer land on the roof. Walk to the glowing chimney to go inside, throw a present into every glowing stocking, then walk into the glowing fireplace to get back to the sleigh.',
    primary: ['Go!', () => startHouse(house, null)],
    secondary: ['Menu', showMenu],
  });
}

function startHouse(house, fromRoof) {
  game.mode = 'kid';
  game.house = house;
  adventure.start(house, fromRoof || world.spawn, { fromRoof: !!fromRoof });
  game.state = 'playing';
  setKidControls(true);
  showOverlay(null);
  requestImmersive();
}

function houseDone({ house, thrown, targets: n }) {
  game.state = 'over';
  settings.house = Math.max(settings.house || 1, house + 1);
  saveSettings();
  const next = house + 1;
  const nextLoc = locationForLevel(next);
  const moving = nextLoc !== world.loc;
  const stars = thrown <= n + 1 ? 3 : thrown <= n * 2 ? 2 : 1;
  showOverlay({
    title: `House ${house} done!`,
    sub: '⭐'.repeat(stars) + '☆'.repeat(3 - stars),
    body: `You filled all ${n} stockings${thrown > n ? ` (${thrown} throws)` : ' without missing once'}. ${moving ? `Next stop: ${nextLoc.name}!` : 'The reindeer are ready for the next house.'}`,
    primary: [moving ? `Fly to ${nextLoc.name}` : 'Next house', () => (moving ? briefHouse(next) : startHouse(next, adventure.takeoffPoint()))],
    secondary: ['Menu', showMenu],
  });
}

// ---------- overlay / menus ----------
// Buttons are [label, action]; #btn-start is always the primary one.
const buttonActions = new Map();
function setButton(sel, spec) {
  const b = $(sel);
  b.hidden = !spec;
  if (spec) {
    b.textContent = spec[0];
    buttonActions.set(sel, spec[1]);
  }
}

function showOverlay(opts) {
  const ov = $('#overlay');
  if (!opts) {
    ov.hidden = true;
    return;
  }
  ov.hidden = false;
  // Only the menus show options, help and credits; other screens stay short enough for a phone.
  ov.classList.toggle('compact', !opts.full);
  ov.querySelector('.panel').scrollTop = 0;
  $('#towns').hidden = true;
  $('#ov-title').textContent = opts.title;
  $('#ov-sub').textContent = opts.sub || '';
  $('#ov-body').textContent = opts.body || '';
  setButton('#btn-start', opts.primary);
  setButton('#btn-restart', opts.secondary);
  setButton('#btn-free', opts.tertiary);
}

const unlocked = (loc) => (!loc.pilotOnly || pilotMode()) && firstLevelOf(loc) <= (settings.level || 1);

// The level to play in a town: where you got to, if that's in this town.
function levelInTown(loc) {
  const reached = settings.level || 1;
  return townFor(reached) === loc ? reached : firstLevelOf(loc);
}

function renderTowns(selected) {
  const box = $('#towns');
  box.replaceChildren();
  for (const loc of LOCATIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    const open = unlocked(loc);
    b.disabled = !open;
    b.className = loc === selected ? 'selected' : '';
    b.dataset.town = loc.id;
    const why = loc.pilotOnly && !pilotMode() ? 'Pilot only' : `reach level ${firstLevelOf(loc)}`;
    b.innerHTML = `<b>${open ? '' : '🔒 '}${loc.name}</b><small>${open ? `levels ${firstLevelOf(loc)}+` : why}</small>`;
    b.addEventListener('click', () => {
      settings.town = loc.id;
      saveSettings();
      showMenu();
    });
    box.append(b);
  }
  box.hidden = false;
}

function showKidMenu() {
  const h = settings.house || 1;
  showOverlay({
    full: true,
    title: 'Deck the Halls',
    sub: h > 1 ? `Santa's house visits · next is house ${h}` : "Santa's house visits",
    body: "The sleigh flies itself! Land on a roof, find the glowing chimney, fill every glowing stocking inside, then find the fireplace to get back. Each house is bigger than the last.",
    primary: [`Visit house ${h}`, () => briefHouse(h)],
    secondary: h > 1 ? ['House 1', () => briefHouse(1)] : null,
  });
}

function showMenu() {
  game.state = 'menu';
  presents?.clear();
  feed.clear();
  leaveKid();
  setWeather(null);
  if (kidMode()) return showKidMenu();
  let loc = locationById(settings.town);
  if (!unlocked(loc)) loc = LOCATIONS[0];
  const lvl = levelInTown(loc);
  const first = firstLevelOf(loc);
  const best = settings[bestKey()];
  showOverlay({
    full: true,
    title: 'Deck the Halls',
    sub: best ? `${diff().name} best score ${best} · reached level ${settings.level || 1}` : 'Christmas Eve, from Helsinki to the Alps',
    body: `Santa missed some presents! Fly the sleigh and deliver them before sunrise. Every three levels you fly to a new town, from flat Helsinki to the hills of Bergen and the mountains of Innsbruck.${pilotMode() ? ' Pilots go on to the cliffs of Lauterbrunnen, where every drop is a dive.' : ''}`,
    primary: [`Play level ${lvl}${lvl === first ? '' : ` in ${loc.name}`}`, () => briefLevel(lvl, { freshRun: true })],
    secondary: lvl !== first ? [`Level ${first}`, () => briefLevel(first, { freshRun: true })] : null,
    tertiary: [`Free flight: ${loc.name}`, () => startFreeFlight(loc)],
  });
  renderTowns(loc);
}

function pause() {
  if (game.state !== 'playing') return;
  game.state = 'paused';
  if (game.mode === 'kid') {
    return showOverlay({
      full: true,
      title: 'Paused',
      sub: `House ${game.house}`,
      primary: ['Resume', resume],
      secondary: ['Start the house again', () => briefHouse(game.house)],
      tertiary: ['Menu', showMenu],
    });
  }
  const clock = game.mode === 'levels' ? ` · ☀ ${clockText(game.timeLeft)}` : '';
  showOverlay({
    full: true,
    title: 'Paused',
    sub: `Score ${game.score} · 🎁 ${game.presents}${clock}`,
    primary: ['Resume', resume],
    secondary: [game.mode === 'levels' ? 'Restart level' : 'Restart', () => {
      if (game.mode === 'levels') {
        game.score = game.levelStartScore;
        briefLevel(game.level);
      } else startFreeFlight();
    }],
    tertiary: ['Menu', showMenu],
  });
}

function resume() {
  game.state = 'playing';
  showOverlay(null);
}

for (const sel of ['#btn-start', '#btn-restart', '#btn-free']) {
  $(sel).addEventListener('click', () => buttonActions.get(sel)?.());
}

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

for (const r of document.querySelectorAll('input[name="difficulty"]')) {
  r.checked = r.value === (settings.difficulty || 'kid');
  r.addEventListener('change', () => {
    settings.difficulty = r.value;
    saveSettings();
    if (game.state === 'menu') showMenu();
    else if (game.state === 'briefing' && game.mode === 'levels' && !kidMode()) briefLevel(game.level); // re-time the level
    else if (game.state === 'briefing') showMenu(); // switched between the adventure and the simulator
  });
}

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
  const kid = game.mode === 'kid' && adventure.phase !== 'idle';
  if (game.state === 'playing') {
    if (kid) adventure.update(dt, clock);
    else step(dt);
  }

  if (!kid) {
    camera.position.copy(sleigh.pos);
    camera.quaternion.copy(sleigh.quat);
  }
  camera.updateMatrixWorld();
  sky.update(camera.position);
  snow.update(dt, camera.position);
  sleighView.update(clock, kid ? adventure.flySpeed || 50 : sleigh.speed);
  effects.update(dt);
  if (targets) targets.updateBeacons(camera.position, clock);
  if (feed.enabled) feed.animate(game.time);
  renderer.render(kid ? adventure.activeScene : scene, camera);

  if (kid) {
    hud.drawKid(adventure.hudState(), game.state === 'playing' ? dt : 0);
  } else if (targets && (game.state === 'playing' || game.state === 'paused')) {
    const p = sleigh.pos;
    hud.draw(
      {
        camera, sleigh, targets,
        lock: targets.lock,
        nearest: targets.nearestOpen(p),
        agl: p.y - surfaceAt(p.x, p.z),
        outOfBounds: Math.hypot(p.x, p.z) > world.boundary,
        score: game.score,
        presents: game.presents,
        delivered: game.delivered,
        totalTargets: targets.activeCount,
        multiplier: multiplier(),
        level: game.mode === 'levels' ? game.level : 0,
        timeLeft: game.mode === 'levels' ? game.timeLeft : null,
        feed: feed.enabled ? {
          energy: feed.energy, hungry: feed.hungry, tired: feed.tired,
          rings: feed.rings.map((r) => ({ pos: r.pos, ready: feed.ready(r, game.time) })),
          nearest: feed.nearestReady(p, game.time),
        } : null,
      },
      game.state === 'playing' ? dt : 0,
    );
  } else {
    hud.ctx.clearRect(0, 0, hud.w, hud.h);
  }
}
requestAnimationFrame(frame);

loadWorld(unlocked(locationById(settings.town)) ? locationById(settings.town) : LOCATIONS[0])
  .then(showMenu)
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
window.__deck = { feed, game, sleigh, input, offline, hud, get targets() { return targets; }, get city() { return city; }, get worldSource() { return worldSource; }, fire, newGame, briefLevel, startPlaying, startFreeFlight, showMenu, planLevel: (l) => planLevel(l, targets, world.spawn, { loc: world.loc, slack: diff().slack, closeDrops: !!diff().closeDrops }), lockCfg, get world() { return world; }, settings, loadWorld, LOCATIONS, adventure, briefHouse, startHouse };
