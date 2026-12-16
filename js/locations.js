// The towns the levels fly through, from flat to mountainous.
// Each has a baked OSM snapshot and terrain tiles in data/<id>/.

export const LOCATIONS = [
  {
    id: 'helsinki',
    name: 'Helsinki',
    country: 'Finland',
    blurb: 'Flat streets by the frozen sea. A good place to learn the sleigh.',
    origin: { lat: 60.1699, lon: 24.9384, name: 'Helsinki centre' },
    radius: 1400, // metres of buildings around the origin
    terrain: { zoom: 13, tileRadius: 2, extent: 5000, segments: 220 },
    spawn: { x: 0, z: 1800, heading: 0 }, // over the harbour, facing the centre
    fog: 0.00032, // night fog density; mountain towns use less so the peaks show
  },
  {
    id: 'bergen',
    name: 'Bergen',
    country: 'Norway',
    blurb: 'Seven hills around a fjord. Houses climb the slopes, so watch the ground as well as the roofs.',
    origin: { lat: 60.3929, lon: 5.3241, name: 'Bergen centre' },
    radius: 1500,
    terrain: { zoom: 13, tileRadius: 2, extent: 5500, segments: 240 },
    spawn: { x: -1800, z: 300, heading: 90 }, // in from the fjord, facing the hills
    fog: 0.00024,
  },
  {
    id: 'innsbruck',
    name: 'Innsbruck',
    country: 'Austria',
    blurb: 'A city in a deep Alpine valley under 2,300 m peaks. Stay low between the mountains.',
    origin: { lat: 47.2683, lon: 11.3933, name: 'Innsbruck Altstadt' },
    radius: 2200,
    terrain: { zoom: 13, tileRadius: 2, extent: 6500, segments: 280 },
    spawn: { x: -2200, z: 200, heading: 90 }, // up the Inn valley from the west
    fog: 0.00013,
  },
  {
    id: 'lauterbrunnen',
    name: 'Lauterbrunnen',
    country: 'Switzerland',
    blurb: 'A narrow valley between 300 m cliffs. Wengen and Mürren sit on ledges high above, so the chimneys are at very different heights.',
    origin: { lat: 46.585, lon: 7.907, name: 'Lauterbrunnen valley' },
    radius: 3300, // the valley village plus Wengen (north-east) and Mürren (south-west)
    terrain: { zoom: 13, tileRadius: 2, extent: 9500, segments: 400 },
    spawn: { x: 0, z: -3000, heading: 180 }, // up the valley from the north
    fog: 0.0001,
    pilotOnly: true, // Kid and Cadet finish in Innsbruck
  },
];

export const LEVELS_PER_TOWN = 3;

// Levels 1–3 Helsinki, 4–6 Bergen, 7+ Innsbruck.
// Pilot-only towns come last, so Kid and Cadet simply stop before them.
export function locationForLevel(level, { pilot = false } = {}) {
  const towns = pilot ? LOCATIONS : LOCATIONS.filter((l) => !l.pilotOnly);
  return towns[Math.min(towns.length - 1, Math.floor((level - 1) / LEVELS_PER_TOWN))];
}

export const firstLevelOf = (loc) => LOCATIONS.indexOf(loc) * LEVELS_PER_TOWN + 1;
export const locationById = (id) => LOCATIONS.find((l) => l.id === id) || LOCATIONS[0];
export const dataDir = (loc) => `data/${loc.id}`;
