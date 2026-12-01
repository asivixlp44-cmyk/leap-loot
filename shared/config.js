// Leap Loot: the game's data and formulas, shared by the client and the server.
//
// THE LOOP. You live in a beach hut on Shellby Island, a sunny island ringed by a turquoise lagoon. Lift your training gear (a coconut
// dumbbell to start with) to build up Jump Power. Walk out along the pier to the LEAP ZONE at its end, tap as fast as you can to pump the
// giant spring, and you're flung north over the lagoon onto the Leap Field: a long chain of islands, each further one wilder than the
// last (Sandy Shallows, Palm Grove, Coral Reef ... Starfall Reef). The more Jump Power, the further you fly. Where you land, a crate
// drops out of the sky: the further the zone, the better the crate. Open it for a critter (a crab, a parrot, an octopus ... a Star
// Kraken), take it home and put it on a pedestal at your hut: it earns Shells every second into your hut's Shell Chest. Collect them,
// level your critters up, buy heavier gear, leap further, find rarer critters. Rebirth when you're strong enough: your Power and Shells
// start again, your critters and gear stay, and you earn more Shells and Power for good.
//
// Everything is bought with Shells or Gems, both earned in the game. There are no in-app purchases.
//
// UNITS. Distances in studs (1 world unit). Times in seconds unless a name says ms. The server's clock is the one that counts.
export const lookup = (o) => Object.assign(Object.create(null), o);

export const GAME_NAME = 'Leap Loot';
export const GAME_SLUG = 'leap-loot';

export const CFG = {
    maxPlayers: 12,
    // moving: base walk speed, gravity, the fastest fall, a hop's power (the jump button is a small hop: leaping is the Leap Zone's)
    walk: 18, grav: 110, fallMax: 210, hopV: 22, power: 44, airDash: 40,
    // ----- lifting (training): one lift per tap; the server takes at most one every liftGap seconds (a short burst is saved for a
    // network hiccup). Auto Lift lifts by itself, slower than tapping -----
    liftGap: 0.36, liftBurst: 4, autoLiftGap: 0.8,
    // ----- leaping. In the Leap Zone, the first press starts the power meter: it swings up and down (bottom to top in meterHalf seconds,
    // and back) until you press again, and you're launched with whatever it shows. Near the top (perfectAt, wider with the Sweet Spot
    // upgrade: perfectStep a level) it's a PERFECT leap: full power, and perfectK further. After meterMax seconds it stops by itself.
    // Auto Leap stops it around autoCharge -----
    meterHalf: 0.85, meterMax: 9, perfectAt: 0.955, perfectStep: 0.008, greatAt: 0.8, goodAt: 0.55, autoCharge: 0.62, perfectK: 1.08,
    // PERFECT leaps in a row: from the second on, each adds streakShells to the Shells inside the crate (up to streakMax of them)
    streakShells: 0.25, streakMax: 4,
    // ----- the flight: steer left and right (up to steerMax studs, steerSpeed a second) through the gold rings; each ring makes that
    // crate's Luck ringLuck better, and gives a few Shells (ringShells of the crate's) -----
    steerMax: 15, steerSpeed: 28, rings: 5, ringR: 4.4, ringLuck: 0.14, ringShells: 0.1,
    // ----- lifting in rhythm: a lift less than liftChain seconds after the last one builds your Pump Streak, +liftStep Jump Power a
    // lift for each step of it (up to liftCap). Auto Lift doesn't build it -----
    liftChain: 1.0, liftStep: 0.025, liftCap: 20,
    // ----- every leap trains you: landing gives Jump Power worth this many lifts (by how well you stopped the meter), and each ring you
    // fly through gives ringPower lifts' worth more; further zones train more: x (1 + zone x leapZone) -----
    // (and never less than leapMin Power: the first leaps with the first dumbbell go visibly further each time)
    leapPower: { perfect: 12, great: 9, good: 7, weak: 5 }, leapMin: { perfect: 22, great: 18, good: 15, weak: 12 }, ringPower: 1, leapZone: 1,
    // ----- your Jumper Level grows with the most Jump Power you've ever had (rebirths keep it): level n + 1 begins at
    // levelBase x (levelGrow^n - 1); each level walks levelSpeed faster, up to levelSpeedMax -----
    levelBase: 12, levelGrow: 1.55, levelSpeed: 0.02, levelSpeedMax: 0.6,
    // the shortest leap there is (you always clear the channel at the end of the pier)
    minLeap: 14,
    // after you land: the crate drops this long after, and you're sent home (if Auto Return is on) this long after it opens
    crateDrop: 0.55, autoBack: 2.4,
    // ----- income: your critters fill your hut's Shell Chest; it holds bankMins of your income (more with the Big Chest upgrade).
    // Away from the game, the chest keeps filling at offlineK of the rate, for up to offlineH hours (capped by the chest) -----
    bankMins: 20, offlineK: 0.5, offlineH: 2,
    // the Collect pad: step on it (within this radius of its middle) to empty your chest
    collectR: 4.2,
    // ----- boosts -----
    boostMins: 15, adBoostMins: 6,
    // the wheel: a spin every spinMins (up to spinMax waiting)
    spinMins: 8, spinMax: 3,
    // the Crew Bonus: every other real player in your server adds this much to your Shells and Power, up to sqMax
    sqEach: 0.05, sqMax: 0.25,
    // ----- Treasure Tide: every tideEvery seconds (on the server's clock) the tide turns gold for tideSecs: x2 Luck for everyone and
    // three times the Shells inside every crate -----
    tideEvery: 1500, tideSecs: 240, tideLuck: 2, tideShells: 3,
    // ----- the server keeps this many bots about when it's quiet (one leaves for every player who joins) -----
    bots: 2,
    // a crate's bonus Shells: this many seconds of a Common critter of its zone's income
    crateShells: 18,
    // the Shells a released critter is worth: this many seconds of its income
    releaseSecs: 45,
};

// ----- a hop: jump power -> height (studs) and take-off speed -----
export const jumpH = (p) => Math.max(0, p) * Math.max(0, p) / 392;
export const jumpV = (p) => Math.sqrt(2 * CFG.grav * jumpH(p));

// ===================================================================================================================================
// RARITIES
// ===================================================================================================================================
// w: base weight per 100,000 rolls. lk: how strongly Luck raises it (weight x luck^lk). inc: income multiplier. color: its colour on
// screen. A zone without a critter of some rarity simply never rolls it (the rest share its odds).
export const RARITIES = [
    { id: 'common', name: 'Common', w: 58000, lk: 0, inc: 1, color: '#c9d2de', glow: 0xc9d2de },
    { id: 'uncommon', name: 'Uncommon', w: 27000, lk: 0.3, inc: 1.6, color: '#6ef06a', glow: 0x6ef06a },
    { id: 'rare', name: 'Rare', w: 10500, lk: 0.6, inc: 2.7, color: '#3fb6ff', glow: 0x3fb6ff },
    { id: 'epic', name: 'Epic', w: 3600, lk: 1, inc: 4.6, color: '#b65cff', glow: 0xb65cff },
    { id: 'legendary', name: 'Legendary', w: 800, lk: 1, inc: 9, color: '#ffc42a', glow: 0xffc42a },
    { id: 'mythic', name: 'Mythic', w: 90, lk: 1, inc: 22, color: '#ff4f93', glow: 0xff4f93 },
    { id: 'secret', name: 'Secret', w: 10, lk: 1, inc: 60, color: '#ff6a3a', glow: 0xff6a3a },
];
export const RAR = lookup(Object.fromEntries(RARITIES.map((r, i) => [r.id, i])));

