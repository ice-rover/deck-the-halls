// Kid mode: the inside of a house, made up per house number. Rooms on a grid,
// joined by doorways; glowing stockings (the targets) on the walls; a Christmas tree where Santa
// arrives and a fireplace (the way back up) in the farthest room.

import * as THREE from 'three';
import { mulberry32 } from './util.js';

const C = 7; // room size, metres
const H = 3; // wall height
const T = 0.2; // wall thickness
const DOOR = 1.5; // doorway width
const DOOR_H = 2.3;
const SLOT = 1.25; // target positions: this far either side of a wall's centre

const WALLPAPER = [0xb5543c, 0x3d7a5a, 0x3e5f8a, 0xc9a25a, 0x7a4a7a, 0x2f6f73, 0xa8643a, 0x5a6e3a, 0x8a3a4a];
const DIRS = [
  { dx: 1, dz: 0, name: 'e' },
  { dx: -1, dz: 0, name: 'w' },
  { dx: 0, dz: 1, name: 's' },
  { dx: 0, dz: -1, name: 'n' },
];

// How a house grows harder: more rooms, more targets, more furniture in the way.
export function houseSpec(house) {
  const h = Math.max(1, house);
  return {
    rooms: Math.min(h, 9),
    targets: Math.min(2 + h, 12),
    clutter: Math.min(0.35 + h * 0.07, 0.85), // chance of furniture in each corner
    middle: h >= 4, // coffee tables in the middle of rooms
    loops: h >= 5 ? 0.3 : 0, // extra doorways
  };
}

// Soft round glow for the stockings (drawn once, shared).
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const STOCKING_COLORS = [0xd62828, 0x2a9d4b, 0xc81d5a, 0x1f7a8c];
const GLOW_WAITING = 0xffd23f; // gold: still needs a present
const GLOW_FULL = 0x7dffa0; // green: filled

