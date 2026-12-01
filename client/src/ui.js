// The HUD of Leap Loot and every panel. Left (under the corner Boxity keeps for its toolbar): Shells, Gems and Jump Power, then six tiles
// (Critters, Index, Shop, Rebirth, Gifts, Wheel). Right: the x2 boosts, a free boost for an ad when there's one, quick travel (Hut,
// Leap, Shops). Top middle: the quest line (the Treasure Tide under it; the zone bar in a flight), the toasts. Bottom: your Shell Chest,
// the auto switches and the big button (LIFT; LEAP! in the Leap Zone, STOP! while the meter swings; OPEN over a crate). On a springboard
// the power meter; in a flight the zone bar and the rings; after a leap its distance; opening a crate, the reel and the reveal. Panels: Critters, Index, the Shop (Gear, Upgrades, Boosts, Styles),
// Rebirth, Quests, Daily, Gifts, Wheel, Codes, Leaderboards, Settings, Stats. Prices are Shells or Gems only.
// Written only when a value changes; no layout read in a frame (bars move with transforms).
import { $, drawIcon } from './engine.js';
import { S, net, actions } from './state.js';
import { sfx, getVolumes, setVolume, toggleMusic, musicMuted, toggleSound, soundOff, setMusicDuck } from './audio.js';
import { setQuality, getQuality } from './fx.js';
import { critterIconCanvas } from './critters.js';
import { gearIcon } from './gear.js';
import { crateIcon } from './crates.js';
import * as BX from './bloxity.js';
import * as CF from '../../shared/config.js';
const {
    CFG, ZONES, CRITTERS, RARITIES, critterById, critterInc, levelCost, releaseValue, LV_MAX, GEAR, UPGRADES, upgradeCost, upLevel, BOOSTS, LUCKY_CRATE_GEMS,
    STYLES, TRAILS, rebirthNeed, rebirthMult, rebirthGems, rebirthPct, slotsOf, bagOf, chestMins, setOfZone, setGems, indexCount, oddsOf, luckOf, liftGain, shellMult,
    QUESTS, questValue, TASKS, DAILY, dailyStatus, dayKey, dayLeft, GIFTS, SPIN, rewardText, rewardShells, fmt, fmtComma, clock, clamp, powerFor, leapMax, crewOf, tideAt,
} = CF;

const E = (id) => $('#' + id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const rarCol = (r) => (RARITIES[r] || RARITIES[0]).color;
const now = () => net.now();
const boostsOn = () => { const n = now(), x = S.x2 || {}; return { s: (x.s || 0) > n, p: (x.p || 0) > n, l: (x.l || 0) > n }; };
const ic = (k) => `<i class="ic ic-${k}"></i>`;

// ===================================================================================================================================
// icons: the money's from the game's own art (engine drawIcon), the rest small SVGs
// ===================================================================================================================================
const SVG = {
    gear: '<path d="M32 20a12 12 0 1 0 0 24 12 12 0 0 0 0-24zm22 9 6 3-1 7-7 1-2 5 4 6-5 5-6-4-5 2-1 7h-7l-1-7-5-2-6 4-5-5 4-6-2-5-7-1-1-7 6-3 1-5-4-6 5-5 6 4 5-2 1-7h7l1 7 5 2 6-4 5 5-4 6z" fill="#fff" stroke="#14233a" stroke-width="3" stroke-linejoin="round"/><circle cx="32" cy="32" r="7" fill="#14233a"/>',
    menu: '<g stroke="#fff" stroke-width="7" stroke-linecap="round"><path d="M12 18h40M12 32h40M12 46h40"/></g>',
    paw: '<g fill="#fff" stroke="#14233a" stroke-width="3"><ellipse cx="32" cy="42" rx="14" ry="11"/><circle cx="16" cy="26" r="6"/><circle cx="26" cy="17" r="6"/><circle cx="38" cy="17" r="6"/><circle cx="48" cy="26" r="6"/></g>',
    book: '<path d="M8 14c9-4 17-3 24 3v36c-7-6-15-7-24-3z" fill="#fff" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><path d="M56 14c-9-4-17-3-24 3v36c7-6 15-7 24-3z" fill="#ffe9b8" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><path d="M38 26l2 4 4 .5-3 3 1 4-4-2-4 2 1-4-3-3 4-.5z" fill="#ffd23a" stroke="#14233a" stroke-width="1.5"/>',
    shop: '<path d="M10 26h44l-4 28H14z" fill="#fff" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><path d="M6 26l6-12h40l6 12" fill="#ff7a6a" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><path d="M24 26v-4a8 8 0 0 1 16 0v4" fill="none" stroke="#14233a" stroke-width="3.5"/>',
    rebirth: '<path d="M32 10a22 22 0 1 1-19 11" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><path d="M6 14l8 9 9-8" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M32 22l3 7 7 .5-5 5 1.5 7-6.5-4-6.5 4 1.5-7-5-5 7-.5z" fill="#ffd23a" stroke="#14233a" stroke-width="2"/>',
    gift: '<rect x="10" y="26" width="44" height="28" rx="4" fill="#fff" stroke="#14233a" stroke-width="3.5"/><rect x="7" y="18" width="50" height="10" rx="3" fill="#ffd23a" stroke="#14233a" stroke-width="3.5"/><path d="M32 18v36" stroke="#14233a" stroke-width="5"/><path d="M32 18c-8-12-18-6-12 0M32 18c8-12 18-6 12 0" fill="none" stroke="#14233a" stroke-width="3.5"/>',
    wheel: '<circle cx="32" cy="32" r="24" fill="#fff" stroke="#14233a" stroke-width="3.5"/><g stroke="#14233a" stroke-width="3"><path d="M32 8v48M8 32h48M15 15l34 34M49 15 15 49"/></g><circle cx="32" cy="32" r="6" fill="#ffd23a" stroke="#14233a" stroke-width="3"/>',
    clover: '<g fill="#fff" stroke="#14233a" stroke-width="3"><circle cx="22" cy="22" r="10"/><circle cx="42" cy="22" r="10"/><circle cx="22" cy="42" r="10"/><circle cx="42" cy="42" r="10"/></g><path d="M40 40l12 16" stroke="#14233a" stroke-width="4" stroke-linecap="round"/>',
    play: '<circle cx="32" cy="32" r="24" fill="#fff" stroke="#14233a" stroke-width="3.5"/><path d="M26 20l18 12-18 12z" fill="#14233a"/>',
    hut: '<path d="M8 30L32 10l24 20" fill="#e8c66a" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><rect x="15" y="28" width="34" height="26" rx="3" fill="#c8a070" stroke="#14233a" stroke-width="3.5"/><rect x="27" y="38" width="10" height="16" fill="#5a3e28" stroke="#14233a" stroke-width="3"/>',
    leap: '<path d="M10 52h44" stroke="#14233a" stroke-width="5" stroke-linecap="round"/><path d="M18 46c6-30 26-36 34-34" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M44 6l10 6-8 9" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
    auto: '<path d="M32 10a22 22 0 1 1-20 13" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M6 16l7 9 9-7" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
    star: '<path d="M32 6l7.6 16 17.4 2-13 12 3.6 17L32 44.8 16.4 53 20 36 7 24l17.4-2z" fill="#ffd23a" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/>',
    lock: '<rect x="14" y="28" width="36" height="28" rx="5" fill="#ffd23a" stroke="#14233a" stroke-width="3.5"/><path d="M22 28v-6a10 10 0 0 1 20 0v6" fill="none" stroke="#14233a" stroke-width="4"/>',
    trophy: '<path d="M18 10h28v14a14 14 0 0 1-28 0z" fill="#ffd23a" stroke="#14233a" stroke-width="3.5"/><path d="M18 16H8c0 10 6 14 12 14M46 16h10c0 10-6 14-12 14" fill="none" stroke="#14233a" stroke-width="3.5"/><path d="M26 44h12l2 10H24z" fill="#ffd23a" stroke="#14233a" stroke-width="3.5"/>',
    sound: '<path d="M10 24h10l14-12v40L20 40H10z" fill="#fff" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><path d="M42 22c6 6 6 14 0 20M48 16c10 10 10 22 0 32" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
    chart: '<rect x="10" y="34" width="10" height="20" fill="#fff" stroke="#14233a" stroke-width="3"/><rect x="27" y="22" width="10" height="32" fill="#ffd23a" stroke="#14233a" stroke-width="3"/><rect x="44" y="12" width="10" height="42" fill="#5ad8e0" stroke="#14233a" stroke-width="3"/>',
    calendar: '<rect x="8" y="12" width="48" height="44" rx="6" fill="#fff" stroke="#14233a" stroke-width="3.5"/><path d="M8 24h48" stroke="#14233a" stroke-width="3.5"/><path d="M20 6v10M44 6v10" stroke="#14233a" stroke-width="4" stroke-linecap="round"/><path d="M32 30l3 6 6 .5-4.5 4 1.5 6-6-3.5-6 3.5 1.5-6-4.5-4 6-.5z" fill="#ff7a6a"/>',
    scroll: '<rect x="12" y="10" width="40" height="44" rx="5" fill="#ffe9b8" stroke="#14233a" stroke-width="3.5"/><path d="M20 22h24M20 32h24M20 42h14" stroke="#14233a" stroke-width="3.5" stroke-linecap="round"/>',
    ticket: '<path d="M8 20h48v8a5 5 0 0 0 0 10v8H8v-8a5 5 0 0 0 0-10z" fill="#ffd23a" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><path d="M40 20v26" stroke="#14233a" stroke-width="3" stroke-dasharray="4 3"/>',
    invite: '<circle cx="26" cy="22" r="10" fill="#fff" stroke="#14233a" stroke-width="3.5"/><path d="M8 54c2-12 10-18 18-18s16 6 18 18z" fill="#fff" stroke="#14233a" stroke-width="3.5"/><path d="M50 18v16M42 26h16" stroke="#5ad85a" stroke-width="5" stroke-linecap="round"/>',
    crate: '<rect x="9" y="22" width="46" height="34" rx="6" fill="#c8905a" stroke="#14233a" stroke-width="3.5"/><rect x="6" y="15" width="52" height="12" rx="4" fill="#7a5232" stroke="#14233a" stroke-width="3.5"/><path d="M32 30l4 8 8 1-6 6 2 8-8-4-8 4 2-8-6-6 8-1z" fill="#ffd23a" stroke="#14233a" stroke-width="2.4"/>',
    walk: '<path d="M14 40c8-2 14 2 20 6s12 6 18 2" fill="none" stroke="#14233a" stroke-width="4"/><path d="M12 36c0-10 8-18 18-18 6 0 10 4 10 10" fill="#ffd8a8" stroke="#14233a" stroke-width="3.5"/><path d="M10 40h44v6H10z" fill="#ff7a6a" stroke="#14233a" stroke-width="3"/>',
    tap: '<path d="M26 34V14a5 5 0 0 1 10 0v16l10 2c4 1 6 4 5 8l-3 14H26l-8-12c-2-3 2-7 6-4z" fill="#fff" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><path d="M14 10l-5-5M48 10l5-5M31 2v-4" stroke="#ffd23a" stroke-width="4" stroke-linecap="round"/>',
    luck: '<g fill="#5ad85a" stroke="#14233a" stroke-width="3"><circle cx="22" cy="22" r="10"/><circle cx="42" cy="22" r="10"/><circle cx="22" cy="42" r="10"/><circle cx="42" cy="42" r="10"/></g>',
    slot: '<ellipse cx="32" cy="46" rx="20" ry="7" fill="#c8c2b4" stroke="#14233a" stroke-width="3.5"/><rect x="14" y="30" width="36" height="16" fill="#e8dcc0" stroke="#14233a" stroke-width="3.5"/><ellipse cx="32" cy="30" rx="18" ry="6" fill="#fff4d8" stroke="#14233a" stroke-width="3.5"/><path d="M32 6v16M24 14h16" stroke="#5ad85a" stroke-width="5" stroke-linecap="round"/>',
    bag: '<path d="M14 24h36l-3 30H17z" fill="#5ac8e8" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/><path d="M24 24v-4a8 8 0 0 1 16 0v4" fill="none" stroke="#14233a" stroke-width="3.5"/><path d="M32 32v14M25 39h14" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
    chest: '<rect x="8" y="26" width="48" height="28" rx="4" fill="#c8905a" stroke="#14233a" stroke-width="3.5"/><path d="M8 26c0-10 8-14 24-14s24 4 24 14" fill="#a87a4a" stroke="#14233a" stroke-width="3.5"/><rect x="28" y="30" width="8" height="10" rx="2" fill="#ffd23a" stroke="#14233a" stroke-width="2.5"/>',
    up: '<path d="M32 8l20 22H40v26H24V30H12z" fill="#5ad85a" stroke="#14233a" stroke-width="3.5" stroke-linejoin="round"/>',
    leapS: '<path d="M8 50c10-30 34-40 48-38" fill="none" stroke="#ff7a6a" stroke-width="7" stroke-linecap="round"/><circle cx="52" cy="12" r="6" fill="#ffd23a" stroke="#14233a" stroke-width="3"/>',
    ring: '<circle cx="32" cy="32" r="21" fill="none" stroke="#14233a" stroke-width="16"/><circle cx="32" cy="32" r="21" fill="none" stroke="#ffd23a" stroke-width="9"/><path d="M18 24a16 16 0 0 1 13-9" fill="none" stroke="#fff6c8" stroke-width="4" stroke-linecap="round"/>',
    trail: '<path d="M6 44c14-2 22-14 30-20s14-8 22-8" fill="none" stroke="#7ae8ff" stroke-width="8" stroke-linecap="round"/><path d="M6 52c14-2 24-10 34-14s14-4 18-4" fill="none" stroke="#ff8ad8" stroke-width="5" stroke-linecap="round"/>',
};
const svgUrl = (k) => 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' + SVG[k] + '</svg>') + '")';
const svgCache = {};
function svgVar(k) { return svgCache[k] || (svgCache[k] = svgUrl(k)); }
function paintSvgs(root) { for (const el of (root || document).querySelectorAll('[data-svg]')) if (!el.dataset.painted) { el.style.setProperty('--svg', svgVar(el.dataset.svg)); el.dataset.painted = '1'; } }
const svgI = (k, cls) => `<i class="ic ic-svg${cls ? ' ' + cls : ''}" data-svg="${k}"></i>`;
function iconUrl(kind, size) { const cv = document.createElement('canvas'); cv.width = cv.height = size; drawIcon(cv.getContext('2d'), kind, size / 2, size / 2, size * 0.92); return cv.toDataURL(); }

// ===================================================================================================================================
// toasts, big words, popups, flying icons
// ===================================================================================================================================
// (on a springboard, in a flight and while a crate's open, news waits: it would sit on the meter, the rings or the reel's words)
const held = [], busy = () => uiMode === 'charge' || uiMode === 'wait' || uiMode === 'fly' || uiMode === 'reveal';
export function toast(text, color, html, keep) {
    if (busy()) { held.push([text, color, html, keep]); if (held.length > 3) held.shift(); return; }
    const el = document.createElement('div');
    el.className = 'toast';
    if (color) el.style.color = color;
    if (html) el.innerHTML = text; else el.textContent = text;
    const box = E('toasts');
    box.prepend(el);
    while (box.children.length > 3) box.lastChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, keep ? 6500 : 3600);
}
let bigT = 0;
export function bigText(text, color) {
    const el = E('bigText');
    el.hidden = true; void el.offsetWidth;
    el.textContent = text; el.style.color = color || '#fff'; el.hidden = false;
    clearTimeout(bigT); bigT = setTimeout(() => { el.hidden = true; }, 1950);
}
let popT = 0;
export function popup(icon, title, sub, color) {
    E('popIc').innerHTML = icon ? svgI(icon) : ''; paintSvgs(E('popup'));
    E('popT').textContent = title; E('popT').style.color = color || 'var(--ink)'; E('popS').textContent = sub || '';
    const el = E('popup'); el.hidden = true; void el.offsetWidth; el.hidden = false;
    clearTimeout(popT); popT = setTimeout(() => { el.hidden = true; }, 2600);
}
const POP = [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }];
export function bump(sel) { const el = $(sel); if (el && el.animate) el.animate(POP, { duration: 380, easing: 'cubic-bezier(0.34, 1.6, 0.5, 1)' }); }
let iconUrls = null;
export function flyIcons(kind, n) {
    const target = E(kind === 'gem' ? 'gemBox' : kind === 'power' ? 'powBox' : 'shellBox');
    if (!target || !iconUrls) return;
    const r = target.getBoundingClientRect(), tx = r.left + 24, ty = r.top + r.height / 2, layer = E('flyLayer');
    for (let i = 0; i < n; i++) {
        const el = document.createElement('div');
        el.className = 'fly'; el.style.backgroundImage = 'url(' + iconUrls[kind] + ')';
        const sx = innerWidth / 2 + (Math.random() - 0.5) * 120, sy = innerHeight * 0.55 + (Math.random() - 0.5) * 80;
        el.style.left = '0px'; el.style.top = '0px';
        layer.appendChild(el);
        const a = el.animate([{ transform: `translate(${sx}px, ${sy}px) scale(0.4)`, opacity: 0 }, { transform: `translate(${sx + (Math.random() - 0.5) * 80}px, ${sy - 60}px) scale(1.1)`, opacity: 1, offset: 0.3 }, { transform: `translate(${tx}px, ${ty}px) scale(0.6)`, opacity: 1 }], { duration: 700 + i * 60, easing: 'cubic-bezier(0.5, 0, 0.6, 1)' });
        a.onfinish = () => { el.remove(); if (i === n - 1) bump('#' + target.id); };
    }
}
export function netSign(on) { E('netSign').hidden = !on; }

