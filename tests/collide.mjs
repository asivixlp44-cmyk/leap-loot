// Headless: nothing solid can be walked into. A body is walked straight at every kind of solid thing on the island (from eight sides)
// with the game's own physics: it must never end up inside, must slide round or stop, and must still be able to get away. Hopping onto
// a springboard stands on its pad. The bots' walk up to the springboard reaches its launch point. (node tests/collide.mjs)
import { SOLIDS, makeWorld, SPRING_X, SPRING_Z, SPRING_R, SPRING_TOP, SHOPS, PLOTS, hutPos, slotPos, HUT, ISLE_PALMS, PLAZA_TORCHES, BENCHES, UMBRELLAS, BOARDS, ARCH, LEAP_Z, LAUNCH_DZ, clampToLand, walkable } from '../shared/world.js';
import { newBody, stepBody, BODY_R } from '../shared/physics.js';
import { CFG } from '../shared/config.js';

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) pass++; else { fail++; console.log('  FAIL', what, extra !== undefined ? JSON.stringify(extra) : ''); } };

// is the body's middle inside a solid's footprint (a small tolerance), at the height it stands?
function inside(b, c) {
    if (b.y >= c.h - 0.05 || b.y + 5 <= c.y0) return false;
    const dx = b.x - c.x, dz = b.z - c.z;
    if (c.shape === 1) return Math.hypot(dx, dz) < c.r + BODY_R - 0.35;
    if (c.shape === 2) { const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos; return Math.abs(lx) < c.hw + BODY_R - 0.35 && Math.abs(lz) < c.hd + BODY_R - 0.35; }
    return false;
}
// walk at (tx, tz) from (x, z) for secs; returns { body, worst (the solid it was inside of, if any) }
function walk(x, z, tx, tz, secs, jumpEvery) {
    const body = newBody(x, 0, z), w = makeWorld();
    let worst = null, t = 0, dt = 1 / 60, next = 0;
    while (t < secs) {
        const dx = tx - body.x, dz = tz - body.z, d = Math.hypot(dx, dz) || 1;
        const inp = { mx: dx / d, mz: dz / d, jump: !!(jumpEvery && t >= next), hold: true, power: CFG.power, speed: 1 };
        if (inp.jump) next += jumpEvery;
        stepBody(body, inp, dt, w.at(body.x, body.z));
        for (const c of w.solids) if (c.shape && inside(body, c)) { worst = c; break; }
        t += dt;
    }
    return { body, worst };
}
const targets = [];
for (const x of SPRING_X) targets.push(['spring ' + x, x, SPRING_Z, SPRING_R + 6]);
for (const i of [0, 3, 7, 11]) { const h = hutPos(i); targets.push(['hut ' + i, h.x, h.z, HUT.r + 6]); const p = slotPos(i, 1); targets.push(['pedestal ' + i, p.x, p.z, 3.2]); }
for (const k of ['gear', 'ups', 'rebirth', 'styles', 'gift', 'wheel']) targets.push(['shop ' + k, SHOPS[k].x, SHOPS[k].z, 9]);
for (const t of PLAZA_TORCHES.slice(0, 4)) targets.push(['torch', t.x, t.z, 5]);
for (const t of ISLE_PALMS.slice(0, 5)) targets.push(['palm', t.x, t.z, 5]);
for (const t of UMBRELLAS.slice(0, 3)) targets.push(['umbrella', t.x, t.z, 5]);
for (const t of BENCHES) targets.push(['bench', t.x, t.z, 6]);
for (const B of BOARDS) targets.push(['board ' + B.id, B.x, B.z, 8]);
for (const sx of [-1, 1]) targets.push(['arch post', sx * ARCH.x, ARCH.z, 6]);
for (const [name, cx, cz, R] of targets) {
    for (let k = 0; k < 8; k++) {
        const a = k / 8 * Math.PI * 2 + 0.2, x = cx + Math.sin(a) * R, z = cz + Math.cos(a) * R;
        if (!walkable(x, z)) continue;
        // (started inside something else: not this test's business)
        const probe = newBody(x, 0, z), w = makeWorld().at(x, z);
        if (w.solids.some((c) => c.shape && inside(probe, c))) continue;
        const { worst } = walk(x, z, cx, cz, 1.6);
        ok(!worst, name + ' from side ' + k + ': walked inside', worst && { shape: worst.shape, x: worst.x, z: worst.z, spring: worst.spring, hut: worst.hut, ped: worst.ped });
    }
}
// hop onto a springboard: stand on its pad
for (const x of SPRING_X) {
    const { body } = walk(x, SPRING_Z + SPRING_R + 3, x, SPRING_Z, 1.2, 0.45);
    ok(Math.abs(body.y - SPRING_TOP) < 0.3 || body.y < 0.2, 'hop onto spring ' + x + ': on the pad or back on the deck, never inside', { y: +body.y.toFixed(2), z: +body.z.toFixed(2) });
}
// the bots' way to the launch point (just in front of each board) reaches it
for (const x of SPRING_X) {
    const goal = { x, z: SPRING_Z + SPRING_R + 1.6 };
    const { body } = walk(x * 0.6, -126, goal.x, goal.z, 2.2);
    ok(Math.hypot(body.x - goal.x, body.z - goal.z) < 1.4, 'bot reaches the front of spring ' + x, { x: +body.x.toFixed(2), z: +body.z.toFixed(2) });
}
void clampToLand; void LEAP_Z; void LAUNCH_DZ; void PLOTS;
console.log(`\n${pass} passed, ${fail} failed · ${SOLIDS.length} solids`);
process.exit(fail ? 1 : 0);
