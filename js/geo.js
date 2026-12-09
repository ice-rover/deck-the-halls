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