// ===================================================================================================================================
// THE ZONES of the Leap Field (north of the pier). d0: where the zone starts, in studs from the launch line (world.js LEAP_Z).
// inc: Shells a second of a Common critter from this zone (each further zone's critters earn several times more).
// crate: the crate that drops there. Colours for the ground and the props (world.js), the sky's mood while you're over it (engine.js
// MOODS), the crate's colours (crates.js). pow: about how much Jump Power a PERFECT leap needs to reach it (the HUD's hint; worked out
// from leapMax below, kept here so the screen can say it without the formula).
// ===================================================================================================================================
export const ZONES = [
    {
        id: 'shallows', name: 'Sandy Shallows', d0: 0, inc: 1, mood: 'day',
        ground: 0xf4dda4, ground2: 0xe9c98a, accent: 0x7fd6e8,
        crate: { name: 'Driftwood Crate', c1: 0xb98652, c2: 0x7a5232, c3: 0xe8d2a6, glow: 0xfff0c8 },
    },
    {
        id: 'palms', name: 'Palm Grove', d0: 60, inc: 2.6, mood: 'day',
        ground: 0x86c95a, ground2: 0x6fb44a, accent: 0xf2d79a,
        crate: { name: 'Palm Crate', c1: 0x8ac24a, c2: 0x5a8a2a, c3: 0xf4e2a0, glow: 0xd8ff9a },
    },
    {
        id: 'reef', name: 'Coral Reef', d0: 120, inc: 6.5, mood: 'day',
        ground: 0xbfe9dd, ground2: 0xa6dccf, accent: 0xff8a8a,
        crate: { name: 'Coral Crate', c1: 0xff8a8a, c2: 0xd8505a, c3: 0xfff0e0, glow: 0xffc0c8 },
    },
    {
        id: 'tidepools', name: 'Tide Pools', d0: 200, inc: 16, mood: 'day',
        ground: 0x7d8a96, ground2: 0x66727e, accent: 0x5ac8c8,
        crate: { name: 'Shell Crate', c1: 0x7ec8e8, c2: 0x3a7aa8, c3: 0xf8f4ff, glow: 0xc8f4ff },
    },
    {
        id: 'mangrove', name: 'Mangrove Marsh', d0: 300, inc: 40, mood: 'marsh',
        ground: 0x5e8a4e, ground2: 0x4a7440, accent: 0xd8f070,
        crate: { name: 'Mossy Crate', c1: 0x5a8a3a, c2: 0x3a5a26, c3: 0xd8e8a0, glow: 0xd8ff70 },
    },
    {
        id: 'volcano', name: 'Volcano Ridge', d0: 420, inc: 105, mood: 'volcano',
        ground: 0x463c40, ground2: 0x342c30, accent: 0xff6a1a,
        crate: { name: 'Magma Crate', c1: 0x3a2e30, c2: 0xff5a1a, c3: 0xffd23a, glow: 0xff8a2a },
    },
    {
        id: 'crystal', name: 'Crystal Cove', d0: 560, inc: 280, mood: 'crystal',
        ground: 0xb9aedc, ground2: 0xa196cc, accent: 0x7ae8ff,
        crate: { name: 'Crystal Crate', c1: 0x9a7ae8, c2: 0x5a3ab0, c3: 0xc8f4ff, glow: 0xc8a8ff },
    },
    {
        id: 'clouds', name: 'Cloud Atoll', d0: 720, inc: 760, mood: 'cloud',
        ground: 0xf6f8ff, ground2: 0xdfe6f8, accent: 0xffd24a,
        crate: { name: 'Cloud Crate', c1: 0xffffff, c2: 0xb8d0f0, c3: 0xffd24a, glow: 0xfff6c8 },
    },
    {
        id: 'starfall', name: 'Starfall Reef', d0: 900, inc: 2100, mood: 'star',
        ground: 0x2c2c66, ground2: 0x1e1e4a, accent: 0xffe24a,
        crate: { name: 'Star Crate', c1: 0x2a2a6a, c2: 0x8a5aff, c3: 0xffe24a, glow: 0xb8a0ff },
    },
];
// the Leap Field ends here (studs from the launch line): nobody leaps further than this
export const FIELD_LEN = 1240;
// the zone you land in at d studs from the launch line
export const zoneAt = (d) => { let z = 0; for (let i = 0; i < ZONES.length; i++) if (d >= ZONES[i].d0) z = i; return z; };