// ===================================================================================================================================
// the HUD
// ===================================================================================================================================
const shown = { shells: -1, gems: -1, power: -1 }, target = { shells: 0, gems: 0, power: 0 };
let uiMode = 'walk';
export function setMode(m) {
    uiMode = m;
    const fly = m === 'fly', reveal = m === 'reveal', charge = m === 'charge' || m === 'wait';
    E('meter').hidden = !charge;
    E('zoneBar').hidden = !fly;
    E('questBox').hidden = fly || reveal;
    E('reachBox').hidden = fly || reveal || charge;
    E('reveal').hidden = !reveal;
    if (m !== 'walk' && m !== 'zone') E('tips').hidden = true;
    // (landed out on the field, there's nothing to do but wait for the crate: no walking, lifting or travel buttons)
    const down = m === 'land';
    E('botArea').hidden = fly || reveal || down || m === 'wait';
    E('rightCol').hidden = fly || reveal || down || charge;
    E('tiles').hidden = fly || reveal || charge;
    // (on a tall screen the zone bar takes the counters' place in a flight)
    E('leftCol').hidden = reveal || (fly && innerHeight > innerWidth);
    // (nothing round the springboard while you're on it)
    E('chestRow').hidden = charge;
    $('#touch').style.visibility = fly || reveal || down || charge ? 'hidden' : '';
    if (!charge) E('meter').classList.remove('full', 'locked');
    if (fly || reveal) E('tideBox').hidden = true;
    if (busy()) E('toasts').textContent = '';
    else if (held.length) for (const t of held.splice(0)) toast(...t);
    if (!fly) E('flightNote').hidden = true;
    updateMain();
    showLevel();
}
let pumpN = 0;
function updateMain() {
    const b = E('mainBtn'), m = uiMode, A = actions.autos ? actions.autos() : {};
    let txt = 'LIFT', sub = '+' + fmt(liftGain(S, boostsOn(), crewOf(othersN())) * CF.streakMult(pumpN)) + ' Power', cls = 'lift';
    if (m === 'zone') { txt = 'LEAP!'; sub = 'jump up to ' + fmt(Math.round(CF.leapDist(S.power || 0, 1))) + ' studs'; cls = 'tap'; }
    if (m === 'charge' || m === 'wait') { txt = 'STOP!'; sub = 'at the top = PERFECT'; cls = 'stop'; }
    if (m === 'reveal') { txt = 'OPEN'; sub = ''; cls = 'open'; }
    setText('mainTxt', txt); setText('mainSub', sub);
    if (b.dataset.cls !== cls) { b.classList.remove('lift', 'tap', 'stop', 'open'); b.classList.add(cls); b.dataset.cls = cls; }
    E('auLift').hidden = m !== 'walk' && m !== 'land';
    E('auLeap').hidden = !(m === 'zone' || (m === 'charge' && A.leap));
    E('auOpen').hidden = m === 'charge';
    E('autoRow').hidden = m === 'charge' && !A.leap;
    E('auLift').classList.toggle('on', !!A.lift); E('auLeap').classList.toggle('on', !!A.leap); E('auOpen').classList.toggle('on', !!A.open);
    E('pumpBadge').hidden = !(pumpN > 0 && (m === 'walk' || m === 'land'));
    // (on a touch screen the offer is on the Shop tile instead: there's no room by the big button)
    E('upBtn').hidden = isTouch || !(offered && (m === 'walk' || m === 'zone' || m === 'land'));
    const onTile = isTouch && !!offered;
    E('tShop').classList.toggle('up', onTile);
    setText('shopTxt', onTile ? 'UPGRADE' : 'Shop');
}
// ----- the one-tap upgrade: the next training gear as soon as you can pay for it; else a cheap upgrade that won't hold the gear up -----
let offered = null;
const UP_WHAT = { walk: '+5% speed', tap: 'wider PERFECT', luck: '+8% Luck', slots: '+1 pedestal' };
function upgradeOffer() {
    const g = CF.maxGear(S) + 1, G = GEAR[g], sh = S.shells || 0, open = G && (S.rebirths | 0) >= G.reb;
    if (open && sh >= G.cost) return { kind: 'gear', i: g, name: G.name, cost: G.cost, what: 'x' + Math.round(G.power / (GEAR[S.gear | 0] || GEAR[0]).power * 10) / 10 + ' Power' };
    let best = null;
    for (const U of UPGRADES) {
        const n = upLevel(S, U.id);
        if (!UP_WHAT[U.id] || n >= U.max) continue;
        const c = upgradeCost(U, n);
        if (c <= sh && (!open || c <= G.cost * 0.35) && (!best || c < best.cost)) best = { kind: 'up', id: U.id, name: U.name, cost: c, what: UP_WHAT[U.id] };
    }
    return best;
}
function buyOffer() { if (!offered || !actions.upgrade) return; actions.upgrade(offered); offered = null; updateMain(); }
// ----- your Jumper Level (it walks you faster), celebrated once you're free to see it -----
let hudLv = 0, lvWait = 0;
function showLevel() {
    if (!lvWait || (uiMode !== 'walk' && uiMode !== 'zone') || anyPopup()) return;
    const lv = lvWait;
    lvWait = 0;
    popup('up', 'LEVEL ' + lv + '!', 'You walk ' + Math.round(CF.levelSpeed(lv) * 100) + '% faster now', '#d8621a');
    sfx('levelup');
    if (actions.leveled) actions.leveled();
}
// the Pump Streak (lifting in rhythm): its badge over the button
export function pump(n) {
    if (n === pumpN) return;
    const up = n > pumpN;
    pumpN = n;
    if (n > 0) setText('pumpBadge', 'PUMP STREAK x' + n + ' · +' + Math.round((CF.streakMult(n) - 1) * 100) + '%');
    updateMain();
    if (up && n > 0) bump('#pumpBadge');
}
const othersN = () => { let n = 0; const r = net.room; if (r && r.state && r.state.players) r.state.players.forEach((p, id) => { if (!p.bot && id !== r.sessionId) n++; }); return n; };
const texts = {};
function setText(id, v) { if (texts[id] === v) return; texts[id] = v; const el = E(id); if (el) el.textContent = v; }
function setHtml(id, v) { if (texts[id] === v) return; texts[id] = v; const el = E(id); if (el) { el.innerHTML = v; paintSvgs(el); } }
export function updateHud() {
    target.shells = S.shells || 0; target.gems = S.gems || 0; target.power = S.power || 0;
    // the quest line
    const q = QUESTS[S.qi | 0];
    if (q) {
        const v = questValue(S, q.kind), k = clamp(v / q.n, 0, 1);
        setText('questTxt', q.text + (q.n > 1 && q.kind !== 'zone' && q.kind !== 'gear' ? ' (' + fmt(Math.min(v, q.n)) + '/' + fmt(q.n) + ')' : ''));
        E('questFill').style.transform = 'scaleX(' + k.toFixed(3) + ')';
    } else setText('questTxt', 'Every quest done: you are a Leap Loot legend!');
    // rebirth, gifts, wheel
    const rp = rebirthPct(S);
    setText('rebTxt', rp >= 100 ? 'READY' : rp + '%');
    E('bdReb').hidden = rp < 100;
    const giftsReady = GIFTS.filter((g, i) => !(S.gifts && S.gifts[i]) && playMins() >= g.min).length;
    E('bdGift').hidden = !giftsReady; setText('bdGift', String(giftsReady));
    const nextGift = GIFTS.findIndex((g, i) => !(S.gifts && S.gifts[i]));
    setText('giftTxt', giftsReady ? 'Claim!' : nextGift >= 0 ? clock(Math.max(0, GIFTS[nextGift].min * 60 - playMins() * 60)) : 'Gifts');
    const spins = spinsNow();
    E('bdWheel').hidden = !spins; setText('bdWheel', String(spins));
    setText('wheelTxt', spins ? 'Spin!' : clock(Math.max(0, ((S.spinAt || 0) - now()) / 1000)));
    // boosts
    const B = boostsOn(), x = S.x2 || {};
    for (const [k, id] of [['s', 'bxSt'], ['p', 'bxPt'], ['l', 'bxLt']]) {
        const left = Math.max(0, ((x[k] || 0) - now()) / 1000), el = E('bx' + k.toUpperCase());
        setHtml(id, left > 0 ? clock(left) : ic('gem') + BOOSTS.find((b) => b.id === k).gems);
        el.classList.toggle('live', left > 0);
    }
    void B;
    const ads = actions.adsAvailable ? actions.adsAvailable() : false;
    E('bxAd').hidden = !ads;
    // the chest
    const bank = actions.bankNow ? actions.bankNow() : S.bank || 0, cap = (S.rate || 0) * chestMins(S) * 60;
    setText('chestTxt', S.plot >= 0 ? 'Chest: ' + fmt(bank) + (cap > 0 ? ' / ' + fmt(cap) : '') : 'No hut yet');
    E('chestRow').classList.toggle('full', cap > 0 && bank >= cap * 0.999);
    // the tide
    const td = tideAt(now());
    const tb = E('tideBox');
    tb.hidden = uiMode === 'reveal' || uiMode === 'fly' || !(td.on || td.next < 300);
    if (!tb.hidden) { tb.classList.toggle('soon', !td.on); setText('tideBox', td.on ? 'TREASURE TIDE! x2 Luck · ' + clock(td.left) : 'Treasure Tide in ' + clock(td.next)); }
    // your reach: how far a PERFECT jump takes you now, and the next zone
    const reach = CF.leapDist(S.power || 0, 1), zr = CF.zoneAt(reach), newZone = zr > (S.bestZone ?? -1), nx = ZONES[zr + 1];
    setText('reachTxt', newZone ? ZONES[zr].name + ' is in reach: LEAP!' : 'Jump reach ' + fmt(Math.round(reach)) + ' studs' + (nx ? ' · ' + nx.name + ' at ' + nx.d0 : ''));
    const rk = newZone || !nx ? 1 : clamp((reach - ZONES[zr].d0) / (nx.d0 - ZONES[zr].d0), 0, 1);
    E('reachFill').style.transform = 'scaleX(' + rk.toFixed(3) + ')';
    E('reachBox').classList.toggle('hot', newZone);
    // your level, and how far to the next (once your progress has arrived: loading it is no level-up)
    if (S.loaded) {
        const lv = CF.levelOf(S), a = CF.levelAt(lv), b = CF.levelAt(lv + 1);
        setText('powLv', 'Lv ' + lv);
        E('powBarFill').style.transform = 'scaleX(' + clamp(((S.topPower || 0) - a) / (b - a), 0, 1).toFixed(3) + ')';
        if (hudLv && lv > hudLv) lvWait = lv;
        hudLv = lv;
    }
    offered = upgradeOffer();
    if (offered) { setText('upName', offered.name); setHtml('upSub', ic('shell') + fmt(offered.cost) + ' · ' + offered.what); }
    updateMain();
    showLevel();
    if (!E('modal').hidden) liveRefresh();
}
const playMins = () => Math.max(0, (now() - (S.joinedAt || now())) / 60000);
function spinsNow() {
    // spins waiting: what the server said, plus any that have come since (one every spinMins up to spinMax)
    let n = S.spins | 0;
    if (S.spinAt && now() >= S.spinAt && n < CFG.spinMax) n = Math.min(CFG.spinMax, n + 1 + Math.floor((now() - S.spinAt) / (CFG.spinMins * 60000)));
    return n;
}
// every frame: the counters count towards their values
export function tick(dt, info) {
    for (const k of ['shells', 'gems', 'power']) {
        const t = target[k];
        if (shown[k] === t) continue;
        const d = t - shown[k];
        shown[k] = Math.abs(d) < 1 || shown[k] < 0 ? t : shown[k] + d * Math.min(1, dt * 9);
        setText(k === 'shells' ? 'shellVal' : k === 'gems' ? 'gemVal' : 'powVal', fmt(shown[k]));
    }
    reelTick(dt);
    void info;
}
export function measureHud() { /* (nothing to measure: the layout is all CSS) */ }

