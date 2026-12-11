// AWS Terrain Tiles (Terrarium encoding) → heightfield + mesh.
// height(m) = R*256 + G + B/256 - 32768

import * as THREE from 'three';
import { toLatLon, lonToTileX, latToTileY, originTiles } from './geo.js';

export const TERRAIN_ATTRIBUTION = 'Terrain: AWS Terrain Tiles (Mapzen; SRTM, GMTED, ETOPO1 and others)';
// Baked copies (tools/fetch-terrain.mjs) are tried first so the game works offline.
export const localTileUrl = (dir, z, x, y) => `${dir}/terrain/${z}/${x}/${y}.png`;
export const remoteTileUrl = (z, x, y) => `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${x}/${y}.png`;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`tile failed: ${url}`));
    img.src = url;
  });
}

export class Terrain {
  constructor() {
    this.heights = null; // raw metres (sea floor negative)
    this.size = 0;
    this.loadedTiles = 0;
    this.failedTiles = 0;
  }

  async load({ zoom = 13, tileRadius = 2 } = {}, dir = 'data/helsinki') {
    const { x0, y0, n, tiles } = originTiles(zoom, tileRadius);
    this.zoom = zoom;
    this.tx0 = x0;
    this.ty0 = y0;
    this.size = 256 * n;
    this.localTiles = 0;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = this.size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = 'rgb(128,0,0)'; // encodes 0 m: missing tiles become sea level
    ctx.fillRect(0, 0, this.size, this.size);

    await Promise.all(
      tiles.map(({ z, x, y, i, j }) =>
        loadImage(localTileUrl(dir, z, x, y))
          .then((img) => (this.localTiles++, img))
          .catch(() => loadImage(remoteTileUrl(z, x, y)))
          .then((img) => {
            ctx.drawImage(img, i * 256, j * 256);
            this.loadedTiles++;
          })
          .catch(() => this.failedTiles++),
      ),
    );

    const px = ctx.getImageData(0, 0, this.size, this.size).data;
    const h = new Float32Array(this.size * this.size);
    for (let k = 0, p = 0; k < h.length; k++, p += 4) {
      h[k] = px[p] * 256 + px[p + 1] + px[p + 2] / 256 - 32768;
    }
    this.heights = h;
    return this;
  }

  // Raw elevation at local (x, z), bilinear. Negative over the sea.
  rawAt(x, z) {
    if (!this.heights) return 0;
    const { lat, lon } = toLatLon(x, z);
    const fx = (lonToTileX(lon, this.zoom) - this.tx0) * 256 - 0.5;
    const fy = (latToTileY(lat, this.zoom) - this.ty0) * 256 - 0.5;
    const s = this.size;
    const x0 = Math.max(0, Math.min(s - 2, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(s - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - x0));
    const ty = Math.max(0, Math.min(1, fy - y0));
    const i = y0 * s + x0;
    const H = this.heights;
    const a = H[i] + (H[i + 1] - H[i]) * tx;
    const b = H[i + s] + (H[i + s + 1] - H[i + s]) * tx;
    return a + (b - a) * ty;
  }

  // Flyable surface: the sea counts as 0 m. Once the mesh is built this follows
  // the drawn grid (bilinear), so collisions match what the player sees.
  heightAt(x, z) {
    const g = this.grid;
    if (!g) return Math.max(0, this.rawAt(x, z));
    const fx = (x + g.extent) / g.step;
    const fz = (z + g.extent) / g.step;
    if (fx < 0 || fz < 0 || fx >= g.n - 1 || fz >= g.n - 1) return Math.max(0, this.outerLevel);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const H = g.h, i = iz * g.n + ix;
    const a = H[i] + (H[i + 1] - H[i]) * tx;
    const b = H[i + g.n] + (H[i + g.n + 1] - H[i + g.n]) * tx;
    return Math.max(0, a + (b - a) * tz);
  }

  buildMesh({ extent = 5000, segments = 220 } = {}) {
    const geo = new THREE.PlaneGeometry(extent * 2, extent * 2, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;

    // Inland towns (mountain valleys) have no sea at the map edge: the ground
    // beyond the heightfield is a snowfield at the lowest edge height, and the
    // last stretch of terrain eases down to it so peaks don't end in cliffs.
    let edgeMin = Infinity;
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k);
      if (Math.max(Math.abs(x), Math.abs(z)) >= extent - 1) edgeMin = Math.min(edgeMin, this.rawAt(x, z));
    }
    const inland = edgeMin > 5;
    this.outerLevel = inland ? edgeMin - 3 : -0.8;
    const fade = extent * 0.12;

    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k);
      const z = pos.getZ(k);
      const raw = this.rawAt(x, z);
      let y = raw <= 0.3 ? -0.5 : raw;
      if (inland) {
        const t = Math.min(1, (extent - Math.max(Math.abs(x), Math.abs(z))) / fade);
        y = this.outerLevel + (y - this.outerLevel) * (t * t * (3 - 2 * t));
      }
      pos.setY(k, y);
    }
    geo.computeVertexNormals();

    const n = segments + 1;
    const step = (extent * 2) / segments;
    const gh = new Float32Array(n * n);
    for (let k = 0; k < pos.count; k++) {
      const ix = Math.round((pos.getX(k) + extent) / step);
      const iz = Math.round((pos.getZ(k) + extent) / step);
      gh[iz * n + ix] = pos.getY(k);
    }
    this.grid = { h: gh, n, step, extent };

    // Colour: sea, shore, snow; grey rock where the slope is too steep for snow.
    const colors = new Float32Array(pos.count * 3);
    const nrm = geo.attributes.normal;
    const snow = new THREE.Color(0xdde6f0);
    const rock = new THREE.Color(0x4a5466);
    const forest = new THREE.Color(0x2c3d44);
    const water = new THREE.Color(0x0d1b2e);
    const shore = new THREE.Color(0x9fb0c4);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k);
      const z = pos.getZ(k);
      const y = pos.getY(k);
      if (y <= 0.3 && !inland) c.copy(water);
      else if (y < 1.5 && !inland) c.copy(shore);
      else {
        c.copy(snow);
        const n = Math.sin(x * 0.013) * Math.cos(z * 0.011);
        // Patchy dark forest on moderate slopes below the tree line.
        const slope = 1 - nrm.getY(k);
        if (y < 1700 + n * 150 && slope > 0.03 && n > 0.1) c.lerp(forest, Math.min(0.55, slope * 6) * (n - 0.1) * 1.6);
        const r = Math.min(1, Math.max(0, (slope - 0.14) / 0.2));
        c.lerp(rock, r * 0.85);
        c.offsetHSL(0, 0, n * 0.04);
      }
      colors.set([c.r, c.g, c.b], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = 'terrain';

    // Sea (or snowfield, inland) that reaches past the heightfield so the edge sits in the fog.
    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(80000, 80000).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: inland ? 0xc9d3e0 : 0x0d1b2e }),
    );
    outer.position.y = this.outerLevel;
    outer.name = inland ? 'snowfield' : 'sea';

    const group = new THREE.Group();
    group.add(mesh, outer);
    this.extent = extent;
    return group;
  }
}
