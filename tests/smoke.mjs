// The whole loop in the dev build, through the game's own client: join, the Boxity SDK calls (a stub records them), lifting, the Leap
// Zone and its meter, a leap (the flight, the landing, the crate), opening it, home to the hut (the critter on its pedestal), collecting,
// every panel. Screenshots at each step; no console errors allowed. (node tests/smoke.mjs)
import { startServer, startVite, stopAll, launch, open, shot, qa, sleep, perfectStop, TEST_PORT, VITE_PORT, OUT } from './lib.mjs';

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log('  ok  ', what); } else { fail++; console.log('  FAIL', what, extra !== undefined ? JSON.stringify(extra) : ''); } };
// a Boxity SDK that records every call (and answers the few the game reads)
const SDK_STUB = `(() => {
    const calls = window.__sdkCalls = [];
    const rec = (path) => (...a) => { calls.push([path, a.length ? JSON.parse(JSON.stringify(a.filter((x) => typeof x !== 'function'))) : []]); return undefined; };
    const ns = (name, fns, extra) => { const o = {}; for (const f of fns) o[f] = rec(name + '.' + f); return Object.assign(o, extra || {}); };
    window.Legion = { SDK: {
        init: rec('init'), environment: () => ({ env: 'local', apiUrl: 'http://localhost:4000', playUrl: 'http://localhost:2567', portalUrl: 'http://localhost:3000', staticUrl: 'https://static.bloxity.io' }), onEnvironmentChanged: rec('onEnvironmentChanged'),
        auth: ns('auth', ['showAuthPopup', 'logout'], { onUserChanged: (cb) => { calls.push(['auth.onUserChanged', []]); setTimeout(() => cb(null), 10); return () => {}; }, getUser: () => null, getToken: () => null, isLoggedIn: () => false, getGuest: () => ({ username: 'guest_test', displayName: 'Tester' }) }),
        game: ns('game', ['loadingStep', 'loadingEnd', 'gameplayStart', 'gameplayEnd', 'updateRoom', 'playerJoined', 'playerInRoom', 'registerFeature']),
        ads: ns('ads', ['onBreakStart', 'onBreakEnd', 'declareScreens', 'hideScreen'], { screen: (t) => { calls.push(['ads.screen', [t]]); return { state: 'closed', onStateChange() {}, hide() {} }; }, isAvailable: () => false, showRewarded: async () => ({ status: 'no-fill' }) }),
        leaderboard: ns('leaderboard', ['define', 'submit', 'open']),
        settings: ns('settings', ['listen', 'triggerAll', 'set', 'get']),
        player: ns('player', ['onEvent']),
        portal: ns('portal', ['showMenu'], { isEmbeddedInLegion: () => false, isInIframe: () => false }),
        avatar: ns('avatar', ['onAvatarChanged', 'onProportionsChanged'], { getEquipped: () => null, getProportions: () => null, getSkinTextureUrl: () => '', getAccessorySlots: () => [] }),
        social: ns('social', [], { getInviteFriendsLink: () => location.href, getFriends: async () => [] }),
        net: {},
    } };
})();`;

