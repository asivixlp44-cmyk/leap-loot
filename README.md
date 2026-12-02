# Leap Loot

**[🌊] Leap Loot: Lift, Leap & Unbox 🎲** is a 3D multiplayer jump-for-crates simulator for Bloxity.
- **Leap and lift:** every leap and every lift trains your Jump Power, so each jump goes further than the last.
- **Leap:** hop on a giant springboard at the end of the pier, stop its swinging power meter near the top, and fly north over the
  lagoon, steering through gold rings, across a chain of nine island zones.
- **Unbox:** a crate drops where you land. The further the zone, the better the crate.
- **Collect:** 49 critters, from a Sand Crab to the secret Star Kraken. Put them on pedestals at your beach hut; they earn Shells, which
  buy heavier gear, which takes you further.

Project facts:
- Slug `leap-loot`. A Three.js (Vite) client, a Colyseus 0.18 server, and `shared/` for the data and formulas both use.
- Local ports: server **3289** (start-local falls back up to 3295), Vite dev **5817**, test runs **3296**.
- Built on 2026-12-01 from the Legion house engine: Paw Haven's outdoor renderer, sky, ground shader, avatars and pets system, and
  Tapioca Keys' newest Bloxity wrapper, server, compressed static serving, tests and deploy. Everything players see and hear is new
  (`THEME.md` is the art direction).