// ----- the power meter on a springboard: it swings up and down; LEAP / STOP stops it (near the top, in the gold: PERFECT) -----
const GRADES = { perfect: { text: 'PERFECT!', color: '#ffe24a' }, great: { text: 'GREAT!', color: '#8af06a' }, good: { text: 'GOOD', color: '#fff2b0' }, weak: { text: 'WEAK...', color: '#ff9a8a' } };
let meterV = -1, meterPerfect = CFG.perfectAt, streakNow = 0;
export function meterStart(perfect) {
    meterPerfect = perfect; meterV = -1;
    const m = E('meter');
    m.classList.remove('locked', 'full');
    m.style.setProperty('--perfect', ((1 - perfect) * 100).toFixed(1) + '%');
    setText('meterTap', 'STOP!');
    setText('meterMax', 'Top: ' + fmt(Math.round(CF.leapDist(S.power || 0, 1))) + ' studs');
    E('grade').hidden = true;
    gainWait = null;
    E('meterStreak').hidden = streakNow < 1;
    if (streakNow > 0) setText('meterStreak', 'PERFECT x' + streakNow + ': keep it going!');
    meter(0);
}
export function meter(v) {
    if (Math.abs(v - meterV) < 0.0015) return;
    meterV = v;
    E('meterShade').style.transform = 'scaleY(' + (1 - v).toFixed(4) + ')';
    E('meterMark').style.transform = 'translateY(' + ((1 - v) * 100).toFixed(2) + '%)';
    const full = v >= meterPerfect;
    E('meter').classList.toggle('full', full);
    setText('meterInfo', fmt(CF.leapDist(S.power || 0, full ? 1 : v)) + ' studs');
}
export function meterLock(v, g) {
    meterV = -1;
    meter(v);
    const m = E('meter');
    m.classList.add('locked'); m.classList.toggle('full', g.perfect);
    setText('meterTap', GRADES[g.grade].text);
    setText('meterInfo', fmt(CF.leapDist(S.power || 0, g.charge)) + ' studs');
    // the grade, big, over the springboard
    const G = GRADES[g.grade], el = E('grade');
    el.textContent = G.text; el.style.color = G.color; el.hidden = false;
    if (el.animate) { const a = el.animate([{ transform: 'translate(-50%, -50%) scale(0.3)', opacity: 0 }, { transform: 'translate(-50%, -50%) scale(1.18)', opacity: 1, offset: 0.18 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.3 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.75 }, { transform: 'translate(-50%, -80%) scale(1)', opacity: 0 }], { duration: 1150, fill: 'forwards' }); a.onfinish = () => { el.hidden = true; a.cancel(); }; }
}
export function streak(n) { streakNow = n | 0; }
// ----- the flight's zone bar: one equal stretch for each zone, the marker where you are -----
let zoneBuilt = false, markX = -1, segs = [], litTo = -2, zoneD = -1;
function buildZoneBar() {
    const box = E('zoneSegs'), hex = (n) => '#' + n.toString(16).padStart(6, '0');
    for (const Z of ZONES) { const s = document.createElement('div'); s.className = 'zs'; s.style.width = (100 / ZONES.length) + '%'; s.style.background = 'linear-gradient(' + hex(Z.ground) + ', ' + hex(Z.ground2) + ')'; s.textContent = Z.name.split(' ')[0]; if (Z.id === 'starfall' || Z.id === 'volcano') s.style.color = '#fff'; box.appendChild(s); segs.push(s); }
    zoneBuilt = true;
}
export function zoneBar(on, d) {
    if (!on) { markX = -1; litTo = -2; zoneD = -1; return; }
    if (!zoneBuilt) buildZoneBar();
    const z = CF.zoneAt(d), d0 = ZONES[z].d0, d1 = z + 1 < ZONES.length ? ZONES[z + 1].d0 : CF.FIELD_LEN, f = (z + clamp((d - d0) / (d1 - d0), 0, 1)) / ZONES.length;
    // (the marker moves as a share of the bar's width: nothing is measured in a frame; the words a few times a second at most)
    const x = Math.round(f * 1000);
    if (x !== markX) { markX = x; E('zoneMark').style.transform = 'translateX(' + (x / 10) + '%)'; }
    if (z !== litTo) { litTo = z; segs.forEach((s, i) => s.classList.toggle('lit', i <= z)); }
    const studs = Math.floor(d);
    if (studs !== zoneD && (Math.abs(studs - zoneD) > 2 || d === 0)) { zoneD = studs; setText('zoneDist', studs + ' studs'); }
}
export function ringCount(n, of) {
    E('ringCount').hidden = !of;
    setText('ringTxt', n + ' / ' + of);
    if (n) bump('#ringCount');
}
export function zoneCross(z) { flightNote('Into ' + ZONES[z].name + '!', '#fff3b0'); }
// a line under the zone bar in a flight
let noteT = 0;
export function flightNote(text, color) {
    const el = E('flightNote');
    el.textContent = text; el.style.color = color || '#fff'; el.hidden = false;
    clearTimeout(noteT); noteT = setTimeout(() => { el.hidden = true; }, 2300);
}
// ----- a leap's result -----
let resT = 0;
export function leapResult(r) {
    const el = E('result');
    setText('resDist', Math.round(r.d) + ' STUDS!');
    setText('resZone', ZONES[r.zone].name);
    E('resTags').innerHTML = (r.perfect ? '<b class="tagP">PERFECT</b>' : '') + (r.rings ? '<b class="tagR">' + svgI('ring') + r.rings + '/' + r.of + '</b>' : '') + (r.best ? '<b class="tagB o1">NEW BEST!</b>' : '');
    paintSvgs(E('resTags'));
    E('resGain').hidden = true;
    el.hidden = false; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
    clearTimeout(resT); resT = setTimeout(() => { el.hidden = true; }, 2600);
    showGain();
}
let gainWait = null;
// { gain, reach (your PERFECT distance now), up (studs further than before), zone (landed in: further trains more) }: shown with the
// result (or when it comes up)
export function resultGain(g) { gainWait = g; if (!E('result').hidden) showGain(); }
function showGain() {
    const g = gainWait;
    if (!g) return;
    gainWait = null;
    const zk = CF.zoneTraining(g.zone);
    E('resGain').innerHTML = '<b class="o1">' + ic('power') + '+' + fmt(g.gain) + ' Jump Power' + (zk > 1 ? ' <em>x' + zk + ' zone</em>' : '') + '</b><span class="o1">Next jump: up to ' + fmt(Math.round(g.reach)) + ' studs' + (g.up > 0 ? ' (+' + fmt(g.up) + ')' : '') + '</span>';
    E('resGain').hidden = false;
    clearTimeout(resT); resT = setTimeout(() => { E('result').hidden = true; }, 3000);
}
// one more tag on the leap's result (NEW ZONE!), while it's still up
export function resultTag(text) { if (E('result').hidden) return; E('resTags').insertAdjacentHTML('beforeend', '<b class="tagB o1" style="background:#3fb6ff">' + esc(text) + '</b>'); }
// ----- opening a crate: TAP TO OPEN, the reel spins past the zone's critters and stops on yours, then the card -----
export function revealWait(z, auto, rings, streakN, gain) {
    const R = E('reveal');
    E('result').hidden = true;
    R.classList.remove('opened');
    setText('rvTitle', auto ? 'OPENING…' : 'TAP TO OPEN!');
    setText('rvSub', ZONES[z].crate.name);
    E('revealTop').style.color = '#fff';
    const bonus = [];
    if (gain > 0) bonus.push('<b class="rbPower">' + ic('power') + '+' + fmt(gain) + ' Jump Power</b>');
    if (rings > 0) bonus.push('<b class="rbRing">' + svgI('ring') + rings + ' ring' + (rings > 1 ? 's' : '') + ': +' + Math.round(rings * CFG.ringLuck * 100) + '% luck</b>');
    if (streakN > 1) bonus.push('<b class="rbStreak">PERFECT x' + streakN + ': +' + Math.round((CF.leapStreakMult(streakN) - 1) * 100) + '% Shells</b>');
    E('rvBonus').innerHTML = bonus.join(''); paintSvgs(E('rvBonus'));
    reel = null;
    E('reel').hidden = true;
    E('revealCard').hidden = true;
    setText('rvGo', 'Tap to open');
    setText('rvAutoTxt', 'Auto: ' + (auto ? 'On' : 'Off'));
}
export function revealBusy() { setText('rvTitle', 'OPENING…'); setText('rvGo', 'Skip'); }
// the strip: REEL_N cards ITEM rem apart, the winner at REEL_AT; it eases to a stop with the winner under the pin
const REEL_N = 30, REEL_AT = 25, ITEM = 6.8;
let reel = null;
export function reelStart(z, sp, secs, done) {
    const pool = CF.oddsOf(z, 1), w = pool.map((o) => Math.sqrt(o.p)), sum = w.reduce((a, b) => a + b, 0);
    // (the rarer ones show up more than they drop, so there's something to hope for)
    const pick = () => { let x = Math.random() * sum; for (let i = 0; i < pool.length; i++) { if (x < w[i]) return pool[i].id; x -= w[i]; } return pool[0].id; };
    const ids = Array.from({ length: REEL_N }, (_, i) => (i === REEL_AT ? sp : pick()));
    const best = pool.slice().sort((a, b) => b.rar - a.rar)[0];
    if (best && best.id !== sp && Math.random() < 0.55) ids[REEL_AT + (Math.random() < 0.5 ? 1 : -1)] = best.id;
    const strip = E('reelStrip');
    strip.innerHTML = ids.map((id, i) => { const C = critterById[id]; return '<div class="ri' + (i === REEL_AT ? ' win' : '') + '" style="--rc:' + rarCol(C.rar) + '"><canvas data-crit="' + id + '" width="128" height="128"></canvas><span>' + esc(C.name) + '</span></div>'; }).join('');
    fillPics(strip);
    setReel(0);
    const R = E('reel');
    R.classList.remove('stop'); R.hidden = false;
    setText('rvTitle', 'OPENING…'); setText('rvGo', 'Skip');
    reel = { t: 0, secs, to: (REEL_AT + (Math.random() - 0.5) * 0.7) * ITEM, at: 0, settle: 0, done };
}
function setReel(x) { E('reelStrip').style.transform = 'translate3d(' + (-x).toFixed(3) + 'rem, 0, 0)'; }
export function reelSkip() { if (reel) reel.t = Math.max(reel.t, reel.secs); }
function reelTick(dt) {
    const L = reel;
    if (!L) return;
    L.t += dt;
    const k = Math.min(1, L.t / L.secs);
    let x = L.to * (1 - Math.pow(1 - k, 3.2));
    if (k >= 1) {
        // settle: the winner to the middle
        L.settle += dt;
        const s = Math.min(1, L.settle / 0.2);
        x = L.to + (REEL_AT * ITEM - L.to) * s * s * (3 - 2 * s);
        if (s >= 1) {
            reel = null;
            setReel(REEL_AT * ITEM);
            E('reel').classList.add('stop');
            sfx('full');
            setTimeout(() => { if (L.done) L.done(); }, 420);
            return;
        }
    }
    const at = Math.round(x / ITEM);
    if (at !== L.at) { L.at = at; sfx('spin'); }
    setReel(x);
}
export function reveal(m) {
    const C = critterById[m.sp], R = RARITIES[C.rar];
    reel = null;
    E('reel').hidden = true;
    E('reveal').classList.add('opened');
    E('revealRays').style.background = `repeating-conic-gradient(from 0deg, ${R.color}55 0deg 9deg, rgba(255,255,255,0) 9deg 22.5deg)`;
    setText('rvTitle', C.rar >= 4 ? R.name.toUpperCase() + '!' : C.rar >= 3 ? 'EPIC FIND!' : 'YOU GOT');
    E('revealTop').style.color = C.rar >= 3 ? R.color : '#fff';
    setText('rvSub', '');
    E('rvBonus').innerHTML = '';
    E('revealCard').hidden = false;
    E('rcNew').hidden = !m.isNew;
    setText('rcName', C.name);
    setText('rcRar', R.name.toUpperCase()); E('rcRar').style.color = R.color;
    setText('rcInc', '+' + fmt(critterInc(C.id, 1) * shellMult(S, boostsOn(), 0)) + ' Shells / s');
    const extra = (m.streak > 1 ? ' (streak +' + Math.round((CF.leapStreakMult(m.streak) - 1) * 100) + '%)' : '');
    setText('rcMore', m.sold ? 'Backpack full: sold for ' + fmt(m.sold) + ' Shells' : (m.shells ? '+' + fmt(m.shells) + ' Shells inside!' + extra : ''));
    setText('rvGo', 'Continue');
}
export function revealHide() { reel = null; E('reel').hidden = true; E('reveal').hidden = true; }
// the critters' portraits drawn ahead, one at a time in quiet moments (the reel and the panels then open without a hitch)
let warmAt = 0;
export function prewarmIcons(quiet) {
    const next = () => {
        if (warmAt >= CRITTERS.length) return;
        if (!quiet || quiet()) { try { critterIconCanvas(CRITTERS[warmAt].id, 128); } catch (e) { /* drawn when shown */ } warmAt++; }
        setTimeout(next, 160);
    };
    next();
}

