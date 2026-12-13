// First-person placeholder art attached to the camera: sleigh dashboard rim
// and the reindeer team ahead. Swap for Blender models later.

import * as THREE from 'three';

const TEAM_Y = -5.4; // reindeer height relative to the eye

export function reindeer(lead) {
  const brown = new THREE.MeshLambertMaterial({ color: 0x6b4423, emissive: 0x1a0e06 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x3b2614, emissive: 0x0d0703 });
  const antlerMat = new THREE.MeshLambertMaterial({ color: 0xd8c8a8, emissive: 0x2a2418 });
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.65, 1.6), brown);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.6, 0.3), brown);
  neck.position.set(0, 0.45, -0.75);
  neck.rotation.x = -0.5;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.55), brown);
  head.position.set(0, 0.75, -1.0);
  g.add(body, neck, head);
  for (const side of [-1, 1]) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.05), antlerMat);
    a.position.set(0.12 * side, 1.1, -0.95);
    a.rotation.z = -0.5 * side;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.05, 0.05), antlerMat);
    b.position.set(0.25 * side, 1.25, -0.95);
    g.add(a, b);
  }
  const legs = [];
  for (const [x, z] of [[-0.2, -0.6], [0.2, -0.6], [-0.2, 0.6], [0.2, 0.6]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 0.12).translate(0, -0.3, 0), dark);
    leg.position.set(x, -0.3, z);
    g.add(leg);
    legs.push(leg);
  }
  if (lead) {
    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2020 }),
    );
    nose.position.set(0, 0.75, -1.3);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ color: 0xff3030, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    glow.scale.set(0.8, 0.8, 1);
    nose.add(glow);
    g.add(nose);
  }
  g.userData.legs = legs;
  return g;
}

export class SleighView {
  constructor(camera) {
    this.group = new THREE.Group();
    camera.add(this.group);

    // Dashboard rim along the bottom of the view.
    const red = new THREE.MeshLambertMaterial({ color: 0x5a0a12, emissive: 0x1a0205 });
    const gold = new THREE.MeshLambertMaterial({ color: 0xd4a537, emissive: 0x3a2a08 });
    // Only a thin strip peeks into view: the top sits just above the bottom edge.
    const dash = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 0.6), red);
    dash.position.set(0, -1.25, -1.6);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(9, 0.04, 0.05), gold);
    trim.position.set(0, -1.09, -1.89);
    this.group.add(dash, trim);

    // Reindeer team in pairs ahead and below the eye line.
    this.team = [];
    const pairs = 4;
    for (let i = 0; i < pairs; i++) {
      for (const side of [-1, 1]) {
        const r = reindeer(i === pairs - 1 && side === -1);
        r.position.set(side * 0.9, TEAM_Y, -11 - i * 3.6);
        r.userData.phase = i * 0.8 + (side > 0 ? 0.4 : 0);
        this.group.add(r);
        this.team.push(r);
      }
    }
    // Reins.
    const pts = [];
    for (const r of this.team) {
      pts.push(new THREE.Vector3(r.position.x * 0.4, -1.1, -2.0), r.position.clone().add(new THREE.Vector3(0, 0.3, 0)));
    }
    const reins = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xc9a227 }),
    );
    this.group.add(reins);
  }

  update(time, speed) {
    const gallop = 4 + speed * 0.05;
    for (const r of this.team) {
      const ph = time * gallop + r.userData.phase;
      r.position.y = TEAM_Y + Math.sin(ph) * 0.12;
      r.userData.legs.forEach((leg, k) => (leg.rotation.x = Math.sin(ph + (k % 2 ? Math.PI : 0)) * 0.7));
    }
  }
}
