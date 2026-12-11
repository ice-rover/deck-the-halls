const DEG = Math.PI / 180;

export const CONFIG = {
  // Towns (origin, building radius, terrain tiles, spawn) live in js/locations.js.

  game: {
    presents: 50,
    maxTargets: 220,
    targetSpacing: 45, // minimum metres between chimneys that take deliveries
    crashPenalty: 3, // presents lost in a crash (free flight)
        fireCooldown: 0.35,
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