// ----- what the server said -----
export function questDone(m) { toast((m.text || 'Quest done!') + (m.reward ? '  <b style="color:#ffe24a">+ ' + esc(m.reward) + '</b>' : ''), '#7dff6b', true); bump('#questBox'); }
export function codeResult(m) { toast(m.ok ? 'Code: ' + m.text : m.text || 'That code does nothing', m.ok ? '#7dff6b' : '#ff8a7a'); sfx(m.ok ? 'reward' : 'denied'); if (m.ok) closePanel(); }
const WHY = {
    broke: 'Not enough Shells', gems: 'Not enough Gems', full: 'Your backpack is full: release some critters, or get a Bigger Backpack', zone: 'Stand in the Leap Zone at the end of the pier',
    far: 'Get closer first', locked: 'Locked: rebirth more first', max: 'Already maxed out', fast: 'Slow down a little!', busy: 'Not right now', nothing: 'Nothing to collect yet', owned: 'You have that already',
    need: 'Not strong enough yet', placed: 'Take it off its pedestal first', none: 'Nothing there', used: 'Already used', wait: 'Not ready yet', flying: 'Not while you\'re flying!', slot: 'That pedestal isn\'t open yet',
    empty: 'Your Shell Chest is empty', done: 'Already done', unfinished: 'Not finished yet', verify: 'Couldn\'t check that ad: try again later',
};
export function refused(m) {
    if (m.why === 'locked' && m.reb) { toast('Needs ' + m.reb + ' rebirth' + (m.reb > 1 ? 's' : ''), '#ff8a7a'); return; }
    if (m.why === 'power' && m.need) { toast('Reach ' + fmt(m.need) + ' Jump Power first (you have ' + fmt(m.cur || S.power) + ')', '#ff8a7a'); return; }
    if (m.why === 'broke' && m.need) { toast('Not enough ' + (m.what === 'boost' || m.what === 'lucky' || m.gems ? 'Gems' : 'Shells') + ': ' + fmt(m.need) + ' needed', '#ff8a7a'); return; }
    toast(m.text || WHY[m.why] || 'Can\'t do that right now', '#ff8a7a');
}
export function offlineCard(m) { popup('chest', 'WELCOME BACK!', 'Your critters filled your chest with ' + fmt(m.shells) + ' Shells while you were away', '#1e8a3a'); }
export function rebirthCard(m) { popup('rebirth', 'REBIRTH ' + (m.r || S.rebirths) + '!', 'x' + rebirthMult(m.r || S.rebirths) + ' Shells and Power for good!', '#1e8a3a'); closePanel(); }
let boardsData = null;
export function setBoardsData(m) { boardsData = m; if (panelKind === 'boards') renderPanel(); }