// ===================================================================================================================================
// CRITTERS: what crates hold. zone: which zone's crate; rar: RARITIES index. The look (client/src/critters.js): plan is the body plan,
// c1 its main colour, c2 the second (belly, wings, fins, mane), c3 the accents (beak, spots, horn, eyes' shine); size: how big (1 = a
// standard critter, about 3 studs tall); fly: it hovers over its pedestal (fish, birds, the sky whale); glow: it glows a little (drawn
// partly unlit: the volcano's, the crystals', the stars').
// Every zone holds a Common, an Uncommon, a Rare, an Epic and a Legendary; three zones a Mythic as well; the last one a Secret.
// ===================================================================================================================================
const C = (id, name, zone, rar, plan, c1, c2, c3, size, o) => ({ id, name, zone, rar, plan, c1, c2, c3, size, fly: !!(o && o.fly), glow: !!(o && o.glow) });
export const CRITTERS = [
    // Sandy Shallows
    C('crab', 'Sand Crab', 0, 0, 'crab', 0xf26a3a, 0xffd2a8, 0x2a1a14, 0.8),
    C('bunny', 'Beach Bunny', 0, 1, 'bunny', 0xf2dcb8, 0xffffff, 0xff9ab0, 0.85),
    C('gull', 'Seagull', 0, 2, 'gull', 0xffffff, 0x9aa6b4, 0xffb02a, 0.9, { fly: true }),
    C('turtle', 'Sea Turtle', 0, 3, 'turtle', 0x3aa888, 0x8a6a3a, 0xc8e8a8, 1),
    C('goldcrab', 'Golden Crab', 0, 4, 'crab', 0xffc42a, 0xfff0a0, 0x5a3a00, 1.05),
    // Palm Grove
    C('piglet', 'Tiki Piglet', 1, 0, 'pig', 0xffb8c0, 0xff9aa8, 0x7a4a2a, 0.9),
    C('gecko', 'Palm Gecko', 1, 1, 'lizard', 0x6ad84a, 0xd8f8a8, 0xff8a2a, 0.8),
    C('parrot', 'Parrot', 1, 2, 'parrot', 0xe83a3a, 0x2a8aff, 0xffd42a, 0.9, { fly: true }),
    C('monkey', 'Coco Monkey', 1, 3, 'monkey', 0x8a5a3a, 0xf0c8a0, 0x3a2a1a, 1),
    C('toucan', 'Royal Toucan', 1, 4, 'toucan', 0x1a1a24, 0xfff4e0, 0xff8a1a, 1, { fly: true }),
    // Coral Reef
    C('clownfish', 'Clownfish', 2, 0, 'fish', 0xff7a1a, 0xffffff, 0x1a1a24, 0.8, { fly: true }),
    C('starfish', 'Starfish', 2, 1, 'star', 0xff6a8a, 0xffd0d8, 0x8a2a4a, 0.8),
    C('seahorse', 'Seahorse', 2, 2, 'seahorse', 0xffd23a, 0xffa81a, 0x5a3a00, 0.9, { fly: true }),
    C('octopus', 'Octopus', 2, 3, 'octopus', 0xa04ad8, 0xe0b0ff, 0x2a1040, 1),
    C('prismfish', 'Prism Reef Fish', 2, 4, 'fish', 0x3ad8ff, 0xff5ad8, 0xffe24a, 1, { fly: true }),
    C('coraldragon', 'Coral Dragon', 2, 5, 'dragon', 0xff7a8a, 0xffe0b0, 0xff4a2a, 1.3, { fly: true }),
    // Tide Pools
    C('hermit', 'Hermit Crab', 3, 0, 'hermit', 0xe85a3a, 0xd8c0a0, 0x6a3a2a, 0.9),
    C('puffer', 'Pufferfish', 3, 1, 'puffer', 0xf4d888, 0xffffff, 0x6a5a2a, 0.9, { fly: true }),
    C('seal', 'Harbor Seal', 3, 2, 'seal', 0x9aa4ae, 0xd0d8e0, 0x2a2a30, 1),
    C('penguin', 'Rockhopper Penguin', 3, 3, 'penguin', 0x2a2e3a, 0xf8f8f4, 0xffd42a, 0.95),
    C('walrus', 'Walrus Chief', 3, 4, 'walrus', 0xa8784a, 0xd8b088, 0xfff8e8, 1.25),
    // Mangrove Marsh
    C('frog', 'Tree Frog', 4, 0, 'frog', 0x5ad84a, 0xd8ff9a, 0xff5a2a, 0.8),
    C('axolotl', 'Axolotl', 4, 1, 'axolotl', 0xffa8c8, 0xffd8e8, 0xff5a8a, 0.85),
    C('capybara', 'Capybara', 4, 2, 'capybara', 0xa87a4a, 0x8a5a32, 0x3a2a1a, 1.1),
    C('croc', 'Swamp Croc', 4, 3, 'croc', 0x4a8a3a, 0xc8d890, 0xfff4c0, 1.2),
    C('glowowl', 'Firefly Owl', 4, 4, 'owl', 0x6a5a8a, 0xd8f87a, 0xffe24a, 1, { fly: true, glow: true }),
    // Volcano Ridge
    C('lavalizard', 'Lava Lizard', 5, 0, 'lizard', 0xd8402a, 0xffb03a, 0x2a1010, 0.9, { glow: true }),
    C('magmacrab', 'Magma Crab', 5, 1, 'crab', 0x3a2a2a, 0xff6a1a, 0xffd23a, 1, { glow: true }),
    C('firefox', 'Fire Fox', 5, 2, 'fox', 0xff5a1a, 0xffd88a, 0x3a1010, 1),
    C('emberwolf', 'Ember Wolf', 5, 3, 'wolf', 0x3a3438, 0xff7a2a, 0xffd23a, 1.2, { glow: true }),
    C('phoenix', 'Sunfire Phoenix', 5, 4, 'phoenix', 0xff6a1a, 0xffd23a, 0xff2a2a, 1.2, { fly: true, glow: true }),
    C('volcanodragon', 'Volcano Dragon', 5, 5, 'dragon', 0x3a2a30, 0xff8a2a, 0xffd23a, 1.4, { fly: true, glow: true }),
    // Crystal Cove
    C('crystalbunny', 'Crystal Bunny', 6, 0, 'bunny', 0xc8b8ff, 0xffffff, 0x8a6aff, 0.9, { glow: true }),
    C('quartzturtle', 'Quartz Turtle', 6, 1, 'turtle', 0xb8f0ff, 0x8a8ab0, 0xe8d8ff, 1, { glow: true }),
    C('crystaldeer', 'Crystal Deer', 6, 2, 'deer', 0xd8c8ff, 0xffffff, 0x6ae8ff, 1.15, { glow: true }),
    C('amethystowl', 'Amethyst Owl', 6, 3, 'owl', 0x9a5ad8, 0xe8d0ff, 0x5ae8ff, 1, { fly: true, glow: true }),
    C('crystalunicorn', 'Crystal Unicorn', 6, 4, 'unicorn', 0xf0ecff, 0x9ae8ff, 0xd8a8ff, 1.3, { glow: true }),
    C('diamonddragon', 'Diamond Dragon', 6, 5, 'dragon', 0xd8f4ff, 0x9ad8ff, 0xffffff, 1.4, { fly: true, glow: true }),
    // Cloud Atoll
    C('cloudlamb', 'Cloud Lamb', 7, 0, 'lamb', 0xffffff, 0xb8c8e8, 0x8a9ab8, 1),
    C('puffpup', 'Puff Pup', 7, 1, 'dog', 0xfff8f0, 0xffd8e8, 0x9ab8e8, 0.95),
    C('pegasus', 'Pegasus', 7, 2, 'pegasus', 0xfdfbff, 0xb8d8ff, 0xffd24a, 1.3, { fly: true }),
    C('skywhale', 'Sky Whale', 7, 3, 'whale', 0x6ab4ff, 0xe8f4ff, 0x2a4a8a, 1.4, { fly: true }),
    C('rainbowunicorn', 'Rainbow Unicorn', 7, 4, 'unicorn', 0xffffff, 0xff7ad8, 0x7ae8ff, 1.3),
    // Starfall Reef
    C('starjelly', 'Star Jelly', 8, 0, 'jelly', 0xa87aff, 0xffd8ff, 0x5ae8ff, 0.9, { fly: true, glow: true }),
    C('cometcat', 'Comet Cat', 8, 1, 'cat', 0x2a2a5e, 0x8ad8ff, 0xffe24a, 0.95, { glow: true }),
    C('narwhal', 'Nebula Narwhal', 8, 2, 'narwhal', 0x4a3a8a, 0xd8b8ff, 0xfff4c0, 1.3, { fly: true, glow: true }),
    C('manta', 'Galaxy Manta', 8, 3, 'manta', 0x1a1a4a, 0x8a5aff, 0x5ae8ff, 1.4, { fly: true, glow: true }),
    C('cosmiclion', 'Cosmic Lion', 8, 4, 'lion', 0x3a2a7a, 0xff8ad8, 0xffe24a, 1.3, { glow: true }),
    C('kraken', 'Star Kraken', 8, 6, 'octopus', 0x1a103a, 0xff5ad8, 0x5affe8, 1.6, { glow: true }),
];
export const critterById = lookup(Object.fromEntries(CRITTERS.map((c) => [c.id, c])));
export const crittersOfZone = (z) => CRITTERS.filter((c) => c.zone === z);
// a zone's Index set: its critters from Common to Legendary (Mythics and Secrets are bonus finds, not needed to complete it)
export const setOfZone = (z) => CRITTERS.filter((c) => c.zone === z && c.rar <= RAR.legendary);

