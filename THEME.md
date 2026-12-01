# Leap Loot: the look and the sound

This file is the art direction every part of the game follows.

Leap Loot is a sunny **tropical island chain** with:
- **Shellby Island**: a round hub of sand and lawns, ringed by beach huts, with a turquoise lagoon all round.
- **The pier**: it runs out to a giant springboard platform.
- **The Leap Field**: a long causeway of islands stretching north into the haze, each zone wilder than the one before.

## The feel

- Bright, cheerful, kid-friendly: a summer holiday that turns magical the further you fly.
- Toy-like shapes:
  - soft rounded blocks and chunky prisms;
  - vertex colours, no textures except the drawn lettering;
  - big friendly eyes on every critter.
- **Our own design.** The reference game (a Roblox jump-for-crates simulator) only gave us the genre and the loop.
  - Its look is not used anywhere: no studded plastic walls, purple space sky or neon pillars, and none of its zone names, animals or
    UI art.
  - Ours is tiki huts, palm trees, coral, shells, a pier and springboards, and lagoon water everywhere.

## Rendering rules (the house rules)

Matte Lambert and unlit materials only:
- no reflections, environment maps, PMREM, bloom or post-processing;
- hemisphere 1.1, ambient 0.45, sun 1.5, PCFShadowMap, NoToneMapping.

What glows does it without real light:
- lava, crystals, star shards and the springboards' rims glow through an unlit term in the shader;
- the lagoon's shimmer and foam are painted in its shader.

Every static thing is batched (one material, culled per chunk); signs share one lettering sheet.

## Shellby Island

| Part | What it looks like |
|---|---|
| The plaza | A pale stone mosaic with a coral-and-turquoise compass star, tiki torches round it, benches, the TO THE LEAP ZONE arch over the way north |
| Hut plots (12) | A round tiki hut (bamboo walls, five stacked rings of thatch, a sign over the door, torches), 12 stone pedestals with sandy tops, a Collect pad's stone ring, a rope border |
| The shops | The Gear Shack (bamboo, a palm roof, a giant coconut dumbbell on top), the Upgrade Hut (blue roof, a golden arrow), the Rebirth Shrine (a stone tiki with glowing eyes), the Style Stand (candy stripes, trail ribbons) |
| By the spawn | The FREE GIFT (a red and gold present) and the LUCKY WHEEL (a turning disc of eight colours) |
| The beach | Palms leaning out over the water, striped umbrellas, rocks at the waterline |
| The pier | Plank decking on posts, rope rails; the LEAP ZONE platform in blue with a gold and white launch line, flag poles, and three giant springboards (a striped base, a candy-striped coil, a painted pad with a gold star) that squash under you while the meter swings; lanterns and bunting along the rails |
| Far off | Small islands on the horizon with palms, sailboats |

## The Leap Field: nine zones (`shared/config.js` `ZONES`)

| Zone | Ground | Scenery | Sky |
|---|---|---|---|
| Sandy Shallows | sand with wind ripples, shell flecks | umbrellas, towels, sandcastles | day |
| Palm Grove | two greens, sandy patches | palms, flowering bushes, torches | day |
| Coral Reef | pale aqua sand, turquoise pools | branching coral, fan coral, brain coral | day |
| Tide Pools | wet grey rock, deep pools rimmed pale | sea arches, kelp, barnacled rocks | day |
| Mangrove Marsh | moss and still dark water | mangroves on arching roots, reeds, lily pads, fireflies | green haze |
| Volcano Ridge | basalt split by glowing lava cracks | smoking cones, obsidian spikes, lava pools | orange glow |
| Crystal Cove | lilac stone sparkling with flecks | glowing crystal clusters (cyan, violet, pink, mint) | lilac dusk |
| Cloud Atoll | soft white cloud lumps shaded blue | cloud banks, rainbow arches, floating puffs | pastel bright |
| Starfall Reef | deep indigo with nebula swirls, stars underfoot | meteorites, floating star shards, drifting rocks | night of stars |

- An arch in the zone's crate colours spans every zone's border, its name on a banner.
- White chalk lines cross the field every 50 studs (a giant long-jump pit), with numbered posts.
- A giant gold star on a stone pillar stands at the far end.
- The Treasure Tide turns the hub's sky to golden hour and the lagoon gold.

## Crates

Each zone's crate is a planked box with corner posts, bands, a glowing emblem and a lid that flies off when it opens, in that zone's
colours:
- Driftwood: brown;
- Palm: green with fronds;
- Coral: pink with knobs;
- Shell: sky blue;
- Mossy: green;
- Magma: black with lava seams;
- Crystal: violet with spikes;
- Cloud: white and gold with a puff on the lid;
- Star: indigo with stars.

## Critters (`client/src/critters.js`)

- 49 island and sea animals across 38 body plans, all soft rounded blocks with big eyes.
- Fliers hover over their pedestals.
- The volcano's, the crystals' and the stars' critters glow softly from within.
- Rarity colours:
  - Common grey;
  - Uncommon green;
  - Rare blue;
  - Epic violet;
  - Legendary gold;
  - Mythic pink;
  - Secret coral.

## The HUD

- Sea teal, coral, sand and sunny yellow, with a navy ink outline and one hard drop shadow.
- Chunky Lilita One for titles and numbers, Fredoka for words.
- The game's own drawn icons:
  - a peach-to-coral scallop shell for Shells;
  - a blue gem;
  - an orange arrow off a spring for Jump Power.

## Sound (`client/src/audio.js`, `asmr.js`: all synthesised)

- **"Coconut Breeze"** (the island): F major, 100 BPM, a steel drum lead over calypso ukulele, bass, bongos, shaker and marimba; a calm
  variation, and a festive one for the Treasure Tide (glockenspiel, claps, cowbell).
- **"Sky High"** (on a springboard and flying): C major, 132 BPM, a four-on-the-floor kick, a pumping bass, a riser into a crash.
- **Effects:**
  - a springy boing as the meter stops, a chime for each gold ring;
  - a giant sproing on launch, a wind bed that follows your speed;
  - landings that sound like each zone's ground;
  - crate rattles and fanfares that grow with rarity;
  - a voice for every critter family;
  - a conch horn for the Treasure Tide.