// ===================================================================================================================================
// panels
// ===================================================================================================================================
let panelKind = '', panelTab = '', sel = null, liveT = 0, panelOpenAt = 0;
const TAB_OF = { gear: ['shop', 'gear'], ups: ['shop', 'ups'], boosts: ['shop', 'boosts'], styles: ['shop', 'styles'], wheel: ['wheel', ''], gifts: ['gifts', ''] };
export function openPanel(kind, tab) {
    if (TAB_OF[kind] && !tab) { tab = TAB_OF[kind][1]; kind = TAB_OF[kind][0]; }
    const P = PANELS[kind];
    if (!P) return;
    const was = !E('modal').hidden;
    panelKind = kind; panelTab = tab || (P.tabs ? P.tabs[0][0] : ''); sel = null;
    if (!was) panelOpenAt = performance.now();
    renderPanel();
    E('modal').hidden = false;
    moreSet(false);
    if (!was) { sfx('open'); setMusicDuck(true); if (actions.onPanel) actions.onPanel(true, kind); }
}
export function closePanel() {
    if (E('modal').hidden) return false;
    E('modal').hidden = true; E('modal').innerHTML = ''; panelKind = '';
    sfx('close'); setMusicDuck(false);
    BX.hideAdScreen();
    if (actions.onPanel) actions.onPanel(false);
    return true;
}
export const panelIs = (k) => !E('modal').hidden && panelKind === k;
export function refreshPanels() { if (!E('modal').hidden && !(panelKind === 'wheel' && spinning)) renderPanel(true); }
// timers in an open panel tick once a second
function liveRefresh() { if (performance.now() - liveT < 900) return; liveT = performance.now(); if (['gifts', 'wheel', 'shop', 'daily', 'rebirth', 'quests'].includes(panelKind) && !spinning) renderPanel(true); }
export const anyPopup = () => !E('confirm').hidden || !E('modal').hidden;
export function closeTop() { if (!E('confirm').hidden) { E('confirm').hidden = true; return true; } if (!E('moreMenu').hidden) { moreSet(false); return true; } return closePanel(); }
function renderPanel(soft) {
    const P = PANELS[panelKind];
    if (!P) return;
    const body = P.body(panelTab);
    const scroll = soft ? (E('modal').querySelector('.pbody') || {}).scrollTop || 0 : 0;
    const tabs = P.tabs ? '<div class="ptabs">' + P.tabs.map(([id, name]) => `<button class="ptab${id === panelTab ? ' on' : ''}" data-tab="${id}">${name}</button>`).join('') + '</div>' : '';
    E('modal').innerHTML = `<div class="panel${soft || panelOpenAt < performance.now() - 300 ? '' : ' pop'}" role="dialog"><div class="phead"><h2 class="o">${P.title(panelTab)}</h2><button class="btn x g-coral o" data-act="close" aria-label="Close">X</button></div>${tabs}<div class="pbody">${body}</div>${P.foot ? '<div class="pfoot">' + P.foot(panelTab) + '</div>' : ''}</div>`;
    paintSvgs(E('modal'));
    fillPics(E('modal'));
    if (soft) { const b = E('modal').querySelector('.pbody'); if (b) b.scrollTop = scroll; }
    if (P.after) P.after(panelTab);
}
// pictures in the cards: <canvas data-crit="sp" data-sil="1">, <canvas data-gear="i">, <canvas data-crate="z">
function fillPics(root) {
    for (const cv of root.querySelectorAll('canvas[data-crit],canvas[data-gear],canvas[data-crate]')) {
        let src = null;
        try {
            if (cv.dataset.crit) src = critterIconCanvas(cv.dataset.crit, 128, { silhouette: cv.dataset.sil === '1' });
            else if (cv.dataset.gear) src = gearIcon(+cv.dataset.gear, 128);
            else src = crateIcon(+cv.dataset.crate, 128);
        } catch (e) { src = null; }
        if (!src) continue;
        cv.width = 128; cv.height = 128;
        cv.getContext('2d').drawImage(src, 0, 0, 128, 128);
    }
}
const crit = (sp, sil) => `<canvas data-crit="${sp}"${sil ? ' data-sil="1"' : ''} width="128" height="128"></canvas>`;
const price = (n, gems) => (gems ? ic('gem') + fmt(n) : ic('shell') + fmt(n));
const canPay = (n, gems) => (gems ? (S.gems || 0) >= n : (S.shells || 0) >= n);
const placedSet = () => new Set((S.placed || []).filter((x) => x >= 0));