// ----- a critter's income (Shells a second), its level-ups and what it's worth released -----
export const LV_MAX = 25;
export const levelMult = (lv) => 1 + 0.22 * (Math.max(1, Math.min(LV_MAX, lv | 0)) - 1);
// base: level 1, no boosts
export const critterBase = (sp) => { const c = critterById[sp]; return c ? ZONES[c.zone].inc * RARITIES[c.rar].inc : 0; };
export const critterInc = (sp, lv) => critterBase(sp) * levelMult(lv);
// Shells to take it from level lv to lv + 1
export const levelCost = (sp, lv) => Math.ceil(critterBase(sp) * 32 * Math.pow(1.36, Math.max(1, lv | 0) - 1));
export const releaseValue = (sp, lv) => Math.max(1, Math.round(critterInc(sp, lv) * CFG.releaseSecs));

// ===================================================================================================================================
// JUMP POWER -> HOW FAR. leapMax: the furthest a full meter takes you with Power p (a PERFECT leap adds perfectK on top). The meter
// decides how much of your Power goes into the leap (an empty one 12% of it, a full one all of it), so pumping hard is worth the same at
// every zone (Auto Leap's 55% is worth about a zone less). Power grows into the millions and billions; the distance grows with its
// digits, so every zone takes about eight times the Power of the one before it (Palm Grove ~120, Coral Reef ~1K, Tide Pools ~8K,
// Mangrove Marsh ~60K ...).
// ===================================================================================================================================
export const leapMax = (p) => 4 + 12 * Math.pow(Math.log10(1 + Math.max(0, p || 0)), 2);
export const chargePower = (k) => 0.12 + 0.88 * Math.max(0, Math.min(1, k || 0));
export const leapDist = (p, charge) => {
    const k = Math.max(0, Math.min(1, charge || 0));
    // (never past the star monument at the far end)
    return Math.max(CFG.minLeap, Math.min(FIELD_LEN - 50, leapMax(Math.max(0, p || 0) * chargePower(k)) * (k >= 0.999 ? CFG.perfectK : 1)));
};
// the Power a PERFECT leap needs to reach d studs (the inverse of the above: the HUD's "next zone at" hint)
export const powerFor = (d) => { const m = d / CFG.perfectK; if (m <= 4) return 0; return Math.ceil(Math.pow(10, Math.sqrt((m - 4) / 12)) - 1); };
// the flight: how long it takes (s) and how high it peaks (studs over the ground)
export const leapSecs = (d) => Math.min(7.2, 1.35 + Math.sqrt(Math.max(0, d)) * 0.165);
export const leapApex = (d) => Math.min(250, 7 + d * 0.21);
// the power meter t seconds after it started: 0 at the bottom, 1 at the top (after meterHalf), down again, and so on
export const meterValue = (t) => (1 - Math.cos(Math.PI * Math.max(0, t || 0) / CFG.meterHalf)) / 2;
// how high counts as PERFECT (the Sweet Spot upgrade lowers it)
export const perfectAt = (p) => CFG.perfectAt - CFG.perfectStep * upLevel(p, 'tap');
// what a meter stopped at v gives: { charge (what leapDist takes, 0..1), perfect, grade: 'perfect' | 'great' | 'good' | 'weak' }
export function gradeLeap(p, v, auto) {
    v = Math.max(0, Math.min(1, v || 0));
    if (auto) v = Math.min(v, CFG.autoCharge + 0.08);
    else if (v >= perfectAt(p) - 1e-9) return { charge: 1, perfect: true, grade: 'perfect' };
    return { charge: v, perfect: false, grade: v >= CFG.greatAt ? 'great' : v >= CFG.goodAt ? 'good' : 'weak' };
}
// the Pump Streak's boost on a lift (n lifts in rhythm so far)
export const zoneTraining = (zone) => 1 + Math.max(0, zone | 0) * CFG.leapZone;
export const leapGain = (p, grade, zone, x2, crew) => Math.max(CFG.leapMin[grade] || CFG.leapMin.weak, liftGain(p, x2, crew) * (CFG.leapPower[grade] || CFG.leapPower.weak) * zoneTraining(zone));
export const levelOf = (p) => 1 + Math.floor(Math.log(1 + Math.max(0, (p && p.topPower) || 0) / CFG.levelBase) / Math.log(CFG.levelGrow) + 1e-9);
// the Jump Power level l begins at
export const levelAt = (l) => CFG.levelBase * (Math.pow(CFG.levelGrow, Math.max(1, l) - 1) - 1);
export const levelSpeed = (l) => Math.min(CFG.levelSpeedMax, (Math.max(1, l) - 1) * CFG.levelSpeed);
export const walkMult = (p) => (1 + 0.05 * upLevel(p, 'walk')) * (1 + levelSpeed(levelOf(p)));
export const streakMult = (n) => 1 + CFG.liftStep * Math.max(0, Math.min(CFG.liftCap, n | 0));
// the Shells boost of a crate won by a PERFECT leap streak of n
export const leapStreakMult = (n) => 1 + CFG.streakShells * Math.max(0, Math.min(CFG.streakMax, (n | 0) - 1));

// ===================================================================================================================================
// TRAINING GEAR: what you lift. power: Jump Power one lift gives (before boosts). cost in Shells; reb: rebirths needed to buy it.
// look: the model's colours (client/src/gear.js draws them by id)
// ===================================================================================================================================
export const GEAR = [
    { id: 'coconut', name: 'Coconut Dumbbell', cost: 0, power: 1, reb: 0, c1: 0x8a5a32, c2: 0xf4ead8 },
    { id: 'driftwood', name: 'Driftwood Bar', cost: 400, power: 3, reb: 0, c1: 0xb48a5a, c2: 0x6a4a2a },
    { id: 'pebble', name: 'Pebble Kettlebell', cost: 4000, power: 8, reb: 0, c1: 0x9aa0a8, c2: 0x5a6068 },
    { id: 'anchor', name: 'Rusty Anchor', cost: 15000, power: 28, reb: 0, c1: 0x8a5a3a, c2: 0x4a3a32 },
    { id: 'coralbar', name: 'Coral Barbell', cost: 60000, power: 90, reb: 0, c1: 0xff8a8a, c2: 0xfff0e0 },
    { id: 'chest', name: 'Pirate Chest', cost: 500000, power: 220, reb: 1, c1: 0x8a5a2a, c2: 0xffc42a },
    { id: 'cannon', name: 'Iron Cannon', cost: 3.5e6, power: 600, reb: 1, c1: 0x3a3c44, c2: 0x8a6a3a },
    { id: 'lava', name: 'Lava Boulder', cost: 2.5e7, power: 1700, reb: 2, c1: 0x3a2a2a, c2: 0xff6a1a },
    { id: 'crystalw', name: 'Crystal Weights', cost: 1.8e8, power: 4800, reb: 3, c1: 0xb89aff, c2: 0x7ae8ff },
    { id: 'cloudbar', name: 'Cloud Barbell', cost: 1.3e9, power: 13500, reb: 4, c1: 0xffffff, c2: 0xffd24a },
    { id: 'comet', name: 'Comet Dumbbells', cost: 1e10, power: 38000, reb: 5, c1: 0x2a2a6a, c2: 0x7ae8ff },
    { id: 'galaxy', name: 'Galaxy Barbell', cost: 7.5e10, power: 110000, reb: 6, c1: 0x1a1040, c2: 0xff5ad8 },
];

