// AWS Terrain Tiles (Terrarium encoding) → heightfield + mesh.
// height(m) = R*256 + G + B/256 - 32768

import * as THREE from 'three';
import { ORIGIN, toLatLon } from './geo.js';

export const TERRAIN_ATTRIBUTION = 'Terrain: AWS Terrain Tiles (Mapzen; SRTM, GMTED, ETOPO1 and others)';
const tileUrl = (z, x, y) => `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${x}/${y}.png`;

const lonToTileX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const latToTileY = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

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

  async load({ zoom = 13, tileRadius = 2 } = {}) {
    const n = tileRadius * 2 + 1;
    this.zoom = zoom;
    this.tx0 = Math.floor(lonToTileX(ORIGIN.lon, zoom)) - tileRadius;
    this.ty0 = Math.floor(latToTileY(ORIGIN.lat, zoom)) - tileRadius;
    this.size = 256 * n;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = this.size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = 'rgb(128,0,0)'; // encodes 0 m: missing tiles become sea level
    ctx.fillRect(0, 0, this.size, this.size);

    const jobs = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const url = tileUrl(zoom, this.tx0 + i, this.ty0 + j);
        jobs.push(
          loadImage(url)
            .then((img) => {
              ctx.drawImage(img, i * 256, j * 256);
              this.loadedTiles++;
            })
            .catch(() => this.failedTiles++),
        );
      }
    }
    await Promise.all(jobs);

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

  // Flyable surface: the sea counts as 0 m.
  heightAt(x, z) {
    return Math.max(0, this.rawAt(x, z));
  }

  buildMesh({ extent = 5000, segments = 220 } = {}) {
    const geo = new THREE.PlaneGeometry(extent * 2, extent * 2, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const snow = new THREE.Color(0xdde6f0);
    const water = new THREE.Color(0x0d1b2e);
    const shore = new THREE.Color(0x9fb0c4);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k);
      const z = pos.getZ(k);
      const raw = this.rawAt(x, z);
      const y = raw <= 0.3 ? -0.5 : raw;
      pos.setY(k, y);
      if (raw <= 0.3) c.copy(water);
      else if (raw < 1.5) c.copy(shore);
      else {
        c.copy(snow);
        const n = Math.sin(x * 0.013) * Math.cos(z * 0.011) * 0.04;
        c.offsetHSL(0, 0, n);
      }
      colors.set([c.r, c.g, c.b], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = 'terrain';

    // Sea that reaches past the heightfield so the edge sits in the fog.
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(80000, 80000).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0x0d1b2e }),
    );
    sea.position.y = -0.8;
    sea.name = 'sea';

    const group = new THREE.Group();
    group.add(mesh, sea);
    return group;
  }
}
