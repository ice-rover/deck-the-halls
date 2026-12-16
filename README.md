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

## Offline

Everything the game needs is in this folder, so it makes no network requests:

- three.js r170 in `vendor/three/` (MIT licence included)
- for each town (Helsinki, Bergen, Innsbruck, Lauterbrunnen): the OSM building snapshot in `data/<town>/buildings.json`
  and its 25 terrain tiles in `data/<town>/terrain/` (about 11 MB in all)

On the web (GitHub Pages or any HTTPS host), `sw.js` precaches every file on the first visit.
After that, the game loads with no connection. On a phone, *Add to Home Screen* installs it as a
fullscreen landscape app (`manifest.webmanifest`, icons in `icons/`). The menu shows
"✓ Ready to play offline" once the cache is complete.

**After changing any game file, run `npm run build:sw` before committing.** It rewrites the
file list and content hash in `sw.js`, which tells installed copies to update. `npm test` fails if
you forget.

## Test

```sh
npm install && npx playwright install chromium   # once
npm test                                          # screenshots go to test-results/
```

`npm test` first checks that `sw.js` is up to date.

`tools/smoke-test.mjs` serves the folder, opens the game in headless Chromium on a desktop
viewport and an emulated landscape iPhone, then:

- checks that the world loads and the sleigh flies
- locks and delivers a present, using Space on desktop and the FIRE button on the phone
- banks with the keyboard and with a real touch drag on the stick
- moves the throttle slider and toggles assist
- starts level 1 from the menu and its briefing, and checks the sunrise clock runs
- crashes (costs 8 s), feeds the reindeer through a carrot ring and lets their energy run out, pauses, resumes and
  empties the sack to end the round
- lets the clock run out (sunrise), clears level 1 and checks level 2 has more chimneys
- opens free flight from the menu
- kid mode (desktop with keys, phone with a real touch-stick drag): autopilot, landing, walking to the chimney by the arrow,
  throwing into every stocking, the fireplace and sleigh glows, house 2, and that houses grow in rooms and stockings
- (desktop) unlocks Innsbruck, picks it and Pilot on the menu, checks it loads from the folder, that Pilot's clock is
  tighter than Cadet's, that Pilot starts in manual and that close drops apply; then unlocks Lauterbrunnen as a Pilot,
  checks its roofs span 300+ m of height and that the lock needs a low, close approach, and that Cadet keeps it locked
- fails on any page error
- blocks every request that leaves the local server, so the game must load from the folder alone
- simulates a landscape notch on the phone and checks the HUD stays clear of the buttons
- runs an offline pass: one visit installs the service worker, then the network is cut and the game must reload and play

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

The menu switch picks one of three ways to play: **Kid** (house visits), **Cadet** (the simulator, gentle) and **Pilot**
(the simulator, tight).

**Kid: Santa's house visits** (`js/adventure.js`, `js/interior.js`)

- No flying and no clock. The sleigh flies itself to a house (press THROW to go faster) and lands on the roof.
- Santa walks: stick up/down to walk, sideways to turn (keys: W/S or ↑/↓ to walk, A/D or ←/→ to turn, Q/E to step sideways;
  gamepad: left stick, right stick to step sideways). A gold arrow at the bottom always points the way. Santa can't fall off the roof.
- Walk into the glowing chimney to go inside. Aim at the glowing Christmas stockings on the walls and press THROW: when one is lined up,
  the crosshair turns gold and the present flies straight into it. Full stockings glow green instead of gold. When every
  stocking is full, the fireplace glows:
  walk into it to get back to the roof, then walk into the blue glow around the sleigh.
- Each house is bigger: house 1 is one room with 3 targets; house *n* has *n* rooms (up to 9), *n*+2 stockings (up to 12), more
  furniture in the way and, from house 5, extra doorways. Rooms, furniture and stockings are made from the house number, so house 4
  is the same for everyone. Houses 1–3 are in Helsinki, 4–6 in Bergen, 7 and up in Innsbruck. Later roofs park the sleigh
  farther from the chimney.
- Progress (the next house) is kept in localStorage.

**Levels: "Santa missed some presents"** (Cadet and Pilot)

- Each level lights up a few chimneys Santa missed. Deliver them all before the ☀ clock reaches 0:00 and the sun comes up.
- Every three levels the sleigh flies to a steeper town: **Helsinki** (levels 1–3, flat), **Bergen** (4–6, hills and a fjord),
  then **Innsbruck** (7 and up, an Alpine valley under 2,300 m peaks). Pilots go on to **Lauterbrunnen** (10 and up), a narrow
  Swiss valley between 300 m cliffs, with Wengen and Mürren on ledges high above, so chimneys sit at very different heights.
  Kid and Cadet stay in Innsbruck. Towns are defined in `js/locations.js`.
- Level 1 has 3 chimneys and about 2½ minutes. Each level adds one chimney (up to 12). Within a town, levels spread wider and pick
  chimneys more boxed in by taller buildings or rising ground, and the snow thickens. The sky brightens toward dawn as the clock runs down.