// ===================================================================================================================================
// UPGRADES (Shells). Each has levels up to max; cost(n) = base x grow^n for the next level when you have n.
// ===================================================================================================================================
export const UPGRADES = [
    { id: 'walk', name: 'Flip-Flops', text: '+5% walking speed', icon: 'walk', base: 150, grow: 1.7, max: 10 },
    { id: 'tap', name: 'Sweet Spot', text: 'The PERFECT zone on the power meter gets wider', icon: 'tap', base: 260, grow: 1.9, max: 8 },
    { id: 'luck', name: 'Lucky Shell', text: '+8% Luck in every crate', icon: 'luck', base: 600, grow: 1.85, max: 10 },
    { id: 'slots', name: 'Hut Extension', text: '+1 pedestal at your hut', icon: 'slot', base: 2500, grow: 7, max: 3 },
    { id: 'bag', name: 'Bigger Backpack', text: '+10 critters you can carry', icon: 'bag', base: 400, grow: 2, max: 6 },
    { id: 'chest', name: 'Big Shell Chest', text: 'Your chest holds 10 more minutes of Shells', icon: 'chest', base: 900, grow: 2.2, max: 6 },
];
export const upgradeById = lookup(Object.fromEntries(UPGRADES.map((u) => [u.id, u])));
export const upLevel = (p, id) => (p && p.ups && p.ups[id]) || 0;
export const upgradeCost = (u, n) => Math.round(u.base * Math.pow(u.grow, n));

// ===================================================================================================================================
// REBIRTH: once your Jump Power reaches rebirthNeed, rebirth: Power and Shells start again (critters, gear, Gems, upgrades, the Index
// stay), and you earn x(1 + 0.5 per rebirth) Shells and Power for good, +1 pedestal for each of your first 3 rebirths, and Gems.
// ===================================================================================================================================
export const rebirthNeed = (r) => Math.round(75000 * Math.pow(8, r || 0));
export const rebirthMult = (r) => 1 + 0.5 * (r || 0);
export const rebirthGems = (r) => 15 + 10 * (r || 0);
export const rebirthPct = (p) => Math.min(100, Math.floor((p.power || 0) / rebirthNeed(p.rebirths) * 100));

// pedestals at your hut: 6, +1 per Hut Extension, +1 for each of your first 3 rebirths (12 at most)
export const SLOTS_BASE = 6, SLOTS_MAX = 12;
export const slotsOf = (p) => Math.min(SLOTS_MAX, SLOTS_BASE + upLevel(p, 'slots') + Math.min(3, (p && p.rebirths) || 0));
// critters you can carry (placed ones included)
export const bagOf = (p) => 30 + 10 * upLevel(p, 'bag');
// how many minutes of income your Shell Chest holds
export const chestMins = (p) => CFG.bankMins + 10 * upLevel(p, 'chest');

// ----- the Index: every critter you've ever found. A zone's set complete (its Common to Legendary): +10% Shells for good, and Gems -----
export const setsDone = (idx) => { let n = 0; for (let z = 0; z < ZONES.length; z++) if (setOfZone(z).every((c) => idx && idx[c.id])) n++; return n; };
export const setGems = (z) => 10 + 10 * z;
export const indexCount = (idx) => (idx ? CRITTERS.filter((c) => idx[c.id]).length : 0);

// ===================================================================================================================================
// MULTIPLIERS. Everything that scales Power from a lift, Shells from critters, and Luck in a crate. x2: { p, s, l } are your x2 boosts
// running (booleans); crew: other real players in your server; tide: a Treasure Tide is on.
// ===================================================================================================================================
export const crewOf = (others) => Math.min(CFG.sqMax, Math.max(0, others | 0) * CFG.sqEach);
export const powerMult = (p, x2, crew) => rebirthMult(p.rebirths) * (x2 && x2.p ? 2 : 1) * (1 + (crew || 0));
export const liftGain = (p, x2, crew) => (GEAR[p.gear | 0] || GEAR[0]).power * powerMult(p, x2, crew);
export const shellMult = (p, x2, crew) => rebirthMult(p.rebirths) * (x2 && x2.s ? 2 : 1) * (1 + (crew || 0)) * (1 + 0.1 * setsDone(p.index));
export const luckOf = (p, x2, tide) => (1 + 0.08 * upLevel(p, 'luck')) * (x2 && x2.l ? 2 : 1) * (tide ? CFG.tideLuck : 1);
// your whole income, Shells a second (the critters on your pedestals, times everything above)
export function incomeOf(p, x2, crew) {
    let s = 0;
    for (const id of p.placed || []) { if (id === null || id === undefined || id < 0) continue; const c = (p.critters || []).find((k) => k.id === id); if (c) s += critterInc(c.sp, c.lv); }
    return s * shellMult(p, x2, crew);
}

// ----- rolling a crate (the server rolls; the screen shows the odds). luck >= 1. Returns the CRITTERS id -----
export function oddsOf(zone, luck) {
    const pool = crittersOfZone(zone), out = [];
    let sum = 0;
    for (const c of pool) { const r = RARITIES[c.rar], w = r.w * Math.pow(Math.max(1, luck || 1), r.lk); out.push({ id: c.id, rar: c.rar, w }); sum += w; }
    for (const o of out) o.p = o.w / sum;
    return out;
}
export function rollCritter(zone, luck, rnd) {
    const odds = oddsOf(zone, luck);
    let x = (rnd || Math.random)();
    for (const o of odds) { if (x < o.p) return o.id; x -= o.p; }
    return odds[0].id;
}
// the bonus Shells a crate holds (before your Shells multiplier; three times during a Treasure Tide)
export const crateShells = (zone, tide) => Math.round(ZONES[zone].inc * CFG.crateShells * (tide ? CFG.tideShells : 1));
// Treasure Tide on the server's clock: on while (now % every) < secs. Returns { on, left (s), next (s until the next one) }
export function tideAt(ms) {
    const s = Math.floor(ms / 1000), ph = s % CFG.tideEvery;
    return ph < CFG.tideSecs ? { on: true, left: CFG.tideSecs - ph, next: CFG.tideEvery - ph } : { on: false, left: 0, next: CFG.tideEvery - ph };
}

// ===================================================================================================================================
// BOOSTS for Gems (and rewarded ads): x2 Shells, x2 Power, x2 Luck, and a Lucky Crate (a crate of your furthest zone, at your hut)
// ===================================================================================================================================
export const BOOSTS = [
    { id: 's', name: 'x2 Shells', text: 'Double Shells from your critters', gems: 30, mins: 15, color: '#ffd23a' },
    { id: 'p', name: 'x2 Power', text: 'Double Jump Power from every lift', gems: 25, mins: 15, color: '#ff7a3a' },
    { id: 'l', name: 'x2 Luck', text: 'Rarer critters in every crate', gems: 25, mins: 15, color: '#6ef06a' },
];
export const LUCKY_CRATE_GEMS = 40;
// rewarded ads: placement names (lowercase, digits and hyphens) and what each gives
export const AD_REWARDS = lookup({
    'x2-luck': { boost: 'l', mins: 6, text: 'x2 Luck for 6 minutes' },
    'x2-shells': { boost: 's', mins: 6, text: 'x2 Shells for 6 minutes' },
    'free-crate': { crate: 1, text: 'A free crate from your furthest zone' },
});