export function buildInterior(house) {
  const spec = houseSpec(house);
  const rng = mulberry32(7000 + house * 131);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1208);
  const disposables = [];
  const mat = (o) => {
    const m = new THREE.MeshLambertMaterial(o);
    disposables.push(m);
    return m;
  };
  const geo = (g) => (disposables.push(g), g);

  // ---------- layout: grow rooms from (0,0) ----------
  const key = (i, j) => `${i},${j}`;
  const rooms = [{ i: 0, j: 0, index: 0, color: WALLPAPER[0] }];
  const at = new Map([[key(0, 0), rooms[0]]]);
  const doors = new Set(); // "a|b" with a < b room indices
  const doorKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  while (rooms.length < spec.rooms) {
    const from = pick(rooms);
    const d = pick(DIRS);
    const k = key(from.i + d.dx, from.j + d.dz);
    if (at.has(k)) continue;
    const r = { i: from.i + d.dx, j: from.j + d.dz, index: rooms.length, color: WALLPAPER[rooms.length % WALLPAPER.length] };
    rooms.push(r);
    at.set(k, r);
    doors.add(doorKey(from.index, r.index));
  }
  if (spec.loops) {
    for (const r of rooms) {
      for (const d of DIRS) {
        const n = at.get(key(r.i + d.dx, r.j + d.dz));
        if (n && n.index > r.index && rng() < spec.loops) doors.add(doorKey(r.index, n.index));
      }
    }
  }
  const neighbours = (r) =>
    DIRS.map((d) => at.get(key(r.i + d.dx, r.j + d.dz))).filter((n) => n && doors.has(doorKey(r.index, n.index)));

  // Room distances from the arrival room; the fireplace goes in the farthest.
  const depth = new Map([[rooms[0], 0]]);
  const queue = [rooms[0]];
  while (queue.length) {
    const r = queue.shift();
    for (const n of neighbours(r)) if (!depth.has(n)) (depth.set(n, depth.get(r) + 1), queue.push(n));
  }
  let exitRoom;

  // ---------- geometry ----------
  const solids = []; // { minX, maxX, minZ, maxZ, wall }
  const addBox = (cx, cy, cz, sx, sy, sz, material, { solid = true, wall = false, parent = scene } = {}) => {
    const m = new THREE.Mesh(geo(new THREE.BoxGeometry(sx, sy, sz)), material);
    m.position.set(cx, cy, cz);
    parent.add(m);
    if (solid) solids.push({ minX: cx - sx / 2, maxX: cx + sx / 2, minZ: cz - sz / 2, maxZ: cz + sz / 2, wall });
    return m;
  };

  const floorMat = mat({ color: 0x8a5a34 });
  const ceilMat = mat({ color: 0xf3ead8 });
  const trimMat = mat({ color: 0xf6f0e2 });
  const windowMat = new THREE.MeshBasicMaterial({ color: 0x1b2d5a });
  const frameMat = mat({ color: 0xffffff });
  disposables.push(windowMat);
  const minI = Math.min(...rooms.map((r) => r.i)), maxI = Math.max(...rooms.map((r) => r.i));
  const minJ = Math.min(...rooms.map((r) => r.j)), maxJ = Math.max(...rooms.map((r) => r.j));

  // Wall slots: where targets, windows and the fireplace can go.
  const slots = []; // { room, x, z, nx, nz } point on the wall face, normal into the room
  const freeWalls = []; // walls with nothing in the middle (no doorway)

  for (const r of rooms) {
    const x0 = r.i * C, z0 = r.j * C, cx = x0 + C / 2, cz = z0 + C / 2;
    const wallMat = mat({ color: r.color });
    r.cx = cx;
    r.cz = cz;
    r.wallMat = wallMat;
    const floor = new THREE.Mesh(geo(new THREE.PlaneGeometry(C, C).rotateX(-Math.PI / 2)), floorMat);
    floor.position.set(cx, 0, cz);
    const ceil = new THREE.Mesh(geo(new THREE.PlaneGeometry(C, C).rotateX(Math.PI / 2)), ceilMat);
    ceil.position.set(cx, H, cz);
    scene.add(floor, ceil);
    // A rug in the middle.
    const rug = new THREE.Mesh(geo(new THREE.CircleGeometry(1.6, 32).rotateX(-Math.PI / 2)), mat({ color: pick([0x8b1e2b, 0x1e5a3b, 0x2b3f8b, 0x7a5a1e]) }));
    rug.position.set(cx, 0.01, cz);
    scene.add(rug);

    for (const d of DIRS) {
      const n = at.get(key(r.i + d.dx, r.j + d.dz));
      const door = n && doors.has(doorKey(r.index, n.index));
      // Wall centre line and orientation.
      const wx = cx + (d.dx * C) / 2, wz = cz + (d.dz * C) / 2;
      const alongX = d.dz !== 0; // wall runs along x
      const nx = -d.dx, nz = -d.dz; // normal pointing into this room
      // Shared walls are built once, by the lower-index room (or always on the outside).
      const build = !n || n.index > r.index;
      if (build) {
        const piece = (offset, len, y0, y1) => {
          const px = alongX ? wx + offset : wx;
          const pz = alongX ? wz : wz + offset;
          addBox(px, (y0 + y1) / 2, pz, alongX ? len : T, y1 - y0, alongX ? T : len, wallMat, { wall: true, solid: y0 < 2 });
        };
        if (door) {
          const side = (C - DOOR) / 2;
          piece(-(C / 2 - side / 2), side + T, 0, H);
          piece(C / 2 - side / 2, side + T, 0, H);
          piece(0, DOOR, DOOR_H, H);
        } else {
          piece(0, C + T, 0, H);
        }
      }
      // Skirting board on this room's side.
      if (!door) {
        const sx = alongX ? C : 0.04, sz = alongX ? 0.04 : C;
        addBox(wx + nx * (T / 2 + 0.02), 0.06, wz + nz * (T / 2 + 0.02), sx, 0.12, sz, trimMat, { solid: false });
      }
      const face = { x: wx + nx * (T / 2), z: wz + nz * (T / 2) };
      for (const s of [-SLOT, SLOT]) {
        slots.push({ room: r, x: face.x + (alongX ? s : 0), z: face.z + (alongX ? 0 : s), nx, nz });
      }
      if (!door && !n) freeWalls.push({ room: r, ...face, nx, nz, alongX, outside: true });
      else if (!door) freeWalls.push({ room: r, ...face, nx, nz, alongX, outside: false });
    }
  }

  // ---------- fireplace (the exit) ----------
  // In the farthest room that has a wall without a doorway (outside walls first).
  const byDepth = [...rooms].sort((a, b) => depth.get(b) - depth.get(a));
  let fpWall = null;
  for (const r of byDepth) {
    fpWall = freeWalls.find((w) => w.room === r && w.outside) || freeWalls.find((w) => w.room === r);
    if (fpWall) break;
  }
  exitRoom = fpWall.room;
  const brick = mat({ color: 0x8e3b2a });
  const fireplace = new THREE.Group();
  scene.add(fireplace);
  const fpOut = 0.35; // how far it sticks out
  const fx = fpWall.x + fpWall.nx * fpOut, fz = fpWall.z + fpWall.nz * fpOut;
  const fw = 1.9;
  const fpBox = (along, out, y, w, h, d, m) =>
    addBox(fpWall.x + fpWall.nx * out + (fpWall.alongX ? along : 0), y, fpWall.z + fpWall.nz * out + (fpWall.alongX ? 0 : along),
      fpWall.alongX ? w : d, h, fpWall.alongX ? d : w, m, { parent: fireplace });
  fpBox(-0.75, fpOut, 0.6, 0.4, 1.2, fpOut * 2, brick);
  fpBox(0.75, fpOut, 0.6, 0.4, 1.2, fpOut * 2, brick);
  fpBox(0, fpOut, 1.1, fw, 0.2, fpOut * 2, brick);
  fpBox(0, fpOut + 0.05, 1.27, fw + 0.3, 0.12, fpOut * 2 + 0.2, mat({ color: 0x5a3a1e })); // mantel
  const hearth = new THREE.Mesh(geo(new THREE.PlaneGeometry(1.1, 0.9)), new THREE.MeshBasicMaterial({ color: 0x120804 }));
  hearth.position.set(fpWall.x + fpWall.nx * 0.02, 0.5, fpWall.z + fpWall.nz * 0.02);
  hearth.lookAt(hearth.position.x + fpWall.nx, 0.5, hearth.position.z + fpWall.nz);
  scene.add(hearth);
  // Flames: a few flickering additive sprites.
  const flames = [];
  for (let k = 0; k < 4; k++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ color: k % 2 ? 0xff7a1a : 0xffc23a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    const off = (k - 1.5) * 0.22;
    sp.position.set(fpWall.x + fpWall.nx * 0.25 + (fpWall.alongX ? off : 0), 0.3, fpWall.z + fpWall.nz * 0.25 + (fpWall.alongX ? 0 : off));
    sp.userData.phase = k * 1.7;
    scene.add(sp);
    flames.push(sp);
    disposables.push(sp.material);
  }
  const fireLight = new THREE.PointLight(0xff9a40, 6, 9, 1.5);
  fireLight.position.set(fpWall.x + fpWall.nx * 1.2, 0.8, fpWall.z + fpWall.nz * 1.2);
  scene.add(fireLight);
  const exitPos = new THREE.Vector3(fpWall.x + fpWall.nx * 1.5, 1.1, fpWall.z + fpWall.nz * 1.5);

  // ---------- furniture ----------
  const wood = mat({ color: 0x6b4423 });
  const fabric = [mat({ color: 0x7a2a2a }), mat({ color: 0x2a4a6a }), mat({ color: 0x4a6a3a }), mat({ color: 0x8a6a3a })];
  const green = mat({ color: 0x1f6b3a });
  const furnish = (r, cornerX, cornerZ, sx, sz, kind) => {
    // (cornerX, cornerZ): +1/-1 which corner; item hugs both walls.
    const x = r.cx + cornerX * (C / 2 - T / 2 - sx / 2 - 0.05);
    const z = r.cz + cornerZ * (C / 2 - T / 2 - sz / 2 - 0.05);
    if (kind === 'sofa') {
      addBox(x, 0.25, z, sx, 0.5, sz, pick(fabric));
      addBox(x, 0.6, z + cornerZ * (sz / 2 - 0.15), sx, 0.7, 0.3, pick(fabric), { solid: false });
    } else if (kind === 'shelf') {
      addBox(x, 1.0, z, sx, 2.0, sz, wood);
      for (const y of [0.5, 1.0, 1.5]) addBox(x - cornerX * 0.01, y + 0.12, z - cornerZ * 0.05, sx * 0.85, 0.22, sz * 0.6, pick(fabric), { solid: false });
    } else if (kind === 'chair') {
      addBox(x, 0.3, z, sx, 0.6, sz, pick(fabric));
      addBox(x + cornerX * (sx / 2 - 0.12), 0.75, z, 0.24, 0.6, sz, pick(fabric), { solid: false });
    } else if (kind === 'plant') {
      addBox(x, 0.25, z, 0.5, 0.5, 0.5, mat({ color: 0xa0522d }));
      const p = new THREE.Mesh(geo(new THREE.SphereGeometry(0.5, 10, 8)), green);
      p.position.set(x, 0.9, z);
      scene.add(p);
    } else if (kind === 'gifts') {
      for (let k = 0; k < 3; k++) {
        const s = 0.35 + rng() * 0.25;
        addBox(x + (rng() - 0.5) * 0.4, s / 2 + (k === 2 ? 0.45 : 0), z + (rng() - 0.5) * 0.4, s, s, s, mat({ color: pick([0xd62828, 0x2a9d4b, 0x2b6cd6, 0xf2c14e]) }), { solid: k < 2 });
      }
    }
  };
  const KINDS = [
    ['sofa', 2.0, 0.9], ['shelf', 1.5, 0.45], ['chair', 0.95, 0.95], ['plant', 0.6, 0.6], ['gifts', 1.0, 1.0],
  ];
  // The Christmas tree stands in the arrival room.
  const tree = new THREE.Group();
  const tx = rooms[0].cx - (C / 2 - 1.3), tz = rooms[0].cz - (C / 2 - 1.3);
  for (let k = 0; k < 3; k++) {
    const cone = new THREE.Mesh(geo(new THREE.ConeGeometry(1.05 - k * 0.28, 1.0, 12)), green);
    cone.position.set(tx, 0.85 + k * 0.6, tz);
    tree.add(cone);
  }
  const star = new THREE.Mesh(geo(new THREE.OctahedronGeometry(0.18)), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
  star.position.set(tx, 2.55, tz);
  tree.add(star);
  const bulbs = [];
  for (let k = 0; k < 18; k++) {
    const a = k * 2.4, y = 0.5 + (k / 18) * 1.8, rad = 1.0 - (y - 0.4) * 0.42;
    const b = new THREE.Mesh(geo(new THREE.SphereGeometry(0.07, 6, 4)), new THREE.MeshBasicMaterial({ color: [0xff3b3b, 0xffd23f, 0x3bd1ff, 0x7dff6b][k % 4] }));
    b.position.set(tx + Math.cos(a) * rad, y, tz + Math.sin(a) * rad);
    b.userData.phase = k;
    tree.add(b);
    bulbs.push(b);
  }
  scene.add(tree);
  solids.push({ minX: tx - 0.9, maxX: tx + 0.9, minZ: tz - 0.9, maxZ: tz + 0.9 });
  const treeLight = new THREE.PointLight(0xffd9a0, 3, 7, 1.5);
  treeLight.position.set(tx + 1, 1.6, tz + 1);
  scene.add(treeLight);

  for (const r of rooms) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (r === rooms[0] && sx === -1 && sz === -1) continue; // tree corner
      // Keep the fireplace wall's corners clear.
      if (r === exitRoom && ((fpWall.alongX && sz === -fpWall.nz) || (!fpWall.alongX && sx === -fpWall.nx))) continue;
      if (rng() > spec.clutter) continue;
      const [kind, a, b] = pick(KINDS);
      // Long side along a random wall of the corner.
      const flip = rng() < 0.5;
      furnish(r, sx, sz, flip ? b : a, flip ? a : b, kind);
    }
    if (spec.middle && r !== rooms[0] && rng() < 0.6) {
      addBox(r.cx + (rng() - 0.5), 0.22, r.cz + (rng() - 0.5), 1.1, 0.44, 0.7, wood);
    }
  }

  // Windows on outside walls (night sky).
  for (const w of freeWalls) {
    if (!w.outside || w === fpWall) continue;
    const win = new THREE.Mesh(geo(new THREE.PlaneGeometry(1.3, 1.1)), windowMat);
    win.position.set(w.x + w.nx * 0.01, 1.65, w.z + w.nz * 0.01);
    win.lookAt(win.position.x + w.nx, 1.65, win.position.z + w.nz);
    const frame = new THREE.Mesh(geo(new THREE.PlaneGeometry(1.45, 1.25)), frameMat);
    frame.position.copy(win.position).addScaledVector(new THREE.Vector3(w.nx, 0, w.nz), -0.005);
    frame.quaternion.copy(win.quaternion);
    scene.add(frame, win);
  }

  // ---------- targets: glowing Christmas stockings on the walls ----------
  const glowTex = glowTexture();
  disposables.push(glowTex);
  const usable = slots.filter((s) => !(s.room === exitRoom && Math.hypot(s.x - fpWall.x, s.z - fpWall.z) < 1.6));
  for (let i = usable.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [usable[i], usable[j]] = [usable[j], usable[i]];
  }
  // One per room first (farthest rooms last), then fill.
  const chosen = [];
  for (const r of rooms) {
    const s = usable.find((u) => u.room === r && !chosen.includes(u));
    if (s && chosen.length < spec.targets) chosen.push(s);
  }
  for (const s of usable) if (chosen.length < spec.targets && !chosen.includes(s)) chosen.push(s);
  // Stocking parts, in local space: +z faces into the room, toes point +x.
  const legGeo = geo(new THREE.BoxGeometry(0.3, 0.5, 0.14));
  const footGeo = geo(new THREE.BoxGeometry(0.44, 0.2, 0.14));
  const cuffGeo = geo(new THREE.BoxGeometry(0.4, 0.15, 0.18));
  const toeGeo = geo(new THREE.BoxGeometry(0.13, 0.2, 0.15));
  const loopGeo = geo(new THREE.BoxGeometry(0.04, 0.12, 0.04));
  const white = mat({ color: 0xffffff, emissive: 0x444444 });
  const targets = chosen.map((s, i) => {
    const y = 1.3 + ((i * 0.37) % 0.45);
    const color = STOCKING_COLORS[i % STOCKING_COLORS.length];
    const knit = mat({ color, emissive: color, emissiveIntensity: 0.35 });
    const g = new THREE.Group();
    const leg = new THREE.Mesh(legGeo, knit);
    leg.position.set(0, 0.02, 0);
    const foot = new THREE.Mesh(footGeo, knit);
    foot.position.set(0.07, -0.29, 0);
    const toe = new THREE.Mesh(toeGeo, white);
    toe.position.set(0.355, -0.29, 0.005);
    const cuff = new THREE.Mesh(cuffGeo, white);
    cuff.position.set(0, 0.32, 0.01);
    const loop = new THREE.Mesh(loopGeo, white);
    loop.position.set(-0.14, 0.45, 0);
    // Glow behind the stocking, so it stands out from across the room.
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: GLOW_WAITING, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.position.set(0.03, 0, -0.06);
    glow.scale.set(1.25, 1.4, 1);
    disposables.push(glow.material);
    g.add(glow, leg, foot, toe, cuff, loop);
    if (i % 2) g.scale.x = -1; // every other one points its toes the other way
    g.position.set(s.x + s.nx * 0.09, y, s.z + s.nz * 0.09);
    g.lookAt(g.position.x + s.nx, y, g.position.z + s.nz);
    scene.add(g);
    const t = {
      mesh: g, glow, knit, phase: i * 1.3,
      pos: g.position.clone().add(new THREE.Vector3(s.nx * 0.12, 0, s.nz * 0.12)),
      giftPos: g.position.clone().add(new THREE.Vector3(s.nx * 0.1, 0.42, s.nz * 0.1)),
      room: s.room, hit: false,
    };
    // Filled: the glow turns green and stops pulsing.
    t.fill = () => {
      glow.material.color.set(GLOW_FULL);
      glow.material.opacity = 0.3; // much dimmer than the pulsing gold, so full ones fade back
      glow.scale.set(0.95, 1.1, 1);
      knit.emissiveIntensity = 0.2;
    };
    return t;
  });

  // ---------- light ----------
  scene.add(new THREE.HemisphereLight(0xfff1d6, 0x5a4030, 1.6));
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));

  // ---------- queries ----------
  const roomAt = (x, z) => at.get(key(Math.floor(x / C), Math.floor(z / C))) || null;
  const blocked = (x, z, r = 0.3, wallsOnly = false) => {
    for (const s of solids) {
      if (wallsOnly && !s.wall) continue;
      if (x > s.minX - r && x < s.maxX + r && z > s.minZ - r && z < s.maxZ + r) return true;
    }
    return !roomAt(x, z);
  };
  const lineClear = (ax, az, bx, bz) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      if (blocked(ax + (bx - ax) * t, az + (bz - az) * t, 0, true)) return false;
    }
    return true;
  };
  // Where to head for a goal: the goal itself in the same room, else the next doorway.
  const waypoint = (x, z, goal) => {
    const from = roomAt(x, z);
    const to = roomAt(goal.x, goal.z);
    if (!from || !to || from === to) return goal;
    const prev = new Map([[from, null]]);
    const q = [from];
    while (q.length) {
      const r = q.shift();
      if (r === to) break;
      for (const n of neighbours(r)) if (!prev.has(n)) (prev.set(n, r), q.push(n));
    }
    let step = to;
    while (prev.get(step) && prev.get(step) !== from) step = prev.get(step);
    return { x: (from.cx + step.cx) / 2, z: (from.cz + step.cz) / 2 };
  };

  const spawn = { x: rooms[0].cx + 0.8, z: rooms[0].cz + 0.8, yaw: Math.PI * 0.75 };

  return {
    scene, targets, exitPos, exitNormal: new THREE.Vector3(fpWall.nx, 0, fpWall.nz), spawn, rooms: rooms.length, spec,
    blocked, lineClear, waypoint, roomAt,
    bounds: { minX: minI * C, maxX: (maxI + 1) * C, minZ: minJ * C, maxZ: (maxJ + 1) * C },
    update(time) {
      for (const f of flames) {
        const k = 0.75 + Math.sin(time * 9 + f.userData.phase) * 0.15 + Math.sin(time * 23 + f.userData.phase) * 0.1;
        f.scale.set(0.45 * k, 0.75 * k, 1);
      }
      fireLight.intensity = 5 + Math.sin(time * 11) * 0.8 + Math.sin(time * 27) * 0.5;
      for (const b of bulbs) b.visible = Math.sin(time * 2 + b.userData.phase) > -0.6;
      // Waiting stockings pulse so they're easy to spot.
      for (const t of targets) {
        if (t.hit) continue;
        const p = 0.5 + 0.5 * Math.sin(time * 3.2 + t.phase);
        t.glow.material.opacity = 0.55 + 0.4 * p;
        t.glow.scale.set(1.15 + 0.25 * p, 1.3 + 0.28 * p, 1);
        t.knit.emissiveIntensity = 0.3 + 0.3 * p;
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
