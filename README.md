# Deck the Halls

First-person Christmas Eve sleigh flight game. Fly a high-tech sleigh over a real town at night,
lock onto chimneys with the HUD reticle and fire presents down them.

three.js / WebGL, plain ES modules, no build step and no server code. The game is one static folder.

## Run locally

ES modules don't load from `file://`, so serve the folder over HTTP:

```sh
python3 -m http.server 8000     # or: npm run serve
```

Open <http://localhost:8000>. To test on a phone on the same Wi-Fi, open `http://<computer-ip>:8000`.
Fullscreen and orientation lock need HTTPS on most phones, but the game plays without them.

The page loads three.js r170 from jsDelivr, so the first load needs internet access.

## Test

```sh
npm install && npx playwright install chromium   # once
npm test                                          # screenshots go to test-results/
```

`tools/smoke-test.mjs` serves the folder, opens the game in headless Chromium on a desktop
viewport and an emulated landscape iPhone, then:

- checks that the world loads and the sleigh flies
- locks and delivers a present, using Space on desktop and the FIRE button on the phone
- banks with the keyboard and with a real touch drag on the stick
- moves the throttle slider and toggles assist
- crashes, pauses, resumes and empties the sack to end the round
- fails on any page error

Headless Chromium uses software WebGL at about 4–8 fps, so these runs check behaviour, not performance.

## Controls

| | Touch | Keyboard | Gamepad (standard mapping, e.g. DS4) |
|---|---|---|---|
| Climb / dive | left thumb down / up | S / W, ↓ / ↑ | left stick |
| Bank | left thumb sideways | A / D, ← / → | left stick |
| Rudder | — | Q / E | right stick X |
| Throttle | right slider | R / F | R2 / L2 |
| Fire | FIRE | Space | Cross |
| Steering assist | ASSIST | T | Triangle |
| Pause | ❚❚ | P / Esc | Options |

Pitch follows the flight-sim convention (pull back = nose up). "Invert pitch" on the menu flips it for every device.

**Steering assist** levels the wings and nose when the stick is centred, limits bank to 60° and pitch to 40°,
pulls up automatically near the ground or roofs, and widens the lock cone by 3°.

## Gameplay

- 50 presents, up to 220 chimneys (gold diamonds and floating beacons).
- Keep a chimney inside the reticle for 0.35 s to lock it (red brackets), then fire. Presents fly a guided arc into a locked chimney.
- Firing with no lock drops the present, which counts as a miss. Every 3 deliveries in a row raise the multiplier, up to ×5.
- A crash costs 3 presents and respawns you 150 m up.
- The round ends when the sack is empty or every chimney has its present. The best score is kept in localStorage.

## World data

- **Buildings:** OpenStreetMap, loaded in this order:
  1. `data/helsinki.json`, a baked snapshot (committed; ~2,800 buildings within 1.4 km). Rebuild it with
     `node tools/snapshot-browser.mjs [radius_m]`, which fetches through headless Chromium, or `node tools/fetch-osm.mjs [radius_m]`
     (set `OVERPASS_URL=…` to pick a server)
  2. live Overpass API (`js/osm.js`, `OVERPASS_URLS`)
  3. a procedural stand-in town (`js/fallback.js`), so the game always plays
- **Terrain:** AWS Terrain Tiles (Terrarium PNGs, zoom 13, 5×5 tiles), loaded live.
  The sea is clamped to 0 m.
- Origin and projection: `js/geo.js` (local metres, +x east, −z north).

## Code map

```
index.html          page, overlay, touch-control elements, import map
css/style.css
js/main.js          bootstrap, game state, main loop
js/config.js        tuning: flight, lock, game rules, terrain
js/flight.js        sleigh flight model + steering assist
js/input/           InputManager + keyboard / touch / gamepad sources
js/hud.js           canvas HUD
js/targets.js       chimney selection, beacons, reticle lock
js/presents.js      present trajectories + particle effects
js/buildings.js     OSM footprint extrusion, window textures, collision grid
js/terrain.js       Terrarium heightfield + mesh
js/osm.js           Overpass query/parse (shared with tools/)
js/sky.js           night sky, moon, stars, snow
js/sleigh.js        placeholder sleigh rim + reindeer (swap for real models)
js/fallback.js      procedural town
tools/fetch-osm.mjs bake the OSM snapshot
```

To add an input device, write a class with `poll(dt, frame)` (see `js/input/manager.js`) and register it with `input.addSource(...)`.

## Attribution

Map data © OpenStreetMap contributors, available under the Open Database License (ODbL).
Terrain from AWS Terrain Tiles; see <https://github.com/tilezen/joerd/blob/master/docs/attribution.md> for the sources.
All game art is placeholder and original.