// ===================================================================================================================================
// LEAP STYLES (how you fly: Shells, the last ones Gems) and TRAILS (what streams behind you)
// ===================================================================================================================================
export const STYLES = [
    { id: 'hero', name: 'Superhero', cost: 0 },
    { id: 'ball', name: 'Cannonball', cost: 1500 },
    { id: 'star', name: 'Starfish', cost: 18000 },
    { id: 'flip', name: 'Front Flips', cost: 160000 },
    { id: 'screw', name: 'Corkscrew', cost: 1.4e6 },
    { id: 'rocket', name: 'Rocket', gems: 150 },
];
export const TRAILS = [
    { id: 'none', name: 'No Trail', cost: 0, c1: 0xffffff, c2: 0xffffff },
    { id: 'breeze', name: 'Sea Breeze', cost: 400, c1: 0x7ae8ff, c2: 0xffffff },
    { id: 'coral', name: 'Coral Glow', cost: 4500, c1: 0xff8aa8, c2: 0xffd8c8 },
    { id: 'sunset', name: 'Sunset', cost: 45000, c1: 0xff8a2a, c2: 0xff3a7a },
    { id: 'lava', name: 'Lava Stream', cost: 420000, c1: 0xff4a1a, c2: 0xffd23a },
    { id: 'aurora', name: 'Aurora', gems: 90, c1: 0x5affb8, c2: 0x8a5aff },
    { id: 'rainbow', name: 'Rainbow', gems: 220, c1: 0xff5a5a, c2: 0x5a8aff, rainbow: true },
];

// ----- titles under your name: from the furthest zone you've landed in -----
export const TITLES = ['Puddle Hopper', 'Sand Skipper', 'Palm Vaulter', 'Reef Leaper', 'Tide Jumper', 'Marsh Bounder', 'Lava Leaper', 'Crystal Soarer', 'Cloud Glider', 'Star Diver'];
export const titleOf = (p) => TITLES[Math.max(0, Math.min(TITLES.length - 1, ((p && p.bestZone) ?? -1) + 1))];

// ===================================================================================================================================
// REWARDS. A reward is { shells, gems, spins, crate, boost: { s|p|l: minutes } }. Shells in a reward grow with how far you've got:
// rewardShells(r.shells, p) = r.shells seconds of a Common critter of your furthest zone, x your Shells multiplier (so a reward is always
// worth having, early or late).
// ===================================================================================================================================
export const rewardShells = (n, p) => (n ? Math.max(1, Math.round(n * ZONES[Math.max(0, (p && p.bestZone) || 0)].inc * Math.max(1, rebirthMult(p && p.rebirths)) * 4)) : 0);

// the wheel: one spin's prizes (w: weight)
export const SPIN = [
    { w: 24, r: { shells: 60 }, text: 'Shells', color: '#ffd23a' },
    { w: 16, r: { gems: 5 }, text: '5 Gems', color: '#b65cff' },
    { w: 14, r: { shells: 200 }, text: 'Big Shells', color: '#ff9a1a' },
    { w: 12, r: { boost: { l: 10 } }, text: 'x2 Luck', color: '#6ef06a' },
    { w: 10, r: { boost: { p: 10 } }, text: 'x2 Power', color: '#ff7a3a' },
    { w: 9, r: { crate: 1 }, text: 'Free Crate', color: '#3fb6ff' },
    { w: 8, r: { gems: 15 }, text: '15 Gems', color: '#7a4aff' },
    { w: 7, r: { shells: 700 }, text: 'Huge Shells', color: '#ff4f93' },
];

// ----- daily tasks (5 a day, the same for everyone that day) -----
// kind: what's counted that day. n: how many. Rewards: gems + shells (rewardShells)
export const TASKS = lookup({
    leaps: { text: 'Leap 20 times', icon: 'leap', n: 20, gems: 6, shells: 80 },
    rings: { text: 'Fly through 20 gold rings', icon: 'ring', n: 20, gems: 7, shells: 90 },
    crates: { text: 'Open 15 crates', icon: 'crate', n: 15, gems: 6, shells: 80 },
    lifts: { text: 'Lift 400 times', icon: 'lift', n: 400, gems: 5, shells: 60 },
    perfect: { text: 'Land 5 PERFECT leaps', icon: 'star', n: 5, gems: 6, shells: 60 },
    levels: { text: 'Level up critters 8 times', icon: 'up', n: 8, gems: 5, shells: 60 },
    collects: { text: 'Collect your Shell Chest 6 times', icon: 'chest', n: 6, gems: 5, shells: 60 },
    spins: { text: 'Spin the Lucky Wheel twice', icon: 'wheel', n: 2, gems: 5, shells: 40 },
    rare: { text: 'Find 3 Rare or better critters', icon: 'gem', n: 3, gems: 8, shells: 100 },
});
const TASK_POOL = ['crates', 'lifts', 'perfect', 'levels', 'collects', 'spins', 'rare', 'rings'];
export const TASKS_N = 5;
export const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
export const dayLeft = (ms) => 86400 - Math.floor(ms / 1000) % 86400;
export function tasksFor(day) {
    let h = 2166136261;
    for (let i = 0; i < day.length; i++) { h ^= day.charCodeAt(i); h = Math.imul(h, 16777619); }
    const r = rngFrom(h >>> 0), pool = TASK_POOL.slice(), out = ['leaps'];
    while (out.length < TASKS_N) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
    return out;
}