const PANELS = {
    // ----- your critters -----
    critters: {
        title: () => 'YOUR CRITTERS',
        body() {
            const list = (S.critters || []).slice(), placed = placedSet(), mult = shellMult(S, boostsOn(), 0);
            list.sort((a, b) => (placed.has(b.id) - placed.has(a.id)) || critterInc(b.sp, b.lv) - critterInc(a.sp, a.lv));
            if (!list.length) return '<p class="muted">No critters yet. Leap from the end of the pier: a crate drops where you land, and a critter is inside!</p>';
            const head = `<div class="muted" style="margin-bottom:0.5rem">On pedestals: <b>${placed.size} / ${slotsOf(S)}</b> · Backpack: <b>${list.length} / ${bagOf(S)}</b> · Income: <b>${fmt(S.rate || 0)}</b> Shells/s</div>`;
            return head + '<div class="grid">' + list.map((c) => {
                const C = critterById[c.sp]; if (!C) return '';
                return `<button class="card${sel === c.id ? ' sel' : ''}" data-act="pick" data-id="${c.id}">${placed.has(c.id) ? '<span class="pin">HUT</span>' : ''}<span class="lv">Lv ${c.lv}</span>${crit(c.sp)}<span class="nm">${esc(C.name)}</span><span class="rr" style="color:${rarCol(C.rar)}">${RARITIES[C.rar].name}</span><span class="sm">+${fmt(critterInc(c.sp, c.lv) * mult)}/s</span></button>`;
            }).join('') + '</div>';
        },
        foot() {
            const c = (S.critters || []).find((k) => k.id === sel);
            if (!c) return '<button class="btn g-leaf o1" data-act="placeBest" style="height:2.6rem;padding:0 1rem">Place Best</button><span class="muted">Tap a critter to place it, level it up or release it.</span>';
            const C = critterById[c.sp], on = placedSet().has(c.id), lc = levelCost(c.sp, c.lv), max = c.lv >= LV_MAX;
            return `<b style="flex:1">${esc(C.name)} · Lv ${c.lv}</b>`
                + (on ? '<button class="btn g-grey o1" data-act="unplace" style="height:2.6rem;padding:0 0.9rem">Take off</button>' : '<button class="btn g-leaf o1" data-act="place" style="height:2.6rem;padding:0 0.9rem">Place</button>')
                + `<button class="btn g-sun o1" data-act="levelUp" style="height:2.6rem;padding:0 0.9rem" ${max || !canPay(lc) ? 'disabled' : ''}>${max ? 'MAX' : 'Level Up ' + price(lc)}</button>`
                + `<button class="btn g-coral o1" data-act="release" style="height:2.6rem;padding:0 0.9rem" ${on ? 'disabled' : ''}>Release +${fmt(releaseValue(c.sp, c.lv))}</button>`;
        },
    },
    // ----- the Index -----
    index: {
        title: () => 'THE INDEX',
        tabs: ZONES.map((Z, i) => [String(i), String(i + 1)]),
        body(tab) {
            const z = +tab || 0, Z = ZONES[z], set = setOfZone(z), found = set.filter((c) => S.index && S.index[c.id]).length, done = found >= set.length, paid = S.sets && S.sets[z];
            const odds = oddsOf(z, luckOf(S, boostsOn(), tideAt(now()).on));
            const reach = (S.bestZone ?? -1) >= z;
            return `<div class="row" style="background:#fff4d8"><canvas data-crate="${z}" width="128" height="128"></canvas><div class="info"><div class="t">${esc(Z.name)}</div><div class="d">From ${Z.d0} studs · ${esc(Z.crate.name)}${reach ? '' : ' · a PERFECT leap needs about ' + fmt(powerFor(Z.d0)) + ' Power'}</div><div class="bar" style="margin-top:0.35rem"><i style="width:${Math.round(found / set.length * 100)}%"></i></div><div class="d" style="margin-top:0.2rem">${found} / ${set.length} found · complete it: +10% Shells for good + ${setGems(z)} Gems ${paid ? '<b style="color:#1e8a3a">(done!)</b>' : ''}</div></div></div>`
                + '<div class="grid">' + CF.crittersOfZone(z).map((C) => {
                    const n = S.index && S.index[C.id], o = odds.find((x) => x.id === C.id);
                    return `<div class="card${n ? '' : ' unk'}">${crit(C.id, !n)}<span class="nm">${n ? esc(C.name) : '???'}</span><span class="rr" style="color:${rarCol(C.rar)}">${RARITIES[C.rar].name}</span><span class="sm">${o ? (o.p * 100 < 1 ? (o.p * 100).toFixed(2) : (o.p * 100).toFixed(1)) + '%' : ''}${n ? ' · found ' + n + 'x' : ''}</span></div>`;
                }).join('') + '</div>' + (done ? '' : '');
        },
        foot: () => `<span class="muted">Found ${indexCount(S.index)} of ${CRITTERS.length} critters · Luck x${luckOf(S, boostsOn(), tideAt(now()).on).toFixed(2)}</span>`,
    },
    // ----- the shop: gear, upgrades, boosts, styles -----
    shop: {
        title: (t) => ({ gear: 'GEAR SHACK', ups: 'UPGRADE HUT', boosts: 'BOOSTS', styles: 'STYLE STAND' }[t] || 'SHOP'),
        tabs: [['gear', 'Gear'], ['ups', 'Upgrades'], ['boosts', 'Boosts'], ['styles', 'Styles']],
        body(tab) {
            if (tab === 'gear') {
                const pm = CF.powerMult(S, boostsOn(), 0);
                return GEAR.map((G, i) => {
                    const own = S.gears && S.gears[i], eq = (S.gear | 0) === i, lock = (S.rebirths | 0) < G.reb;
                    const btn = eq ? '<button class="btn g-grey o1" disabled>In hand</button>' : own ? `<button class="btn g-sea o1" data-act="equipGear" data-i="${i}">Use</button>` : lock ? `<button class="btn g-grey o1" disabled>${svgI('lock')} ${G.reb} rebirth${G.reb > 1 ? 's' : ''}</button>` : `<button class="btn g-sun o1" data-act="buyGear" data-i="${i}" ${canPay(G.cost) ? '' : 'disabled'}>${price(G.cost)}</button>`;
                    return `<div class="row${lock && !own ? ' locked' : ''}"><canvas data-gear="${i}" width="128" height="128"></canvas><div class="info"><div class="t">${esc(G.name)}</div><div class="d">+${fmt(G.power * pm)} Jump Power a lift</div></div>${btn}</div>`;
                }).join('');
            }
            if (tab === 'ups') {
                return UPGRADES.map((U) => {
                    const n = upLevel(S, U.id), max = n >= U.max, cost = upgradeCost(U, n);
                    return `<div class="row"><div class="pic">${svgI(U.icon)}</div><div class="info"><div class="t">${esc(U.name)} <span class="muted">Lv ${n}/${U.max}</span></div><div class="d">${esc(U.text)}</div><div class="pips">${Array.from({ length: U.max }, (_, j) => `<i class="${j < n ? 'on' : ''}"></i>`).join('')}</div></div>${max ? '<button class="btn g-grey o1" disabled>MAX</button>' : `<button class="btn g-sun o1" data-act="buyUp" data-id="${U.id}" ${canPay(cost) ? '' : 'disabled'}>${price(cost)}</button>`}</div>`;
                }).join('');
            }
            if (tab === 'boosts') {
                const x = S.x2 || {}, ads = actions.adsAvailable ? actions.adsAvailable() : false;
                return BOOSTS.map((B) => {
                    const left = Math.max(0, ((x[B.id] || 0) - now()) / 1000);
                    return `<div class="row"><div class="pic">${B.id === 's' ? ic('shell') : B.id === 'p' ? ic('power') : svgI('clover')}</div><div class="info"><div class="t">${esc(B.name)} <span class="muted">${B.mins} min${left ? ' · ' + clock(left) + ' left' : ''}</span></div><div class="d">${esc(B.text)}${left ? ' (buying adds time)' : ''}</div></div><button class="btn g-gem o1" data-act="boost" data-id="${B.id}" ${canPay(B.gems, true) ? '' : 'disabled'}>${price(B.gems, true)}</button></div>`;
                }).join('')
                    + `<div class="row"><canvas data-crate="${Math.max(0, S.bestZone | 0)}" width="128" height="128"></canvas><div class="info"><div class="t">Lucky Crate</div><div class="d">A crate from the furthest zone you've reached (${esc(ZONES[Math.max(0, S.bestZone | 0)].name)})</div></div><button class="btn g-gem o1" data-act="luckyCrate" ${canPay(LUCKY_CRATE_GEMS, true) ? '' : 'disabled'}>${price(LUCKY_CRATE_GEMS, true)}</button></div>`
                    + (ads ? Object.entries(CF.AD_REWARDS).map(([pl, A]) => `<div class="row" style="background:#eafaff"><div class="pic">${svgI('play')}</div><div class="info"><div class="t">FREE: ${esc(A.text)}</div><div class="d">Watch a short ad</div></div><button class="btn g-leaf o1" data-act="ad" data-pl="${pl}">Watch</button></div>`).join('') : '<p class="muted">Free boosts for watching an ad show up here when there is one.</p>');
            }
            const st = STYLES.map((Y, i) => {
                const own = S.styles && S.styles[i], on = (S.style | 0) === i;
                const btn = on ? '<button class="btn g-grey o1" disabled>Using</button>' : own ? `<button class="btn g-sea o1" data-act="useStyle" data-kind="style" data-i="${i}">Use</button>` : `<button class="btn ${Y.gems ? 'g-gem' : 'g-sun'} o1" data-act="buyStyle" data-kind="style" data-i="${i}" ${canPay(Y.gems || Y.cost, !!Y.gems) ? '' : 'disabled'}>${price(Y.gems || Y.cost, !!Y.gems)}</button>`;
                return `<div class="row"><div class="pic">${svgI('leapS')}</div><div class="info"><div class="t">${esc(Y.name)}</div><div class="d">How you fly</div></div>${btn}</div>`;
            }).join('');
            const tr = TRAILS.map((Y, i) => {
                const own = i === 0 || (S.trails && S.trails[i]), on = (S.trail | 0) === i, hex = (n) => '#' + n.toString(16).padStart(6, '0');
                const btn = on ? '<button class="btn g-grey o1" disabled>Using</button>' : own ? `<button class="btn g-sea o1" data-act="useStyle" data-kind="trail" data-i="${i}">Use</button>` : `<button class="btn ${Y.gems ? 'g-gem' : 'g-sun'} o1" data-act="buyStyle" data-kind="trail" data-i="${i}" ${canPay(Y.gems || Y.cost, !!Y.gems) ? '' : 'disabled'}>${price(Y.gems || Y.cost, !!Y.gems)}</button>`;
                return `<div class="row"><div class="pic" style="background:linear-gradient(135deg, ${hex(Y.c1)}, ${hex(Y.c2)})">${svgI('trail')}</div><div class="info"><div class="t">${esc(Y.name)}</div><div class="d">${i ? 'Streams behind you as you fly' : 'Nothing behind you'}</div></div>${btn}</div>`;
            }).join('');
            return '<h3>Leap styles</h3>' + st + '<h3>Trails</h3>' + tr;
        },
        foot: (tab) => tab === 'gear' ? `<span class="muted">Lift: ${fmt(liftGain(S, boostsOn(), 0))} Power a lift · Jump Power ${fmt(S.power)} · A PERFECT leap now: ~${Math.round(CF.leapDist(S.power || 0, 1))} studs</span>` : `<span class="muted">${ic('shell')} ${fmt(S.shells)} · ${ic('gem')} ${fmt(S.gems)}</span>`,
    },
    // ----- rebirth -----
    rebirth: {
        title: () => 'REBIRTH',
        body() {
            const r = S.rebirths | 0, need = rebirthNeed(r), k = clamp((S.power || 0) / need, 0, 1);
            return `<div style="text-align:center"><div class="big">Rebirth ${r + 1}</div><p class="muted">Reach <b>${fmt(need)}</b> Jump Power to rebirth.</p><div class="bar" style="margin:0.4rem auto;max-width:26rem"><i style="width:${Math.round(k * 100)}%"></i></div><div class="muted">${fmt(S.power)} / ${fmt(need)}</div></div>`
                + `<div class="row" style="background:#eafbe4"><div class="pic">${svgI('up')}</div><div class="info"><div class="t">You get</div><div class="d">x${rebirthMult(r + 1)} Shells and Power for good (now x${rebirthMult(r)})${r < 3 ? ' · +1 pedestal at your hut' : ''} · ${rebirthGems(r)} Gems${GEAR.some((G) => G.reb === r + 1) ? ' · new gear: ' + GEAR.filter((G) => G.reb === r + 1).map((G) => G.name).join(', ') : ''}</div></div></div>`
                + `<div class="row"><div class="pic">${svgI('paw')}</div><div class="info"><div class="t">You keep</div><div class="d">Your critters, gear, upgrades, Gems, styles and Index</div></div></div>`
                + `<div class="row" style="background:#fff0ec"><div class="pic">${svgI('rebirth')}</div><div class="info"><div class="t">Starts again</div><div class="d">Your Jump Power and Shells</div></div></div>`;
        },
        foot: () => `<button class="btn g-leaf o" data-act="rebirth" style="height:3rem;padding:0 1.6rem;font-size:1.3rem;margin:0 auto" ${rebirthPct(S) >= 100 ? '' : 'disabled'}>REBIRTH</button>`,
    },
    // ----- quests -----
    quests: {
        title: () => 'QUESTS',
        body() {
            const q = QUESTS[S.qi | 0];
            const main = q ? `<h3>Your quest</h3><div class="row"><div class="pic">${svgI('scroll')}</div><div class="info"><div class="t">${esc(q.text)}</div><div class="bar" style="margin-top:0.3rem"><i style="width:${Math.round(clamp(questValue(S, q.kind) / q.n, 0, 1) * 100)}%"></i></div><div class="d">Reward: ${rewardText(q, S)}</div></div></div>` : '<p class="muted">Every quest done!</p>';
            const T = S.tasks || {}, list = T.day === dayKey(now()) ? T.list || [] : CF.tasksFor(dayKey(now())).map((id) => ({ id, n: 0 }));
            return main + `<h3>Daily quests <span class="muted">new ones in ${clock(dayLeft(now()))}</span></h3>` + list.map((t) => {
                const D = TASKS[t.id]; if (!D) return '';
                const done = (t.n | 0) >= D.n;
                return `<div class="row"><div class="pic">${svgI(D.icon === 'leap' ? 'leap' : D.icon === 'crate' ? 'crate' : D.icon === 'lift' ? 'up' : D.icon === 'chest' ? 'chest' : D.icon === 'wheel' ? 'wheel' : D.icon === 'ring' ? 'ring' : 'star')}</div><div class="info"><div class="t">${esc(D.text)}</div><div class="bar" style="margin-top:0.3rem"><i style="width:${Math.round(clamp((t.n | 0) / D.n, 0, 1) * 100)}%"></i></div><div class="d">${Math.min(t.n | 0, D.n)} / ${D.n} · ${D.gems} Gems + ${fmt(rewardShells(D.shells, S))} Shells</div></div>${t.claimed ? '<button class="btn g-grey o1" disabled>Done</button>' : `<button class="btn g-leaf o1" data-act="task" data-id="${t.id}" ${done ? '' : 'disabled'}>Claim</button>`}</div>`;
            }).join('');
        },
    },
    // ----- the daily reward -----
    daily: {
        title: () => 'DAILY REWARD',
        body() {
            const st = dailyStatus(S.daily, now());
            return `<p class="muted" style="text-align:center">Come back every day: the rewards grow for 7 days in a row!</p><div class="days">${DAILY.map((r, i) => `<div class="day${i < st.day ? ' done' : i === st.day && st.can ? ' now' : ''}"><span class="dn">Day ${i + 1}</span><span>${rewardText(r, S)}</span></div>`).join('')}</div>`;
        },
        foot: () => { const st = dailyStatus(S.daily, now()); return st.can ? '<button class="btn g-leaf o" data-act="daily" style="height:3rem;padding:0 1.6rem;font-size:1.2rem;margin:0 auto">CLAIM</button>' : `<span class="muted" style="margin:0 auto">Come back in ${clock(dayLeft(now()))}</span>`; },
    },
    // ----- playtime gifts -----
    gifts: {
        title: () => 'FREE GIFTS',
        body() {
            const m = playMins();
            return '<p class="muted">Gifts for playing this visit. They\'re free: just claim them!</p>' + GIFTS.map((g, i) => {
                const got = S.gifts && S.gifts[i], ready = m >= g.min;
                return `<div class="row"><div class="pic">${svgI('gift')}</div><div class="info"><div class="t">${rewardText(g.r, S)}</div><div class="d">${g.min} minutes</div></div>${got ? '<button class="btn g-grey o1" disabled>Claimed</button>' : ready ? `<button class="btn g-leaf o1" data-act="gift" data-i="${i}">Claim</button>` : `<button class="btn g-grey o1" disabled>${clock(g.min * 60 - m * 60)}</button>`}</div>`;
            }).join('');
        },
    },
    // ----- the wheel -----
    wheel: {
        title: () => 'LUCKY WHEEL',
        body() { return `<canvas id="wheelCv" width="520" height="520"></canvas><p class="muted" style="text-align:center">A free spin every ${CFG.spinMins} minutes (up to ${CFG.spinMax} waiting).</p>`; },
        foot() { const n = spinsNow(); return `<button class="btn g-sun o" data-act="spin" style="height:3rem;padding:0 1.6rem;font-size:1.3rem;margin:0 auto" ${n && !spinning ? '' : 'disabled'}>${n ? 'SPIN (' + n + ')' : 'Next spin ' + clock(Math.max(0, ((S.spinAt || 0) - now()) / 1000))}</button>`; },
        after() { drawWheel(wheelAngle); },
    },
    // ----- codes -----
    codes: {
        title: () => 'CODES',
        body() { return '<p class="muted">Got a code? Type it here.</p><div style="display:flex;gap:0.5rem"><input class="inp" id="codeIn" maxlength="24" placeholder="CODE" autocomplete="off"><button class="btn g-leaf o1" data-act="code" style="height:2.6rem;padding:0 1.1rem">Redeem</button></div>'; },
    },
    // ----- leaderboards -----
    boards: {
        title: () => 'LEADERBOARDS',
        body() {
            const b = boardsData || {}, list = (rows) => (rows && rows.length ? rows.map((r, i) => `<div class="row" style="margin-bottom:0.3rem;padding:0.35rem 0.7rem"><b style="width:2rem">${i + 1}.</b><div class="info"><div class="t" style="font-size:0.95rem">${esc(r.name)}</div></div><b>${esc(r.v)}</b></div>`).join('') : '<p class="muted">No scores yet.</p>');
            return '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:0.8rem"><div><h3>Longest Jump</h3>' + list(b.jump) + '</div><div><h3>Jump Power</h3>' + list(b.power) + '</div></div>';
        },
        foot: () => '<button class="btn g-berry o1" data-act="boxBoards" style="height:2.6rem;padding:0 1rem">All leaderboards</button><span class="muted">Longest Jump and Crates Opened reset every week.</span>',
    },
    // ----- settings -----
    settings: {
        title: () => 'SETTINGS',
        body() {
            const v = getVolumes(), A = actions.autos ? actions.autos() : {}, q = getQuality();
            const sw = (k, label) => `<button class="auto o1${A[k] ? ' on' : ''}" data-act="auto" data-k="${k}" style="margin:0.2rem"><i></i>${label}</button>`;
            return `<div class="setrow"><label>Sound</label><div class="seg"><button class="${soundOff() ? '' : 'on'}" data-act="sound">${soundOff() ? 'Off' : 'On'}</button><button class="${musicMuted() ? '' : 'on'}" data-act="music">Music ${musicMuted() ? 'Off' : 'On'}</button></div></div>`
                + `<div class="setrow"><label>Master volume</label><input type="range" min="0" max="100" value="${Math.round((v.master ?? 0.8) * 100)}" data-vol="master"></div>`
                + `<div class="setrow"><label>Music volume</label><input type="range" min="0" max="100" value="${Math.round((v.music ?? 0.8) * 100)}" data-vol="music"></div>`
                + `<div class="setrow"><label>Effects volume</label><input type="range" min="0" max="100" value="${Math.round((v.sfx ?? 0.8) * 100)}" data-vol="sfx"></div>`
                + `<div class="setrow"><label>Graphics</label><div class="seg">${['low', 'medium', 'high'].map((k) => `<button class="${q === k ? 'on' : ''}" data-act="quality" data-q="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div></div>`
                + `<div class="setrow"><label>Camera speed</label><input type="range" min="1" max="50" value="${Math.round((actions.camSens ? actions.camSens() : 1) * 10)}" data-cam="1"></div>`
                + `<div class="setrow"><label>Show FPS</label><div class="seg"><button class="${actions.showFps && actions.showFps() ? 'on' : ''}" data-act="fps">${actions.showFps && actions.showFps() ? 'On' : 'Off'}</button></div></div>`
                + `<h3>Helpers</h3><div>${sw('lift', 'Auto Lift')}${sw('leap', 'Auto Leap')}${sw('open', 'Auto Open')}${sw('place', 'Auto Place Best')}</div>`;
        },
    },
    // ----- stats -----
    stats: {
        title: () => 'YOUR STATS',
        body() {
            const rows = [['Longest leap', fmtComma(S.best) + ' studs'], ['Furthest zone', S.bestZone >= 0 ? ZONES[S.bestZone].name : '-'], ['Jump Power', fmt(S.power)], ['Top Jump Power', fmt(S.topPower)], ['Shells earned', fmt(S.totalShells)], ['Crates opened', fmtComma(S.crates)], ['Leaps', fmtComma(S.leaps)], ['PERFECT leaps', fmtComma(S.perfects)], ['Lifts', fmtComma(S.lifts)], ['Rebirths', String(S.rebirths | 0)], ['Critters found', indexCount(S.index) + ' / ' + CRITTERS.length], ['Legendary finds', String(S.legends | 0)], ['Playtime', clock(S.playtime || 0)]];
            return rows.map(([k, v]) => `<div class="row" style="margin-bottom:0.3rem;padding:0.4rem 0.8rem"><div class="info"><div class="t" style="font-size:0.95rem">${k}</div></div><b>${esc(v)}</b></div>`).join('');
        },
    },
};

