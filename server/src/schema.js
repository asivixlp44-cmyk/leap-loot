import { schema, t } from '@colyseus/schema';

// Public, synced to every client: the server's clock and everyone on the island (players and the bots). Private progress (Shells, Gems,
// critters, quests...) goes only to its owner, in the "profile" message.
// Positions carry a server-time stamp (t): other clients smooth them on that timeline.
export const PlayerState = schema({
    name: t.string().default(''),
    pid: t.uint8().default(0),
    bx: t.string().default(''),      // their Boxity account id (chat bubbles find them by it); '' for a guest or a bot
    bot: t.boolean().default(false),
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    ry: t.float32().default(0),
    t: t.float64().default(0),       // when they were there (server ms)
    anim: t.uint8().default(0),      // 0 idle, 1 run, 2 air, 3 lifting, 4 charging (pumping the spring), 5 flying, 6 opening a crate
    spd: t.float32().default(0),     // how fast they're walking (studs a second): their legs keep pace
    plot: t.uint8().default(255),    // their hut plot (world.js PLOTS), 255: none
    gear: t.uint8().default(0),      // the training gear in their hands (config GEAR index)
    style: t.uint8().default(0),     // their leap style (config STYLES index)
    trail: t.uint8().default(0),     // their trail (config TRAILS index)
    title: t.string().default(''),
    power: t.float64().default(0),   // their Jump Power now (their name tag shows it)
    best: t.uint16().default(0),     // their longest leap (studs)
    // the critters on their pedestals, in slot order: "n;sp.lv,sp.lv,,sp.lv" (n: how many pedestals they have; an empty slot is '')
    team: t.string().default(''),
    // their flight while they're in the air: "at,x,d,secs,apex" (server ms it took off, x of the take-off, studs from the launch line, the
    // flight's seconds, its height); '' on the ground
    leap: t.string().default(''),
    // their crate standing where they landed, not opened yet: "cid,zone,x,z"; '' when there's none
    crate: t.string().default(''),
    av: t.string().default(''),      // packed Bloxity avatar (equipped ids + proportions)
}, 'PlayerState');

export const GameState = schema({
    now: t.float64().default(0),     // the server's clock, every patch
    players: t.map(PlayerState),
}, 'GameState');