// ----- quests: always a next goal (the line at the top of the screen); each pays as soon as it's done -----
// kind: what's counted (lifts, power (now), leaps, crates, placed (critters on pedestals now), collects, gear (the best gear owned: its
// index), zone (the furthest zone landed in: its index + 1), levels (critter level-ups), spins, index (critters discovered), ups
// (upgrade levels bought), sets (Index sets complete), rebirths, legend (Legendary or better found), atStrip (stood in the Leap Zone))
export const QUESTS = [
    { kind: 'atStrip', n: 1, text: 'Walk out along the pier to the LEAP ZONE', gems: 2 },
    { kind: 'leaps', n: 1, text: 'Press LEAP, then STOP the meter at the top!', shells: 8 },
    { kind: 'crates', n: 1, text: 'Open the crate where you landed', gems: 2 },
    { kind: 'power', n: 40, text: 'Reach 40 Jump Power: every leap trains you', shells: 10 },
    { kind: 'lifts', n: 10, text: 'Tap LIFT 10 times to jump even further', shells: 10 },
    { kind: 'zone', n: 2, text: 'Land in the Palm Grove', gems: 3 },
    { kind: 'gear', n: 1, text: 'Get the Driftwood Bar: x3 Power from every leap', shells: 15 },
    { kind: 'placed', n: 1, text: 'Put a critter on a pedestal at your hut', shells: 10 },
    { kind: 'collects', n: 1, text: 'Collect the Shells in your Shell Chest', gems: 2 },
    { kind: 'crates', n: 5, text: 'Open 5 crates', shells: 20 },
    { kind: 'levels', n: 1, text: 'Level up a critter', gems: 2 },
    { kind: 'placed', n: 4, text: 'Fill 4 pedestals at your hut', shells: 25 },
    { kind: 'power', n: 300, text: 'Reach 300 Jump Power', gems: 3 },
    { kind: 'zone', n: 3, text: 'Land on the Coral Reef', shells: 40 },
    { kind: 'gear', n: 2, text: 'Buy the Pebble Kettlebell', gems: 4 },
    { kind: 'spins', n: 1, text: 'Spin the Lucky Wheel', shells: 30 },
    { kind: 'leaps', n: 15, text: 'Leap 15 times', gems: 3 },
    { kind: 'ups', n: 1, text: 'Buy an upgrade at the Upgrade Hut', shells: 40 },
    { kind: 'power', n: 1200, text: 'Reach 1,200 Jump Power', gems: 5 },
    { kind: 'zone', n: 4, text: 'Land in the Tide Pools', shells: 60 },
    { kind: 'index', n: 8, text: 'Discover 8 different critters', gems: 5 },
    { kind: 'gear', n: 3, text: 'Buy the Rusty Anchor', shells: 60 },
    { kind: 'placed', n: 6, text: 'Fill all 6 pedestals', gems: 5 },
    { kind: 'crates', n: 30, text: 'Open 30 crates', shells: 80 },
    { kind: 'power', n: 13000, text: 'Reach 13,000 Jump Power', gems: 8 },
    { kind: 'zone', n: 5, text: 'Land in the Mangrove Marsh', shells: 90 },
    { kind: 'sets', n: 1, text: 'Complete a zone in your Index', gems: 10 },
    { kind: 'rebirths', n: 1, text: 'REBIRTH: more Shells and Power for good!', gems: 15 },
    { kind: 'gear', n: 4, text: 'Buy the Coral Barbell', shells: 120 },
    { kind: 'levels', n: 40, text: 'Level up critters 40 times', gems: 8 },
    { kind: 'power', n: 150000, text: 'Reach 150,000 Jump Power', gems: 10 },
    { kind: 'zone', n: 6, text: 'Land on Volcano Ridge', shells: 160 },
    { kind: 'gear', n: 5, text: 'Buy the Pirate Chest', gems: 12 },
    { kind: 'crates', n: 120, text: 'Open 120 crates', shells: 200 },
    { kind: 'rebirths', n: 2, text: 'Rebirth twice', gems: 20 },
    { kind: 'legend', n: 1, text: 'Find a Legendary critter', gems: 20 },
    { kind: 'zone', n: 7, text: 'Land in Crystal Cove', gems: 25 },
    { kind: 'index', n: 25, text: 'Discover 25 different critters', shells: 300 },
    { kind: 'rebirths', n: 3, text: 'Rebirth 3 times', gems: 30 },
    { kind: 'zone', n: 8, text: 'Land on the Cloud Atoll', gems: 40 },
    { kind: 'sets', n: 5, text: 'Complete 5 zones in your Index', gems: 40 },
    { kind: 'zone', n: 9, text: 'Land on Starfall Reef', gems: 60 },
    { kind: 'rebirths', n: 6, text: 'Rebirth 6 times', gems: 60 },
    { kind: 'index', n: 49, text: 'Discover every critter there is', gems: 200 },
];

// ----- the 7-day daily reward, playtime gifts (minutes into this visit), codes -----
export const DAILY = [
    { shells: 25 }, { spins: 2 }, { gems: 10 }, { boost: { l: 15 } }, { shells: 400 }, { boost: { p: 15 } }, { gems: 30, crate: 1 },
];
export function dailyStatus(d, now) {
    const today = dayKey(now), yest = dayKey(now - 86400000);
    if (!d || !d.last) return { can: true, day: 0, streak: 0 };
    if (d.last === today) return { can: false, day: d.streak % 7, streak: d.streak };
    const streak = d.last === yest ? d.streak : 0;
    return { can: true, day: streak % 7, streak };
}
export const GIFTS = [
    { min: 2, r: { shells: 40 } }, { min: 5, r: { gems: 5 } }, { min: 9, r: { spins: 1 } }, { min: 14, r: { crate: 1 } }, { min: 20, r: { shells: 200 } },
    { min: 30, r: { boost: { l: 10 } } }, { min: 45, r: { gems: 15 } }, { min: 60, r: { crate: 1, shells: 300 } }, { min: 80, r: { boost: { s: 15 } } },
    { min: 100, r: { gems: 20 } }, { min: 120, r: { shells: 1500, gems: 25 } },
];
export const CODES = lookup({
    LEAPLOOT: { shells: 60 }, SPLASH: { gems: 5 }, CRATES: { crate: 1 }, ALOHA: { spins: 2 }, COCONUT: { boost: { p: 10 } }, BLOXITY: { spins: 2 }, LEGION: { gems: 5 },
});
export function rewardText(r, p) {
    if (!r) return '';
    const b = r.boost || {};
    return [
        r.shells ? fmt(rewardShells(r.shells, p)) + ' Shells' : '', r.gems ? r.gems + ' Gems' : '', r.spins ? r.spins + (r.spins > 1 ? ' spins' : ' spin') : '',
        r.crate ? (r.crate > 1 ? r.crate + ' crates' : 'a crate') : '', b.s ? 'x2 Shells ' + b.s + ' min' : '', b.p ? 'x2 Power ' + b.p + ' min' : '', b.l ? 'x2 Luck ' + b.l + ' min' : '',
    ].filter(Boolean).join(' + ');
}

// ===================================================================================================================================
// BOXITY LEADERBOARDS (declared by the client right after init; the server reports the scores from server-owned state). The first
// declaration creates a board; later edits happen in the Boxity dashboard, so these ids and settings are permanent.
// ===================================================================================================================================
export const LEADERBOARDS = [
    { id: 'jump', label: 'Longest Jump', order: 'desc', mode: 'best', format: 'number', reset: 'weekly' },
    { id: 'power', label: 'Jump Power', order: 'desc', mode: 'best', format: 'compact', reset: 'none' },
    { id: 'shells', label: 'Shells Earned', order: 'desc', mode: 'sum', format: 'compact', reset: 'weekly' },
    { id: 'crates', label: 'Crates Opened', order: 'desc', mode: 'sum', format: 'number', reset: 'weekly' },
];

export const BOT_NAMES = [
    'CocoKai', 'ShellyMae', 'TikiTom', 'ReefRio', 'PalmPia', 'DriftDex', 'CoralCam', 'SandySu', 'WaveWes', 'LagoonLu',
    'CrabbyCal', 'TideTess', 'SurfSam', 'BreezyBo', 'PuffPip', 'MangoMo', 'LeapLeo', 'HopHana', 'SplashSid', 'GullGus',
];