- The time limit comes from a nearest-neighbour route through the chimneys, plus time for climbs, so every level is beatable.
  The same level always picks the same chimneys, so friends can race the same night.
- Reaching a town unlocks it on the menu, so you can jump straight there. Progress and best scores are kept in localStorage.
- Clearing a level adds a bonus: 20 points per second left and 25 per spare present.
- **Feed the reindeer.** The team burns energy as it flies (faster at high throttle), shown by the 🦌 bar under the score.
  Each leg of the route has a glowing green ring with a carrot in it: fly through it for +25 and a top-up. An eaten ring
  grows back after half a minute. Below a quarter the bar blinks and an orange 🥕 arrow points to the nearest ring; when it
  is empty the reindeer are tired and the throttle is held to 30% until you feed them. Code: `js/feed.js`.

| | Cadet | Pilot |
|---|---|---|
| Clock | generous (1.9× to 1.35× the estimate) | tight (1.15× to 0.9×) |
| Lock-on cone | 7° (+3° with assist), 0.35 s | 4.5° (+1°), 0.5 s |
| Spare presents | half the chimneys, at least 3 | 2 |
| Crash | −8 s | −15 s |
| Start | assist as set | manual |
| Carrot rings | 30 m radius, 45 m clear of roofs; a full tank lasts ~100 s, a ring refills 60% | 16 m radius, 20 m clear; ~65 s, refills 45% |
| Close drops | no | lock range shrinks from 900 m (level 1) to 250 m (level 12), and only locks from 220 m down to 60 m above the roof |

With close drops every Pilot delivery is a dive: get down near the roof, lock, fire and pull out before the next building
or slope. A dashed red box marks a chimney in your sights that is too far below you, with how many metres to drop. The
clock allows extra time per chimney for the dives.

Tuning lives in `levelSpec()` in `js/levels.js` and `DIFFICULTY` in `js/main.js`.

**Free flight** (the original game)

- 50 presents, up to 220 chimneys (gold diamonds and floating beacons), no clock. A crash costs 3 presents.
- The round ends when the sack is empty or every chimney has its present.

**Both modes**

- Keep a chimney inside the reticle for 0.35 s to lock it (red brackets), then fire. Presents fly a guided arc into a locked chimney.
- Firing with no lock drops the present, which counts as a miss. Every 3 deliveries in a row raise the multiplier, up to ×5.

## World data

Each town in `js/locations.js` has an origin, a building radius, a terrain size, a start point and a fog density
(mountain towns use thinner fog so the peaks show).

- **Buildings:** OpenStreetMap, loaded in this order:
  1. `data/<town>/buildings.json`, a baked snapshot (committed). Rebuild with `node tools/snapshot-browser.mjs <town|all>`,
     which runs the Overpass query in headless Chromium (overpass-api.de has refused Node's fetch)
  2. live Overpass API (`js/osm.js`, `OVERPASS_URLS`)
  3. a procedural stand-in town (`js/fallback.js`), so the game always plays
- **Terrain:** AWS Terrain Tiles (Terrarium PNGs, zoom 13, 5×5 tiles), baked into `data/<town>/terrain/`
  by `node tools/fetch-terrain.mjs <town|all>`. The game falls back to the live tile server for any tile missing locally.
  The sea is clamped to 0 m. Collisions follow the drawn terrain mesh. Steep slopes are drawn as rock. Inland towns ease the
  terrain down to a snowfield at the map edge, so peaks don't end in cliffs.
- Projection: `js/geo.js` (local metres around the town's origin, +x east, −z north; `setOrigin()` moves it).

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
js/levels.js        level plans: which chimneys, time to sunrise, weather
js/feed.js          reindeer energy and the carrot rings to fly through
js/locations.js     the towns, in level order
js/adventure.js     Kid mode: autopilot, roof walking, orbs, throwing presents
js/interior.js      Kid mode: rooms, furniture, stockings and fireplace for a house number
js/presents.js      present trajectories + particle effects
js/buildings.js     OSM footprint extrusion, window textures, collision grid
js/terrain.js       Terrarium heightfield + mesh
js/osm.js           Overpass query/parse (shared with tools/)
js/sky.js           night sky, moon, stars, snow
js/sleigh.js        placeholder sleigh rim + reindeer (swap for real models)
js/fallback.js      procedural town
tools/snapshot-browser.mjs  bake a town's OSM snapshot through headless Chromium
tools/fetch-terrain.mjs     bake a town's terrain tiles
tools/build-sw.mjs  write the service worker's precache list + version
tools/make-icons.mjs render the app icons
tools/smoke-test.mjs browser test (npm test)
sw.js               service worker (offline)
vendor/three/       three.js r170 + licence
```

To add an input device, write a class with `poll(dt, frame)` (see `js/input/manager.js`) and register it with `input.addSource(...)`.

## Attribution

Map data © OpenStreetMap contributors, available under the Open Database License (ODbL).
Terrain from AWS Terrain Tiles; see <https://github.com/tilezen/joerd/blob/master/docs/attribution.md> for the sources.
three.js © three.js authors, MIT licence (`vendor/three/LICENSE`).
All game art is placeholder and original.