try {
    await startServer(TEST_PORT, { QA: '1' });
    await startVite();
    const browser = await launch();
    const page = await open(browser, `http://localhost:${VITE_PORT}/`, { w: 1280, h: 720, q: 'medium', sdkStub: SDK_STUB });
    console.log('playable in', page.loadSecs, 's');
    await sleep(1500);
    const calls = await qa(page, () => window.__sdkCalls);
    const has = (p, test) => calls.some(([n, a]) => n === p && (!test || test(a)));
    console.log('[boxity]');
    ok(has('init', (a) => a[0] && a[0].gameSlug === 'leap-loot'), 'init with the slug leap-loot');
    ok(has('game.registerFeature', (a) => a[0] === 'emotes'), 'registerFeature emotes');
    ok(has('ads.onBreakStart') && has('ads.onBreakEnd'), 'ad break hooks');
    ok(has('ads.declareScreens', (a) => a[0] && a[0].panel && a[0].gameplay && !a[0].gameplay.show), 'declareScreens: panel + gameplay (no gameplay banners)');
    ok(has('leaderboard.define', (a) => Array.isArray(a[0]) && a[0].map((b) => b.id).join(',') === 'jump,power,shells,crates'), 'leaderboard.define: jump, power, shells, crates');
    ok(has('auth.onUserChanged'), 'one onUserChanged subscription');
    ok(calls.filter(([n]) => n === 'auth.onUserChanged').length === 1, 'exactly one onUserChanged');
    ok(has('game.loadingEnd'), 'loadingEnd once joined');
    ok(has('game.gameplayStart'), 'gameplayStart');
    ok(has('game.updateRoom', (a) => typeof a[0] === 'string' && a[0].length > 3), 'updateRoom with the room id');
    ok(!has('deathScreen.show'), 'never a death screen');
    ok(has('settings.listen'), 'settings listeners');
    const st0 = await qa(page, () => window.__qa.state());
    ok(st0.running && st0.plot >= 0, 'joined with a plot', st0);
    await shot(page, 'smoke-01-spawn');

    console.log('[lifting]');
    for (let i = 0; i < 12; i++) { await qa(page, () => window.__qa.tap()); await sleep(420); }
    await sleep(800);
    const st1 = await qa(page, () => window.__qa.state());
    ok(st1.power >= 10, 'lifting gave Jump Power', st1.power);
    await shot(page, 'smoke-02-lift');
    await qa(page, () => window.__qa.give({ power: 400 }));
    await sleep(400);

    console.log('[the Leap Zone]');
    await qa(page, () => window.__qa.teleport(0, 0, -138, Math.PI));
    await sleep(1200);
    let st = await qa(page, () => window.__qa.state());
    ok(Math.abs(st.z + 138) < 3, 'in the Leap Zone', { x: st.x, z: st.z });
    ok(st.qi >= 1, 'the first quest paid', st.qi);
    const power0 = st.power;
    // walking into a springboard from the front: it stops you (no walking inside it)
    await qa(page, () => { window.__qa.teleport(0, 0, -139, Math.PI); window.__qa.look(0, 0.3, 18); });
    await sleep(500);
    await page.focus('#view');
    await page.keyboard.down('KeyW');
    await sleep(900);
    await page.keyboard.up('KeyW');
    await sleep(200);
    st = await qa(page, () => window.__qa.state());
    ok(st.z > -144.2 || st.y > 3, 'a springboard is solid from the side', { x: st.x, y: st.y, z: st.z });
    await qa(page, () => window.__qa.teleport(0, 0, -137, Math.PI));
    await sleep(700);
    ok(await qa(page, () => document.querySelector('#mainTxt').textContent === 'LEAP!'), 'the button says LEAP!');
    // one press: onto a springboard, the meter swinging
    await qa(page, () => window.__qa.tap());
    await sleep(500);
    st = await qa(page, () => window.__qa.state());
    ok(st.mode === 'charge', 'LEAP starts the meter', st.mode);
    const v1 = st.charge; await sleep(330); const v2 = (await qa(page, () => window.__qa.state())).charge;
    ok(Math.abs(v2 - v1) > 0.08, 'the meter swings up and down', [v1, v2]);
    st = await qa(page, () => window.__qa.state());
    ok(Math.abs(st.z + 147) < 1.5 && st.y > 1.5, 'standing on the springboard', { y: st.y, z: st.z });
    await shot(page, 'smoke-03-charge');
    // moving steps you off; LEAP again
    await page.keyboard.down('KeyS'); await sleep(250); await page.keyboard.up('KeyS');
    await sleep(400);
    st = await qa(page, () => window.__qa.state());
    ok(st.mode === 'walk' && st.z > -144.5, 'moving steps off the springboard', { mode: st.mode, z: st.z });
    await qa(page, () => window.__qa.tap());
    await sleep(300);
    ok(await perfectStop(page), 'stopped the meter near the top');
    await sleep(120);
    await shot(page, 'smoke-03b-locked');
    let flew = false;
    for (let i = 0; i < 60; i++) { await sleep(60); st = await qa(page, () => window.__qa.state()); if (st.mode === 'fly') { flew = true; break; } }
    ok(flew, 'took off', st.mode);
    ok(st.leap && st.leap.perfect, 'a PERFECT leap', st.leap);
    const rings = await qa(page, () => window.__qa.rings());
    ok(rings.length >= 3, 'gold rings hang along the flight', rings.length);
    // steer at each ring in turn
    let shotMid = false;
    for (let i = 0; i < 220; i++) {
        const s = await qa(page, () => { const P = window.__qa.P, L = P.leap; if (!L || P.mode !== 'fly') return null; const k = (window.__qa.net.now() - L.at) / 1000 / L.secs, next = window.__qa.rings().find((r) => r.k > k); if (next) window.__qa.steer(next.off); return { k }; });
        if (!s) break;
        if (!shotMid && s.k > 0.22) { shotMid = true; await shot(page, 'smoke-04-flight'); }
        await sleep(40);
    }
    st = await qa(page, () => window.__qa.state());
    ok(st.leap && st.leap.got >= rings.length - 1, 'flew through the rings', st.leap);
    let landed = false;
    for (let i = 0; i < 120; i++) { await sleep(100); st = await qa(page, () => window.__qa.state()); if (st.leap && st.leap.done) { landed = true; break; } }
    ok(landed, 'landed', st.mode);
    await sleep(900);
    await shot(page, 'smoke-05-landed');
    st = await qa(page, () => window.__qa.state());
    ok(st.power > power0, 'the leap trained Jump Power', { before: power0, after: st.power });
    ok(await qa(page, () => !document.querySelector('#resGain').hidden && /Jump Power/.test(document.querySelector('#resGain').textContent)), 'the result says what it gave');
    // you stay where you came down: walking keys do nothing out there, and there's nothing to press but the crate
    const at0 = await qa(page, () => window.__qa.state());
    await page.keyboard.down('KeyS'); await sleep(500); await page.keyboard.up('KeyS');
    await page.keyboard.press('KeyR'); await sleep(200);
    const at1 = await qa(page, () => window.__qa.state());
    ok(Math.hypot(at1.x - at0.x, at1.z - at0.z) < 0.5, 'you stay where you landed (no walking, no travel)', { before: [at0.x, at0.z], after: [at1.x, at1.z] });
    ok(await qa(page, () => document.querySelector('#botArea').hidden && document.querySelector('#rightCol').hidden), 'no walking buttons out there');
    ok(st.best > 50, 'the best leap counted', st.best);

    console.log('[the crate]');
    let opening = false;
    for (let i = 0; i < 40; i++) { await sleep(100); st = await qa(page, () => window.__qa.state()); if (st.opening) { opening = true; break; } }
    ok(opening, 'the crate came up to open', st.opening);
    await sleep(450);
    await shot(page, 'smoke-06-crate');
    await qa(page, () => window.__qa.tap());
    await sleep(900);
    ok(await qa(page, () => !document.querySelector('#reel').hidden), 'the reel spins');
    await shot(page, 'smoke-06b-reel');
    let opened = false;
    for (let i = 0; i < 50; i++) { await sleep(100); st = await qa(page, () => window.__qa.state()); if (st.opening && st.opening.done) { opened = true; break; } }
    ok(opened, 'opened', st.opening);
    await sleep(700);
    await shot(page, 'smoke-07-reveal');
    ok(st.critters >= 1, 'a critter in the backpack', st.critters);
    await qa(page, () => window.__qa.tap());
    await sleep(2200);
    st = await qa(page, () => window.__qa.state());
    ok(!st.opening, 'the reveal closed');
    ok(Math.abs(st.z + 145) < 12, 'back on the pier after the crate', { z: st.z });
    // the lift streak: taps in rhythm
    // (the daily reward opens by itself after the first leap: closed first)
    await qa(page, () => { window.__qa.close(); window.__qa.close(); window.__qa.teleport(0, 0, 20, Math.PI); });
    await sleep(500);
    for (let i = 0; i < 6; i++) { await qa(page, () => window.__qa.tap()); await sleep(430); }
    st = await qa(page, () => window.__qa.state());
    ok(st.pump >= 3, 'lifting in rhythm builds the Pump Streak', st.pump);
    await shot(page, 'smoke-07b-pump');

    console.log('[home]');
    await qa(page, () => window.__qa.warp('hut'));
    await sleep(2000);
    st = await qa(page, () => window.__qa.state());
    ok(st.placed >= 1, 'Auto Place: the critter is on a pedestal', st.placed);
    ok(st.rate > 0, 'it earns Shells', st.rate);
    await qa(page, () => window.__qa.look(Math.PI + 0.001 + window.__qa.WD.PLOTS[window.__qa.state().plot].a, 0.32, 18));
    await sleep(1200);
    await shot(page, 'smoke-08-hut');
    // the chest fills; step on the Collect pad
    await qa(page, () => window.__qa.give({ bank: 500 }));
    await sleep(500);
    const sh0 = (await qa(page, () => window.__qa.state())).shells;
    await qa(page, () => { const c = window.__qa.WD.collectPos(window.__qa.state().plot); window.__qa.teleport(c.x, 0, c.z); });
    await sleep(1600);
    st = await qa(page, () => window.__qa.state());
    ok(st.shells > sh0, 'collected the chest', { before: sh0, after: st.shells });
    await shot(page, 'smoke-09-collect');

    console.log('[panels]');
    await qa(page, () => window.__qa.give({ shells: 5e6, gems: 500, critters: ['crab', 'gull', 'turtle', 'parrot', 'octopus', 'goldcrab', 'phoenix', 'kraken'] }));
    await sleep(600);
    for (const [k, tab] of [['critters'], ['index', '2'], ['shop', 'gear'], ['shop', 'ups'], ['shop', 'boosts'], ['shop', 'styles'], ['rebirth'], ['quests'], ['daily'], ['gifts'], ['wheel'], ['codes'], ['boards'], ['settings'], ['stats']]) {
        await qa(page, (a, b) => window.__qa.panel(a, b), k, tab);
        await sleep(450);
        const isOpen = await qa(page, () => !document.querySelector('#modal').hidden);
        ok(isOpen, 'panel ' + k + (tab ? '/' + tab : ''));
        await shot(page, 'smoke-panel-' + k + (tab ? '-' + tab : ''));
    }
    await qa(page, () => window.__qa.close());
    // buy the Driftwood Bar and an upgrade through the panel's own buttons
    await qa(page, () => window.__qa.panel('shop', 'gear'));
    await sleep(300);
    await page.click('[data-act="buyGear"][data-i="1"]');
    await sleep(700);
    st = await qa(page, () => window.__qa.state());
    ok(await qa(page, () => window.__qa.S.gear === 1), 'bought and holding the Driftwood Bar');
    await qa(page, () => window.__qa.close());
    await sleep(900);
    ok(await qa(page, () => !document.querySelector('#upBtn').hidden), 'the one-tap upgrade is offered');
    await shot(page, 'smoke-10-upgrade');
    await page.click('#upBtn');
    await sleep(900);
    ok(await qa(page, () => window.__qa.S.gear === 2), 'one tap: the next gear bought and in hand');
    await shot(page, 'smoke-11-upgraded');
    await qa(page, () => window.__qa.close());
    const errs = page.errors.concat(await qa(page, () => window.__qa.errors()));
    ok(errs.length === 0, 'no console errors', errs);
    console.log('diag', JSON.stringify(await qa(page, () => window.__qa.diag())));
    await browser.close();
} catch (e) { fail++; console.error('FAILED', e); }
stopAll();
console.log(`\n${pass} passed, ${fail} failed · shots in ${OUT}`);
process.exit(fail ? 1 : 0);