// ===================================================================================================================================
// THE WIRE: every message, both ways. (c->s: the client sends it; s->c: the server sends it.) Numbers are rounded before they're sent.
// ===================================================================================================================================
//   c->s join options        { uid, name, token, av, save }  (uid: this browser's own id; token: the Boxity game token, verified on the
//                            server; av: packed avatar; save: the signed backup the server last gave this browser)
//   c->s move                { x, y, z, ry, a, v, ts }  a: 0 idle, 1 run, 2 air, 3 lift, 4 on a springboard, 5 flying; v: ground
//                            speed (in a flight, x is where you've steered to: within CFG.steerMax of your take-off)
//   c->s lift                { auto }  one lift (the server counts at most one per CFG.liftGap, a burst of liftBurst saved); taps in
//                            rhythm build the Pump Streak (auto: Auto Lift, no streak)
//   c->s charge              {}  LEAP pressed in the Leap Zone: the power meter starts (the server checks you stand in the zone)
//   c->s cancel              {}  stepped off the springboard before stopping it
//   c->s leap                { t, x, auto }  the meter stopped t seconds after it started, on the springboard at x (auto: Auto Leap
//                            stopped it, capped). The server checks t against its own clock, works out the grade and distance from your
//                            Power, and answers leapGo
//   s->c leapGo              { x, z, d, secs, apex, at, v, charge, perfect, grade, streak, zone, cid }  where you take off (x, z: the
//                            springboard, the launch line), how far (d), how long and high the flight is, when it started (server ms), the
//                            meter (v, grade), your PERFECT streak, the zone you'll land in, the crate's id. Everyone else sees it through
//                            your PlayerState.leap
//   c->s ring                { cid, i, off }  flew through ring i of that flight (shared/world.js ringsOf), off studs to the side: once
//                            each, not before the flight can have reached it. s->c ring { cid, i, n, shells, gain, power } (gain: the Jump
//                            Power the ring trained, more for a flight landing further)
//   s->c crate               { cid, zone, x, z, tide, hut, best, newZone, rings, streak, gain, power }  your crate has dropped where you
//                            landed (gain: the Jump Power the leap trained), or at your hut: a Lucky Crate, a free one from the wheel,
//                            a gift, a code, an ad
//   c->s open                { cid }  open it: s->c opened { cid, c: { id, sp, lv }, isNew, shells, sold, rings, streak }  (the critter
//                            is rolled now, luckier for each ring; sold: your backpack was full, so it went for its Shells)
//   c->s back                { to }  'hut' | 'strip' | 'shops' | 'plaza': warp there (a fade); the server moves you first
//   c->s place               { id, slot }  a critter (by its id) onto pedestal slot (another one there goes back to the backpack)
//   c->s unplace             { slot }   c->s placeBest {}   c->s levelUp { id }   c->s release { id }
//   c->s collect             {}  empty your Shell Chest (you're on your Collect pad)
//   c->s buyGear { i }   c->s equipGear { i }   c->s buyUp { id }   c->s boost { id }   c->s luckyCrate {}   c->s rebirth {}
//   c->s buyStyle { kind: 'style'|'trail', id }   c->s useStyle { kind, id }
//   c->s spin {}   c->s daily {}   c->s gift { i }   c->s task { id }   c->s code { code }
//   c->s ad                  { placement, token }  a rewarded ad was watched: the server verifies the token with Boxity, then grants it
//   c->s auth { token }  c->s avatar { av }  c->s emote { id }  c->s chat { text }  c->s meta { ... }  c->s ping { c }  c->s qa { ... }
//   s->c hello               { now, bloxity }   s->c pong { c, now }
//   s->c profile             your whole private profile (and save: the signed backup to keep), whenever much of it changed
//   s->c pw                  { p, top, g, streak }  your Power after a lift (g: what it gave; streak: your Pump Streak)
//   s->c bank                { bank, rate, at, shells }  your Shell Chest: what's in it, Shells a second going in, as of server ms at
//   s->c shells { n, why }   s->c gems { n }   s->c toast { text, color }   s->c quest { text, reward }   s->c refused { what, why }
//   s->c spun { i, r }   s->c rebirthed { r }   s->c offline { shells, secs }   s->c code { ok, text }   s->c boards { jump, power, shells }
//   s->c snap { x, y, z }  (a move the server refused: you're put back)   s->c emote { s, id }   s->c chat { s, text }
// The room's state (every client): GameState { now, players: map of PlayerState } (server/src/schema.js)
//
// THE PROFILE (s->c profile): what the server keeps for each player, sent to them (and only them):
//   uid, name, shells, totalShells (earned all told), gems, power (Jump Power now), topPower (the most ever), best (longest leap, studs),
//   bestZone (the furthest zone landed in, -1 before the first leap), lifts, leaps, perfects, crates (opened), collects, levels (critter
//   level-ups), spun (wheel spins), legends (Legendary or better found), atStrip (1 once you've stood in the Leap Zone), rebirths,
//   gear (the GEAR index in your hands), gears { i: 1 } (owned), ups { id: level }, critters [{ id, sp, lv }] (everything you carry,
//   placed ones too), placed [critter id or -1, one per pedestal you have], bank (Shells in your chest as of bankAt), bankAt (server
//   ms), rate (Shells a second going into it now), index { sp: times found }, sets { zone: 1 } (set rewards paid), style, styles { i: 1 },
//   trail, trails { i: 1 }, x2 { s, p, l } (when each boost ends, server ms), spins (waiting), spinAt (server ms the next one comes),
//   qi (the quest you're on: QUESTS index), tasks { day, list: [{ id, n, claimed }] }, daily { last, streak }, gifts { i: 1 } (claimed
//   this visit), joinedAt (server ms this visit began: the playtime gifts count from it), codes { CODE: 1 }, pending [{ cid, zone, tide,
//   hut }] (crates waiting to be opened: hut ones are Lucky Crates, wheel, gift, code and ad crates, opened from anywhere), playtime
//   (seconds all told), plot (your plot this visit), firstPlay, lastSeen.

// the number a quest of this kind counts, from a profile (the server checks it; the screen shows "12 / 30")
export const maxGear = (p) => { let m = 0; for (const k in (p && p.gears) || {}) if (p.gears[k]) m = Math.max(m, +k); return m; };
export function questValue(p, kind) {
    if (!p) return 0;
    switch (kind) {
        case 'lifts': return p.lifts | 0;
        case 'power': return Math.floor(p.power || 0);
        case 'leaps': return p.leaps | 0;
        case 'crates': return p.crates | 0;
        case 'placed': return (p.placed || []).filter((x) => x !== null && x !== undefined && x >= 0).length;
        case 'collects': return p.collects | 0;
        case 'gear': return maxGear(p);
        case 'zone': return (p.bestZone ?? -1) + 1;
        case 'levels': return p.levels | 0;
        case 'spins': return p.spun | 0;
        case 'index': return indexCount(p.index);
        case 'ups': { let n = 0; for (const k in p.ups || {}) n += p.ups[k] | 0; return n; }
        case 'sets': return setsDone(p.index);
        case 'rebirths': return p.rebirths | 0;
        case 'legend': return p.legends | 0;
        case 'atStrip': return p.atStrip ? 1 : 0;
        default: return 0;
    }
}

// ===================================================================================================================================
// helpers
// ===================================================================================================================================
export function rngFrom(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
export function fmt(v) {
    v = Math.floor(v || 0);
    if (v < 1000) return String(v);
    const u = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
    let i = 0, x = v;
    while (x >= 1000 && i < u.length - 1) { x /= 1000; i++; }
    return (x >= 100 ? Math.floor(x) : Math.floor(x * 10) / 10) + u[i];
}
export const fmtComma = (v) => { const s = String(Math.floor(v || 0)); return s.length < 4 || /e/.test(s) ? s : s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
export function clock(s) {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0');
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