- Made after the Roblox game "[🌊] Jump for Cases🎲" (the folder's name) for the genre and the loop only. Everything players see is our
  own (see [Our own](#our-own)).

## Run it locally

You need Node 20 or newer. Double-click `start-local.bat`. It:
- installs what's missing;
- builds the client;
- starts the server on http://localhost:3289 (or the next free port up to 3295);
- opens the browser.

It checks that `/health` says `leap-loot`, so another game's server on the port is never opened by mistake.

Or by hand:

```sh
npm install          # installs client and server too
npm run build        # builds the client into client/dist
npm start            # server + game on http://localhost:3289
```

For development:
- Run `npm run dev:server` and `npm run dev:client`, then open http://localhost:5817.
- The dev server injects `window.BLOXITY_ENV = { env: 'local', ... }` before the game's code (`client/vite.config.js`, serve only). A
  production build is told nothing: Boxity tells it where it runs.
- Dev builds (or `VITE_QA=1`) expose `window.__qa`. `QA=1` on the server lets that page give itself Shells, Gems, Power, critters and
  boosts, teleport, and force a Treasure Tide. Legion refuses it.
- `client/dev-critters.html` shows every critter on a pedestal, plus portraits and the reveal. `client/dev-audio.html` has a button for
  every sound and song. Neither is part of the build.

## Gameplay

### The loop
1. **Lift.** Tap LIFT (or click, F, Enter). Each rep is +Jump Power: your gear's power times your boosts.
   - Taps in rhythm (less than a second apart) build the **Pump Streak**: +2.5% Power a lift for each step, up to +50%.
   - Auto Lift lifts by itself while you stand still, slower, with no streak.
2. **Leap.** Walk out along the pier into the **LEAP ZONE**.
   - Press **LEAP** (Space, F or a click): you hop onto the nearest springboard and the **power meter** swings from bottom to top and back
     (0.85 s each way).
   - Press **STOP** to leap with what it shows. The gold band at the top is **PERFECT**: full power, +8% distance. Below it: GREAT, GOOD,
     WEAK. The *Sweet Spot* upgrade makes the gold band wider.
   - Step off (move, Esc or the Step off button) while it's still swinging. After 9 s it stops by itself.
   - **PERFECT streak:** from the second PERFECT in a row, each adds +25% to the Shells inside the crate (up to +100%).
   - How far comes from your Jump Power, scaled by the meter (an empty meter still launches you with 12% of your Power). The server
     works it out from the moment you stopped it, checked against its own clock.
   - Auto Leap stops it around 62% (never a PERFECT).
3. **Fly.** The camera chases you along the arc.
   - **Gold rings** hang along it (3 on short leaps, 5 on long ones). Steer left and right (A / D, the stick, or drag) to fly through
     them. Each one makes your crate 14% luckier and gives a few Shells.
   - A zone bar shows where you are and your rings, and the sky's mood changes as you cross into each zone.
   - You choose the leap style (Superhero, Cannonball, Starfish, Front Flips, Corkscrew, Rocket).
4. **Land.** Where you come down, you stay: no walking about the field, lifting or travelling until the crate's open (the server
   holds you there too). You get your distance, PERFECT, your rings, NEW BEST, NEW ZONE, and the **Jump Power the leap trained**: a PERFECT leap
   is worth 12 lifts (GREAT 9, GOOD 7, WEAK 5; never less than 22, 18, 15 or 12 Power), and each ring 1 lift more; landing further
   trains more (Palm Grove x2, Coral Reef x3, and so on). The result shows how much further your next jump can go. A crate in
   that zone's colours drops out of the sky just ahead of you.
5. **Open it.** Tap, or Auto Open: a reel of that zone's critters spins past and stops on yours (tap again to skip). The crate bursts in
   its rarity's colour and the critter springs out: its name, rarity, Shells a second, NEW! if it's your first. Then you're sent
   back to the pier, and Auto Place puts a better critter on your pedestals.
6. **Your hut.** Each of your critters earns Shells every second into your **Shell Chest**. It holds 20 minutes of income (more with
   upgrades). Step on your hut's Collect pad to empty it. A critter's level raises its income by 22% per level, up to level 25.
7. **Spend.**
   - Heavier gear: 12 kinds, from the Coconut Dumbbell to the Galaxy Barbell; the later ones need rebirths.
   - Upgrades: walking speed, Sweet Spot (a wider PERFECT band), Luck, extra pedestals, a bigger backpack, a bigger chest.
   - Leap styles and trails.
   - Gems buy boosts.
8. **Level up.** Your **Jumper Level** grows with the most Jump Power you've ever had (rebirths keep it). Each level walks 2% faster
   (up to +60%). The level and a bar to the next one sit on the Power counter.
9. **Rebirth** once your Jump Power reaches 75K, then x8 each time (600K, 4.8M ...).
   - Power and Shells start again.
   - Critters, gear, upgrades and the Index stay.
   - You get x1.5 Shells and Power for good (+0.5 each time), +1 pedestal for each of your first 3 rebirths, Gems, and new gear unlocks.

### The nine zones of the Leap Field

| Zone | From | About the Power a PERFECT leap needs | Crate |
|---|---|---|---|
| Sandy Shallows | 0 studs | 0 | Driftwood |
| Palm Grove | 60 | 118 | Palm |
| Coral Reef | 120 | 971 | Coral |
| Tide Pools | 200 | 7.6K | Shell |
| Mangrove Marsh | 300 | 59.7K | Mossy |
| Volcano Ridge | 420 | 460K | Magma |
| Crystal Cove | 560 | 3.5M | Crystal |
| Cloud Atoll | 720 | 26.9M | Cloud |
| Starfall Reef | 900 | 205M | Star |

Each zone holds five critters (Common to Legendary). The Coral Reef, Volcano Ridge and Crystal Cove each have a Mythic dragon as well,
and Starfall Reef has the Secret Star Kraken.
- Each further zone's critters earn several times more.
- **Luck** (upgrades, x2 Luck, the Treasure Tide) raises the rarer critters' odds.
- The **Index** shows every critter: silhouettes until found, with their odds. Completing a zone's set gives +10% Shells for good, plus
  Gems.

### The pacing
The economy is tuned with `tests/economy.mjs`: a simulated first session using the real formulas, 8 seeds, averaged.

| Player | Palm Grove | Coral Reef | Tide Pools | Mangrove Marsh | First rebirth | Volcano Ridge | Crystal Cove |
|---|---|---|---|---|---|---|---|
| Active (lifts in rhythm, mostly PERFECT, rings) | 1.3 min | 3.6 | 9.3 | 18.9 | 19.6 | 34.3 | 59.3 |
| Lazy (Auto Lift, Auto Leap) | 3.2 | 9.4 | 19.6 | 47.5 | 32.6 | 88.8 | |

Active players buy gear at about 1, 3, 10, 18, 31, 50 and 81 minutes, reach the Cloud Atoll around 100 minutes and have 4 rebirths by
two hours. Starfall Reef takes many hours and rebirths. Someone who only leaps (no lifting) still reaches Palm Grove in about
seven PERFECT leaps (about fourteen ordinary ones): every leap and ring trains them.

### Shellby Island (the hub)
A round island in a turquoise lagoon. From the spawn, looking north:
- **The plaza:** a mosaic compass star, torches, benches, and the TO THE LEAP ZONE arch.
- **12 hut plots** in a ring, one for each player in the server. Each has a round tiki hut with the owner's name and income over the
  door, and 12 pedestals (6 open to start). Other players' critters live on their pedestals too, with labels near you. An empty plot
  says FREE PLOT.
- **The north shore:**
  - the Gear Shack and the Upgrade Hut (walk up and their panel opens);
  - the Rebirth Shrine (a stone tiki with glowing eyes) and the Style Stand;
  - the LONGEST JUMP and JUMP POWER boards;
  - the pier out to the LEAP ZONE platform with its three giant springboards (solid: hop onto them, you can't walk into them).
- **Beside the spawn:** the FREE GIFT and the LUCKY WHEEL.
- **A guide** for new players: a beam of light and a bouncing arrow over wherever the quest wants you.
- **Bots:** two islanders walk, lift and leap when the server is quiet. One leaves for every player who joins.

### Free rewards and boosts
- **Quests:** 44 of them, always a next goal on the quest line. The daily quests include flying through gold rings.
- **Daily:** 5 daily quests, and a 7-day daily reward.
- **Gifts:** free playtime gifts up to 2 hours; a Lucky Wheel spin every 8 minutes (up to 3 waiting).
- **Codes:** LEAPLOOT, SPLASH, CRATES, ALOHA, COCONUT, BLOXITY, LEGION.
- **Treasure Tide:** every 25 minutes, for 4 minutes, the lagoon turns gold: x2 Luck and 3x Shells inside every crate, for everyone in
  every server.
- **Crew Bonus:** +5% Shells and Power for every other player in your server, up to +25%.
- **Boosts for Gems:** x2 Shells, x2 Power and x2 Luck (15 min each); a Lucky Crate (a crate of your furthest zone).
- **Rewarded ads:** x2 Luck, x2 Shells (6 min each) or a free crate, verified by the server.
- **No in-app purchases.** Gems are earned in the game.

### The HUD
Phone-first, with separate layouts for portrait phones (sized by width), landscape phones and desktop. Boxity's top-left corner stays
free, and every touch button is at least 44 px.
- **Left:** Shells, Gems and Jump Power, then six tiles: Critters, Index, Shop, Rebirth (its % or READY), Gifts (a timer or Claim!), Wheel.
- **Top middle:** the quest line with its progress bar; your **reach** (how far a PERFECT jump takes you now, filling towards the next
  zone, turning green when a new zone is in reach; tap it to go and leap); the Treasure Tide's countdown, toasts. In a flight, the zone bar.
- **Upgrade button:** as soon as you can pay for the next gear (or a cheap upgrade), a one-tap button sits over your chest.
- **Right:** x2 Shells / Power / Luck (Gem price, or the time left), a FREE boost when an ad is ready, quick travel (Hut, Leap, Shops).
- **Bottom:** your Shell Chest, the Auto switches, and the big button (LIFT with the Pump Streak over it; LEAP! in the Leap Zone, STOP!
  while the meter swings; OPEN over a crate). On phones it sits under your right thumb, with the stick on the left.
- **On a springboard:** the power meter (its coloured bands, the distance you'd go, your streak, Step off); the other buttons clear out
  of the way.
- **Top right:** Settings and the menu (Daily, Quests, Codes, Boards, Stats, Invite, Settings, Sound).
- The CSS is cheap: no blur or `backdrop-filter`, one hard shadow per button, only transforms and opacity animate, and text is written
  only when it changes.

## Controls

| Action | Keyboard / mouse | Controller | Touch |
|---|---|---|---|
| Walk | WASD / arrows | Left stick | The stick |
| Lift / LEAP, then STOP / open a crate | Click, F, Enter (Space in the Leap Zone) | A or RT | The big button |
| Steer in a flight | A / D or ← → (or drag) | Left stick | Drag left and right |
| Step off a springboard | Move, Esc | Move the stick | Step off |
| Hop | Space | X | HOP |
| The shop you're standing at | E | Y | (opens by itself) |
| Home to your hut / to the Leap Zone | R / L | LB / RB | Hut / Leap |
| Critters / Gear / Index / Upgrades / Quests / Codes | B / G / X / U / Q / C | BACK, D-pad to the HUD | The tiles |
| Camera | Drag, wheel | Right stick | Drag, pinch |

P is never bound: it's Boxity's pause menu on CrazyGames.

## Bloxity integration

`BLOXITY_CODE_METADATA.md` has the developer's answers and where everything lives. In short:
- **One wrapper:** `client/src/bloxity.js`. It holds the only `onUserChanged` subscription, and its `env()` builds every Boxity URL from
  what Boxity tells the page.
- **Startup:** the SDK is loaded by script tag from `https://sdk.bloxity.io/v1/legion-sdk.min.js` before the game's code. Then `init`
  with the slug, `registerFeature('emotes')`, `ads.onBreakStart`/`onBreakEnd`, `ads.declareScreens` (panel, gameplay with no banners)
  and `leaderboard.define`.
- **Leaderboards:** `jump` (best, weekly), `power` (best, all time), `shells` (sum, weekly), `crates` (sum, weekly), all reported by the
  server from server-owned state.
- **No death screen:** `canDie` is false; nothing hurts you.
- **Multiplayer:** `net.resolveEndpoint('leap-loot')` and a new Client on every connect, with a backoff. `?roomId=` joins that room.
  Party play and CrazyGames instant join are automatic (rooms of 12, nobody ever moved).
- **Identity:** the server verifies the token with `/v1/auth/game-token/verify` and adopts `carriedFrom` guest progress. A sign-in
  mid-game is verified on the same connection.
- **Avatars, chat, emotes, settings:** every accessory slot, the character kit and custom characters; chat bubbles over heads; emotes
  relayed; settings listeners.
- **Deploy** (`.github/workflows/deploy.yml`): prod always, stage as well when its token is set, in separate matrix jobs.

## Sound

Everything is synthesised. The music is rendered once into loops in the background (OfflineAudioContext); no audio nodes are built per
note while playing.
- **"Coconut Breeze"** (the island): F major, 100 BPM, a steel drum lead over calypso ukulele, bass, bongos, shaker and marimba. A
  calmer variation, and a festive Treasure Tide one with glockenspiel, claps and cowbell.
- **"Sky High"** (on a springboard and flying): C major, 132 BPM, four-on-the-floor, a pumping bass, a riser into a crash.
- **Effects:** 32 of them.
  - a springy boing as you stop the meter, a giant sproing, a chime for each ring, a wind bed that follows your speed;
  - landings that sound like each zone's ground;
  - crate rattles and fanfares that grow with rarity;
  - a voice for all 38 critter body plans;
  - a conch horn for the Treasure Tide.
- **Levels:** the loops peak at -7.5 to -10 dBFS with RMS near -25 dBFS, no clipping, and the music sits under the effects. Rendering
  takes about 3 s (Low: one loop per song).

## Graphics and performance

Matte only: Lambert and unlit materials, no reflections, environment maps, bloom or post-processing. The house light rig is tinted by
each zone's mood: hemisphere 1.1, ambient 0.45, sun 1.5, PCFShadowMap, NoToneMapping.
- **The look:** palms with curved, jagged leaves and ringed trunks, faceted rocks, round bushes, thatch fringes on the huts, bunting,
  balloons, lanterns on the pier, grass tufts, flowers, shells and starfish underfoot, candy-striped springboards, gulls overhead; a
  soft shadow baked under everything standing on the ground and a darker foot on every prop; water with a sandy shallow, dancing light,
  foam rolling in and glints of sun.
- **Nothing walk-through:** every prop you'd bump into is solid (huts, pedestals and their critters, shops, torches, fences, boards,
  benches, palms, bushes, umbrellas, springboards, the field's rocks, corals, arches, volcanoes, crystals and gate posts, crates), checked
  by `tests/collide.mjs`.
- **The ground:** one grid that follows the camera. Every zone's ground is worked out in its shader (ripples, rock pools, glowing lava
  cracks, crystal flecks, cloud lumps, stars underfoot, the chalk lines). The beaches slope into one lagoon mesh whose depth colour and
  foam come from the same land shape.
- **Static scenery:** batched into one BatchedMesh with one material, and culled per chunk (the hut plots, the shops, the field in 60-stud
  chunks). Small field scenery draws only within 760 studs (430 on Low), and Low builds about half of it.
- **Signs:** all the fixed lettering is one canvas sheet and one draw.
- **Critters:** one mesh each, all sharing one shader. Each body part moves by its own matrix in the vertex shader, so a walking,
  blinking, flapping critter is one draw. Past 60 studs its pose freezes (no shadow); past 150 it isn't drawn. They are made one a frame
  at most. On Low, plots further than 125 studs show no critters. 100 animating critters cost about 0.3 ms a frame.
- **Labels:** a pool of 8 compact labels (level and name in the rarity's colour, then Shells a second), given to the critters nearest
  you within 28 studs.
- **Shaders:** every one is warmed behind the loading screen, the crate reveal and the guide beam included.
- **Weak devices:** phones and weak PCs start on Low. When the frame rate drops, the resolution drops first, then the quality.

Drawing it cheaply:
- The ground's noise is read from one small texture made at load, not worked out for every pixel; the lagoon reads it too.
- Each pixel of ground or lagoon is shaded once: the ground's depth is drawn first, then the lagoon, then the ground's colours.
- Thatch fringes, bunting, tufts, flowers and shells cast no shadows (their own batch).
- The gulls fly entirely in their shader. Moving them from the CPU re-sent their positions to the graphics card every frame, and that
  stall cost this machine's graphics half its frame rate on the busy plaza.
- On Low: no ring glow, fewer sides on palms, fewer tufts and gulls, a smaller ground-shade picture.

Measured 2026-12-01 in headless Chrome on this machine's graphics, with **a full server** (ten extra players walking and lifting, every
hut full of critters, plus the bots). The new graphics and the previous build ran side by side in the same session, while other apps
were using the PC. Frames per second, previous → now:

| Setting | Plaza | Huts | Leap Zone | Field |
|---|---|---|---|---|
| Desktop 1920x1080, Medium (the desktop default) | 120 → 126 | 131 → 139 | 134 → 141 | 144 → 143 |
| Desktop 1920x1080, High | 106 → 106 | 114 → 128 | 124 → 137 | 141 → 141 |
| Phone, simulated (Low, 2x, CPU throttled 6x) | 30 → 34 | 35 → 40 | 36 → 31 | 56 → 52 |

- The phone figures swung widely with other apps open (the same build gave 18 to 46 FPS between rounds): measure again on a quiet
  machine. Real phone GPUs have not been measured.
- **Draw calls:** 11-37 on the phone, up to about 105 on desktop High (the plaza with every player and critter in view).
- **Triangles:** 32k-91k on the phone, up to about 360k on desktop High.
- `node tests/perf.mjs` measures every scene on each simulated device (`FULL=1` for a full server).

**Connection:**
- A short drop is reconnected into the same room by the Colyseus SDK.
- A drop that hasn't recovered in 9 s (a pod restarting on a deploy) lets that room go and rejoins a fresh one by itself: a new endpoint
  from Boxity and a new Client, with a backoff for up to about 90 s.
- Meanwhile a small Reconnecting tab hangs from the top edge.

**Loading:** the production client is about 775 KB before compression. three.js comes from jsDelivr, and the fonts are self-hosted. The server
sends brotli or gzip, caches hashed files for a year, and revalidates the page. The game is playable about 4 s after opening the dev build
locally.

## Testing

| Script | What it checks | Result (2026-12-01) |
|---|---|---|
| `node tests/server.test.mjs` | Headless, over the network, with a mock Boxity API. The whole loop and its guards: lifting, its rate limit and the Pump Streak, the Leap Zone, the meter checked against the server's clock, PERFECT streaks, gold rings, stepping off, distances, landing and crates, opening, a full backpack, pedestals, income and collecting only on your pad, gear, upgrades, boosts, the Lucky Crate, rebirth, quests, daily, spins, codes, signed saves, guest adoption, mid-game sign-in, the move guard and flights, bots, offline earnings, ad tokens used twice, the hosted leaderboard reports, leap training | 134 passed, 0 failed |
| `node tests/collide.mjs` | Walks a body into every solid thing from eight sides (nothing walk-through), hops onto a springboard, walks a bot's way to one | 265 passed, 0 failed (416 solids) |
| `node tests/economy.mjs` | The economy over first sessions (active and lazy, 8 seeds) | see The pacing |
| `node tests/smoke.mjs` | The real client against a QA server. The Boxity SDK calls (a recording stub: the slug, emotes, the four boards, the screens, ad breaks, exactly one onUserChanged, loadingEnd, updateRoom, never a death screen); lifting and the first quest; a springboard solid from the side; the swinging meter, stepping off, a PERFECT, the rings steered through, the landing; the reel and the crate; staying where you land, then back to the pier; the Pump Streak; Auto Place; collecting the chest; all 15 panels; buying gear through the panel's own button and with the one-tap upgrade; the leap's Jump Power; no console errors | 62 passed, 0 failed |
| `node tests/prod.mjs` (after `npm run build`) | The production build served by the game's own server, real input only (no QA hooks). Desktop: clicking LIFT, holding W up the island and along the pier into the Leap Zone, Space to start the meter and again at the top, steering the flight, F to open the crate, Continue, every tile's panel, ESC, the menu, the Hut button. Phone with touch: LIFT, a tile and its X, the Leap button, LEAP then STOP at the top into a flight. No console errors | 27 passed, 0 failed |
| `node tests/screens.mjs` | Every mode (walking, Leap Zone, the meter, flying, the crate, the reel, the reveal, a panel) at 12 sizes: 390x844, 360x800, 375x667, 412x915, 320x568, 844x390, 667x375, 932x430, 820x1180, 1024x600, 1366x768, 1920x1080. Overlaps, cut-offs, Boxity's corner, 44 px touch targets, no console errors | 3342 passed, 0 failed (all 12 sizes) |
| `node tests/reconnect.mjs` | The server killed mid-game and a fresh one started on an empty disk: the Reconnecting sign comes up, then the game rejoins by itself (a drop that hasn't recovered in 9 s lets the old room go and resolves a new one). It is still playing, its progress restored from the browser's signed backup (sealed at least every 15 s without a database), and lifting works on the new server | 7 passed, 0 failed |
| `node tests/perf.mjs` (`FULL=1` for a full server) | Frame rates in every kind of scene, desktop, weak laptop and phone | see Graphics and performance |
| `node tests/audio-check.mjs` | Both songs render; every sound plays (99 calls); no console errors | passes |
| `node tests/critters-look.mjs` | Contact sheets of all 49 critters from four angles, portraits, the reveal, far views | screenshots checked |
| `node tests/look.mjs` | Quick screenshots: the spawn, the Leap Zone, a plot, the field | |
| `node tests/covers.mjs` | Renders the two store covers from the game | `covers/` |
| `node tests/setup-page.mjs` | Writes `bloxity-setup.html` | |

Browser suites take `TEST_PORT`, `VITE_PORT` and `OUT_DIR`. Run them one at a time unless you move their ports.

## Project layout

| Folder | What it is |
|---|---|
| `client/` | Vite + Three.js client |
| `server/` | Colyseus server: `LeapRoom.js` (the `island` room: moves and the move guard, lifting, the springboard and flights, landings and crates, critters and pedestals, the Shell Chest and offline earnings, gear, upgrades, boosts, rebirth, styles, quests, daily, gifts, the wheel, codes, rewarded ads, the Treasure Tide, the Crew Bonus, boards, bots), `bloxity.js` (token verify, ad verify, leaderboards, profile stats), `profiles.js` (MongoDB on Legion, a JSON file locally, guest adoption), `saves.js`, `stats.js`, `schema.js`, `static.js`, `legion-room-reporter.js` |
| `shared/` | `config.js`: zones, crates, critters, rarities, gear, upgrades, the distance and income formulas, rebirth, boosts, ad rewards, styles, trails, quests, dailies, gifts, the wheel, codes, `LEADERBOARDS`, the wire, the profile. `world.js`: where everything stands (the island, the plots and pedestals, the shops, the pier and Leap Zone, the field), walkable ground, colliders, a leap's path. `physics.js` |
| `tests/` | The suites above |
| `tools/` | `local-port.mjs`, the port picker `start-local.bat` uses |
| `covers/` | The two store covers (1920x1080, 800x800) |

Client files:

| File | What it holds |
|---|---|
| `main.js` | Boot, you (walking, lifting, the springboard, flights, landings, opening crates), other players, the camera, input, the network, the guide, the QA hooks |
| `world.js` | The island, the plots' huts and pedestals, the shops, the pier and springboards, the nine zones' scenery, the arches and posts, the sign sheet, the lagoon, the boards |
| `plots.js` | Who owns each plot (the signs), the critters on everyone's pedestals, padlocks, labels, your Collect pad |
| `crates.js` | The zones' crate models, crates dropping on the field, the reveal drawn over the game |
| `critters.js` | The 49 critters (38 body plans), their idle and reveal animations, portraits |
| `gear.js` | The 12 kinds of training gear; snapshots of models for the HUD's cards |
| `chars.js`, `avatar.js`, `animator.js` | Bloxity avatars (the character kit, every slot, custom characters) and the game's poses |
| `ui.js`, `index.html`, `padnav.js`, `gamepad.js` | The HUD, the power meter, the zone bar and rings, the reel and reveal, every panel; controller support |
| `rings.js` | The gold rings of your flight |
| `engine.js`, `fx.js`, `geo.js` | The renderer, the sky and its moods, the ground shader, quality; effects; the geometry kit and batching |
| `audio.js`, `asmr.js`, `asmr-worker.js` | Music and sounds |
| `bloxity.js`, `smooth.js`, `state.js`, `clock.js`, `shadows.js` | The Boxity SDK; others smoothed on the server's clock; your progress; the shaders' clock; contact shadows on Low |

## Deploying (prod + stage)

`.github/workflows/deploy.yml` deploys every push.
- `main` goes to the production channel and `dev` to the playtest channel. Every push goes to prod, and to stage too once the repo has
  `LEGION_DEPLOY_TOKEN_STAGE`. A manual run (Actions → Run workflow, `target`: staging or prod) deploys any branch to one platform.
- The platforms are separate matrix jobs (`fail-fast: false`), and a staging job reads only the stage token.
- There is one client build with no environment baked in. Server images are tagged per platform. `roomSize` is 12.
- Repository secrets: **`LEGION_DEPLOY_TOKEN`** from hosting.bloxity.io; optionally **`LEGION_DEPLOY_TOKEN_STAGE`** from
  hosting.stage.bloxity.io (docs.bloxity.io → Environments → Getting your game onto stage).
- The GHCR package `leap-loot-server` must be public, or Legion can't pull it (it is: the first run's image pulls without a login).

**Live:** https://leap-loot.play.bloxity.io. The repo is `asivixlp44-cmyk/leap-loot` (public), and every push to `main` redeploys.
The first deploy ran on 2026-12-02 and passed every step; the server answers `/health` with `db: true`. On the live site, as a guest,
with real key presses: warp to the Leap Zone, charge, launch, land, open the crate (Jump Power 0 to 12, Jumper Level 2, a new critter).
`bloxity-setup.html` has every field of Bloxity's Create New Game form with copy buttons, and the two covers.

Play stats are at `GET /api/stats?key=<stats key>&days=7` on the host. The key is in `server/STATS_KEY.local.txt` (git-ignored); only
its SHA-256 is in the code.

## Our own

The reference gave the genre and the loop: lift for power, jump for distance, a crate where you land, animals that earn money, rebirth.
Everything players see and hear is made for this game:
- the name, Shellby Island, the pier and the springboards;
- the nine zones and their names, the crates;
- all 49 critters;
- the training gear;
- the huts and shops;
- the HUD's art (its layout follows the usual one for games of this kind);
- the music and sounds;
- every word on screen.

The reference's names, zones, animals, art, wording and UI are not used anywhere.
