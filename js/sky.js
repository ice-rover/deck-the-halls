// Night sky: fog, moonlight, stars, moon and falling snow around the camera.

import * as THREE from 'three';
import { mulberry32 } from './util.js';

const NIGHT = 0x0b1630;

export function setupSky(scene) {
  scene.background = new THREE.Color(NIGHT);
  scene.fog = new THREE.FogExp2(NIGHT, 0.00032);

  scene.add(new THREE.HemisphereLight(0x5a78c0, 0x1a1a2a, 1.1));
  const moonLight = new THREE.DirectionalLight(0xaec2ff, 0.9);
  moonLight.position.set(-0.4, 0.6, -0.7).multiplyScalar(1000);
  scene.add(moonLight);

  const rng = mulberry32(1224);
  const N = 2500;
  const p = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = rng() * 2 - 1;
    const th = rng() * Math.PI * 2;
    const y = Math.abs(u) * 0.95 + 0.05; // upper hemisphere only
    const r = Math.sqrt(1 - y * y);
    p.set([Math.cos(th) * r * 15000, y * 15000, Math.sin(th) * r * 15000], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }),
  );
  scene.add(stars);

  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(420, 48),
    new THREE.MeshBasicMaterial({ color: 0xfff6d8, fog: false }),
  );
  moon.position.copy(moonLight.position).normalize().multiplyScalar(14000);
  moon.lookAt(0, 0, 0);
  scene.add(moon);

  // Sky dome follows the camera so it never clips at the far plane.
  const dome = new THREE.Group();
  dome.add(stars, moon);
  scene.add(dome);

  return {
    update(camPos) {
      dome.position.copy(camPos);
    },
  };
}

export class Snow {
  constructor(scene, { count = 2500, size = 220 } = {}) {
    this.size = size;
    const p = new Float32Array(count * 3);
    for (let i = 0; i < p.length; i++) p[i] = (Math.random() - 0.5) * size;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.points = new THREE.Points(
      this.geo,
      new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.points.frustumCulled = false;
    this.phase = Math.random() * 100;
    scene.add(this.points);
  }

  update(dt, camPos) {
    this.phase += dt;
    const a = this.geo.attributes.position.array;
    const s = this.size;
    const h = s / 2;
    const wind = Math.sin(this.phase * 0.3) * 1.5;
    for (let i = 0; i < a.length; i += 3) {
      a[i] += wind * dt;
      a[i + 1] -= 2.2 * dt;
      // Wrap into a box centred on the camera.
      a[i] = camPos.x + ((((a[i] - camPos.x + h) % s) + s) % s) - h;
      a[i + 1] = camPos.y + ((((a[i + 1] - camPos.y + h) % s) + s) % s) - h;
      a[i + 2] = camPos.z + ((((a[i + 2] - camPos.z + h) % s) + s) % s) - h;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}