// ----- the wheel's drawing and its spin -----
let wheelAngle = 0, spinning = false;
function drawWheel(a) {
    const cv = E('wheelCv'); if (!cv) return;
    const x = cv.getContext('2d'), W = cv.width, R = W / 2 - 14, tot = SPIN.reduce((s, p) => s + p.w, 0);
    x.clearRect(0, 0, W, W);
    x.save(); x.translate(W / 2, W / 2); x.rotate(a);
    let at = -Math.PI / 2;
    for (const p of SPIN) {
        const sw = p.w / tot * Math.PI * 2;
        x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R, at, at + sw); x.closePath();
        x.fillStyle = p.color; x.fill(); x.lineWidth = 5; x.strokeStyle = '#14233a'; x.stroke();
        x.save(); x.rotate(at + sw / 2); x.textAlign = 'right'; x.textBaseline = 'middle'; x.font = '700 28px Fredoka, sans-serif'; x.lineWidth = 6; x.strokeStyle = '#14233a'; x.strokeText(p.text, R - 18, 0); x.fillStyle = '#fff'; x.fillText(p.text, R - 18, 0); x.restore();
        at += sw;
    }
    x.restore();
    x.beginPath(); x.arc(W / 2, W / 2, 30, 0, Math.PI * 2); x.fillStyle = '#ffd23a'; x.fill(); x.lineWidth = 6; x.strokeStyle = '#14233a'; x.stroke();
    x.beginPath(); x.moveTo(W / 2 - 22, 6); x.lineTo(W / 2 + 22, 6); x.lineTo(W / 2, 52); x.closePath(); x.fillStyle = '#fff'; x.fill(); x.stroke();
}
export function onSpun(m) {
    // turn the wheel so prize i stops under the pointer (several turns, easing out), then say what it was
    const tot = SPIN.reduce((s, p) => s + p.w, 0);
    let a0 = 0; for (let j = 0; j < m.i; j++) a0 += SPIN[j].w / tot * Math.PI * 2;
    const mid = a0 + SPIN[m.i].w / tot * Math.PI; // the prize's middle, from the top, clockwise
    const end = Math.PI * 2 * 6 - mid, start = wheelAngle % (Math.PI * 2), t0 = performance.now(), dur = 3200;
    spinning = true;
    if (actions.spinWheel) actions.spinWheel();
    let lastTick = 0;
    const step = (n) => {
        const k = Math.min(1, (n - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        wheelAngle = start + (end - start) * e;
        if (panelKind === 'wheel') drawWheel(wheelAngle);
        const tk = Math.floor(wheelAngle / (Math.PI / 6));
        if (tk !== lastTick) { lastTick = tk; sfx('spin'); }
        if (k < 1) requestAnimationFrame(step);
        else { spinning = false; sfx('reward'); popup('wheel', SPIN[m.i].text.toUpperCase() + '!', rewardText(m.r || SPIN[m.i].r, S), '#1e8a3a'); if (panelKind === 'wheel') renderPanel(); }
    };
    requestAnimationFrame(step);
}

// ----- the menu (three bars) -----
const MORE = [['daily', 'Daily', 'calendar', 'g-coral'], ['quests', 'Quests', 'scroll', 'g-sun'], ['codes', 'Codes', 'ticket', 'g-berry'], ['boards', 'Boards', 'trophy', 'g-sun'], ['stats', 'Stats', 'chart', 'g-sea'], ['invite', 'Invite', 'invite', 'g-leaf'], ['settings', 'Settings', 'gear', 'g-grey'], ['sound', 'Sound', 'sound', 'g-sea']];
function moreSet(on) {
    E('moreMenu').hidden = !on; E('moreBack').hidden = !on;
    if (on) {
        const daily = dailyStatus(S.daily, now()).can;
        E('moreMenu').innerHTML = MORE.map(([k, name, icn, g]) => `<button class="btn ${g} o1" data-more="${k}">${svgI(icn)}${name}${k === 'daily' && daily ? '<span class="badge">!</span>' : ''}</button>`).join('');
        paintSvgs(E('moreMenu'));
    }
}

// ===================================================================================================================================
// what the buttons do
// ===================================================================================================================================
function confirmBox(title, text, yes, act) {
    const c = E('confirm');
    c.innerHTML = `<div class="panel"><div class="phead"><h2 class="o">${esc(title)}</h2></div><div class="pbody"><p style="font-weight:600">${esc(text)}</p></div><div class="pfoot"><button class="btn g-grey o1" data-cf="no" style="height:2.6rem;padding:0 1.1rem">Not now</button><button class="btn g-leaf o1" data-cf="yes" style="height:2.6rem;padding:0 1.3rem;margin-left:auto">${esc(yes)}</button></div></div>`;
    c.hidden = false;
    c.onclick = (e) => { const b = e.target.closest('[data-cf]'); if (!b && e.target !== c) return; c.hidden = true; if (b && b.dataset.cf === 'yes') act(); };
}
const ACTS = {
    close: () => closePanel(),
    pick: (d) => { sel = +d.id === sel ? null : +d.id; sfx('click'); renderPanel(true); },
    placeBest: () => { net.send('placeBest', {}); sfx('place'); },
    place: () => { const placed = S.placed || [], free = placed.findIndex((x) => x < 0); net.send('place', { id: sel, slot: free >= 0 ? free : worstSlot() }); sfx('place'); },
    unplace: () => { const s = (S.placed || []).indexOf(sel); if (s >= 0) net.send('unplace', { slot: s }); sfx('click'); },
    levelUp: () => { net.send('levelUp', { id: sel }); sfx('levelup'); },
    release: () => { const c = (S.critters || []).find((k) => k.id === sel), C = c && critterById[c.sp]; if (!c) return; const go = () => { net.send('release', { id: sel }); sel = null; sfx('release'); }; if (C.rar >= 3) confirmBox('Release ' + C.name + '?', 'It\'s ' + RARITIES[C.rar].name + '! It goes for ' + fmt(releaseValue(c.sp, c.lv)) + ' Shells.', 'Release', go); else go(); },
    buyGear: (d) => { net.send('buyGear', { i: +d.i }); sfx('buy'); },
    equipGear: (d) => { net.send('equipGear', { i: +d.i }); sfx('click'); },
    buyUp: (d) => { net.send('buyUp', { id: d.id }); sfx('buy'); },
    boost: (d) => { net.send('boost', { id: d.id }); sfx('buy'); },
    luckyCrate: () => { net.send('luckyCrate', {}); sfx('buy'); closePanel(); },
    ad: (d) => { closePanel(); if (actions.watchAd) actions.watchAd(d.pl); },
    buyStyle: (d) => { net.send('buyStyle', { kind: d.kind, id: +d.i }); sfx('buy'); },
    useStyle: (d) => { net.send('useStyle', { kind: d.kind, id: +d.i }); sfx('click'); },
    rebirth: () => confirmBox('Rebirth?', 'Your Jump Power and Shells start again. You keep your critters, gear and upgrades, and earn x' + rebirthMult((S.rebirths | 0) + 1) + ' Shells and Power for good.', 'REBIRTH', () => net.send('rebirth', {})),
    task: (d) => { net.send('task', { id: d.id }); sfx('reward'); },
    daily: () => { net.send('daily', {}); sfx('reward'); setTimeout(closePanel, 300); },
    gift: (d) => { net.send('gift', { i: +d.i }); sfx('reward'); },
    spin: () => { if (spinning) return; net.send('spin', {}); spinning = true; setTimeout(() => { if (spinning && !wheelBusy()) spinning = false; }, 4000); },
    code: () => { const v = (E('codeIn').value || '').trim().toUpperCase(); if (v) net.send('code', { code: v }); },
    boxBoards: () => { if (!(actions.openLeaderboard && actions.openLeaderboard('jump'))) toast('Boxity\'s leaderboards open when you play on Boxity', '#ffe9a8'); },
    sound: () => { toggleSound(); renderPanel(true); },
    music: () => { toggleMusic(); renderPanel(true); },
    quality: (d) => { setQuality(d.q); if (actions.onQuality) actions.onQuality(d.q); BX.saveSettings({ graphics_quality: d.q[0].toUpperCase() + d.q.slice(1) }); renderPanel(true); },
    fps: () => { if (actions.setShowFps) actions.setShowFps(!(actions.showFps && actions.showFps())); BX.saveSettings({ show_fps: String(actions.showFps && actions.showFps()) }); renderPanel(true); },
    auto: (d) => { if (actions.toggleAuto) actions.toggleAuto(d.k); renderPanel(true); },
};
const wheelBusy = () => false;
function worstSlot() {
    let w = 0, wv = Infinity;
    (S.placed || []).forEach((id, s) => { const c = (S.critters || []).find((k) => k.id === id); const v = c ? critterInc(c.sp, c.lv) : -1; if (v < wv) { wv = v; w = s; } });
    return w;
}

export function installUi() {
    iconUrls = { shell: iconUrl('shell', 96), gem: iconUrl('gem', 96), power: iconUrl('power', 96) };
    const root = document.documentElement.style;
    root.setProperty('--ic-shell', 'url(' + iconUrls.shell + ')'); root.setProperty('--ic-gem', 'url(' + iconUrls.gem + ')'); root.setProperty('--ic-power', 'url(' + iconUrls.power + ')');
    paintSvgs(document);
    const tap = (id, fn) => { const el = E(id); if (!el) return; if (actions.tapOn) actions.tapOn(el, fn); else el.addEventListener('click', fn); };
    // (main.js fills actions.tapOn before this runs: it's imported first)
    tap('bSettings', () => openPanel('settings'));
    tap('bMore', () => { moreSet(E('moreMenu').hidden); sfx('click'); });
    E('moreBack').addEventListener('pointerdown', () => moreSet(false));
    E('moreMenu').addEventListener('click', (e) => {
        const b = e.target.closest('[data-more]'); if (!b) return;
        const k = b.dataset.more;
        moreSet(false);
        if (k === 'invite') { if (actions.invite) actions.invite(); return; }
        if (k === 'sound') { const on = toggleSound(); toast(on ? 'Sound on' : 'Sound off', '#ffe9a8'); return; }
        openPanel(k);
    });
    tap('tCritters', () => openPanel('critters'));
    tap('tIndex', () => openPanel('index', String(Math.max(0, S.bestZone | 0))));
    tap('tShop', () => (isTouch && offered ? buyOffer() : openPanel('shop', 'gear')));
    tap('tRebirth', () => openPanel('rebirth'));
    tap('tGifts', () => openPanel('gifts'));
    tap('tWheel', () => openPanel('wheel'));
    tap('questBox', () => openPanel('quests'));
    tap('shellBox', () => openPanel('shop', 'ups'));
    tap('gemBox', () => openPanel('shop', 'boosts'));
    tap('powBox', () => openPanel('shop', 'gear'));
    tap('chestRow', () => { if (actions.warp) actions.warp('hut'); });
    for (const k of ['s', 'p', 'l']) tap('bx' + k.toUpperCase(), () => openPanel('shop', 'boosts'));
    tap('bxAd', () => { if (actions.watchAd) actions.watchAd('x2-luck'); });
    tap('tvHut', () => actions.warp && actions.warp('hut'));
    tap('tvLeap', () => actions.warp && actions.warp('strip'));
    tap('tvShops', () => actions.warp && actions.warp('shops'));
    tap('auLift', () => actions.toggleAuto && actions.toggleAuto('lift'));
    tap('auLeap', () => actions.toggleAuto && actions.toggleAuto('leap'));
    tap('auOpen', () => actions.toggleAuto && actions.toggleAuto('open'));
    tap('rvAuto', () => { if (actions.toggleAuto) actions.toggleAuto('open'); const A = actions.autos ? actions.autos() : {}; setText('rvAutoTxt', 'Auto: ' + (A.open ? 'On' : 'Off')); });
    tap('rvGo', () => actions.mainTap && actions.mainTap());
    tap('upBtn', buyOffer);
    tap('reachBox', () => actions.warp && actions.warp('strip'));
    tap('meterOff', () => actions.stepOff && actions.stepOff());
    const modal = E('modal');
    modal.addEventListener('click', (e) => {
        if (e.target === modal) { closePanel(); return; }
        const t = e.target.closest('[data-tab]');
        if (t) { panelTab = t.dataset.tab; sel = null; sfx('click'); renderPanel(); return; }
        const b = e.target.closest('[data-act]');
        if (b && !b.disabled && ACTS[b.dataset.act]) ACTS[b.dataset.act](b.dataset);
    });
    modal.addEventListener('input', (e) => {
        const el = e.target;
        if (el.dataset.vol) { setVolume(el.dataset.vol, +el.value / 100); if (el.dataset.vol !== 'sfx') BX.saveSettings({ [el.dataset.vol === 'master' ? 'master_volume' : 'music_volume']: Math.round(+el.value) }); }
        if (el.dataset.cam && actions.setCamSens) { actions.setCamSens(+el.value / 10); BX.saveSettings({ camera_sensitivity: +el.value / 10 }); }
    });
    modal.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'codeIn') ACTS.code(); });
    actions.toggleSound = () => { const on = toggleSound(); toast(on ? 'Sound on' : 'Sound off', '#ffe9a8'); };
}
// every panel drawn once behind the loading screen (their fonts, their shapes): the first open in play doesn't stutter
export function warmPanels(lite) {
    const keep = E('modal').hidden;
    const kinds = lite ? ['critters', 'shop', 'index'] : Object.keys(PANELS);
    const saved = panelKind;
    let html = '';
    for (const k of kinds) { panelKind = k; const P = PANELS[k]; panelTab = P.tabs ? P.tabs[0][0] : ''; try { html += `<div class="panel"><div class="pbody">${P.body(panelTab)}</div></div>`; } catch (e) { /* drawn in play */ } }
    panelKind = saved;
    const m = E('modal');
    m.innerHTML = html; m.hidden = false; m.classList.add('warmui');
    paintSvgs(m);
    return () => { m.classList.remove('warmui'); m.innerHTML = ''; m.hidden = keep; };
}
void isTouch;
