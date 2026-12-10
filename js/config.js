const DEG = Math.PI / 180;

export const CONFIG = {
  snapshotUrl: 'data/helsinki.json',
  buildingRadius: 1400, // metres around ORIGIN for live Overpass queries

  terrain: {
    zoom: 13, // Terrarium zoom; ~9.5 m per pixel at Helsinki's latitude
    tileRadius: 2, // (2r+1)^2 tiles around the origin
    extent: 5000, // half-size of the terrain mesh in metres
    segments: 220,
  },

  game: {
    presents: 50,
    maxTargets: 220,
    targetSpacing: 45, // minimum metres between chimneys that take deliveries
    crashPenalty: 3, // presents lost in a crash (free flight)
    crashTime: 8, // seconds of night lost in a crash (levels)
    fireCooldown: 0.35,
    spawn: { x: 0, y: 200, z: 1800, heading: 0 },
    boundary: 4500, // warn beyond this distance from the origin
  },

  lock: {
    cone: 7 * DEG, // half-angle from the boresight to start acquiring
    keepCone: 13 * DEG, // half-angle before an existing lock breaks
    assistConeBonus: 3 * DEG,
    range: 900,
    minRange: 25,
    acquireTime: 0.35,
  },

  flight: {
    pitchRate: 1.1, // rad/s at full stick
    rollRate: 2.0,
    yawRate: 0.45,
    maxThrust: 14, // m/s² at full throttle
    topSpeed: 110, // m/s level flight at full throttle (drag derived from this)
    neverExceed: 160,
    stallSpeed: 22,
    startSpeed: 60,
    startThrottle: 0.55,
    assist: {
      maxBank: 60 * DEG,
      maxPitch: 40 * DEG,
      levelRoll: 1.6,
      levelPitch: 1.2,
      floorLookahead: 3, // seconds
      floorAgl: 35, // metres
    },
  },

  render: {
    fov: 70,
    maxPixelRatio: 1.5,
    far: 20000,
  },
};

export { DEG };
