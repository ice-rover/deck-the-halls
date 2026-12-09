// Local tangent-plane projection around the starter town.
// World axes (three.js): +x = east, +y = up, -z = north. Units are metres.

export const ORIGIN = { lat: 60.1699, lon: 24.9384, name: 'Helsinki centre' };

const RAD = Math.PI / 180;
const PHI = ORIGIN.lat * RAD;

export const M_PER_DEG_LAT = 111132.92 - 559.82 * Math.cos(2 * PHI) + 1.175 * Math.cos(4 * PHI);
export const M_PER_DEG_LON = 111412.84 * Math.cos(PHI) - 93.5 * Math.cos(3 * PHI);

export function toLocal(lat, lon) {
  return {
    x: (lon - ORIGIN.lon) * M_PER_DEG_LON,
    z: -(lat - ORIGIN.lat) * M_PER_DEG_LAT,
  };
}

export function toLatLon(x, z) {
  return {
    lat: ORIGIN.lat - z / M_PER_DEG_LAT,
    lon: ORIGIN.lon + x / M_PER_DEG_LON,
  };
}

// Web-Mercator (slippy map) tile coordinates, fractional.
export const lonToTileX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
export const latToTileY = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

// The (2r+1)² tiles centred on ORIGIN; i, j = column/row within the block.
export function originTiles(zoom, radius) {
  const x0 = Math.floor(lonToTileX(ORIGIN.lon, zoom)) - radius;
  const y0 = Math.floor(latToTileY(ORIGIN.lat, zoom)) - radius;
  const n = radius * 2 + 1;
  const tiles = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) tiles.push({ z: zoom, x: x0 + i, y: y0 + j, i, j });
  return { x0, y0, n, tiles };
}

export function bboxAround(radiusM) {
  const dLat = radiusM / M_PER_DEG_LAT;
  const dLon = radiusM / M_PER_DEG_LON;
  return {
    south: ORIGIN.lat - dLat,
    west: ORIGIN.lon - dLon,
    north: ORIGIN.lat + dLat,
    east: ORIGIN.lon + dLon,
  };
}
