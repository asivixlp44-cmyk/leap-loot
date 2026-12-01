// Bloxity character system: the standard player.glb body with the player's
// equipped cosmetics and proportions, animated for running/jumping and emotes.
// Patterns follow the reference test game (bloxity.io/test-game.html) and the SDK docs.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T, V3, selfLit } from './engine.js';
import { AvatarMotion } from './animator.js';
import { Kit, glowVCMaterial } from './geo.js';
import { CU } from './clock.js';
import * as BX from './bloxity.js';

const env = BX.env;
// (this game has no shoes of its own: a Bloxity shoe item, if worn, is drawn from its slot)
const SHOES = [];

// (from the environment Boxity tells the page: prod, stage or local)
const cdn = () => env().staticUrl + '/avatars';
const apiBase = () => env().apiUrl;
const TARGET_HEIGHT = 5.4; // studs, same as the blocky rig

const PART_MESH_NAMES = {
    head: 'default_head', arm_L: 'default_arm_L', arm_R: 'default_arm_R',
    leg_L: 'default_leg_L', leg_R: 'default_leg_R', torso: 'default_torso',
};
const PART_INFO = {
    head: { dir: 'head', suffix: '', key: 'headId' },
    arm_L: { dir: 'arms', suffix: '_L', key: 'armLId' },
    arm_R: { dir: 'arms', suffix: '_R', key: 'armRId' },
    leg_L: { dir: 'legs', suffix: '_L', key: 'legLId' },
    leg_R: { dir: 'legs', suffix: '_R', key: 'legRId' },
    torso: { dir: 'torso', suffix: '', key: 'torsoId' },
};
// The bone-attached slots besides the hat and the back, when the SDK can't say (it normally does: avatar.getAccessorySlots(), so a slot
// Boxity adds later shows up without a change here)
const FALLBACK_SLOTS = [
    { type: 'hair', field: 'hairId', bone: 'Neck1', origin: [0, 5.6, 0], inheritScale: true, dir: 'hats' },
    { type: 'mask', field: 'maskId', bone: 'Neck1', origin: [0, 5.6, 0], inheritScale: true, dir: 'hats' },
    { type: 'neck', field: 'neckId', bone: 'Spine2', origin: [0, 4.8, 0], inheritScale: true, dir: 'neck' },
    { type: 'chest', field: 'chestId', bone: 'Spine2', origin: [0, 3.6, 0], inheritScale: true, dir: 'chest' },
    { type: 'waist', field: 'waistId', bone: 'Spine1', origin: [0, 2.4, 0], inheritScale: true, dir: 'waist' },
    { type: 'hand', field: 'handId', bone: 'ArmL2_leaf', mirrorBone: 'ArmR2_leaf', origin: [0, 0, 0], inheritScale: false, dir: 'hand' },
    { type: 'shoes', field: 'shoesId', bone: 'LegL2_leaf', mirrorBone: 'LegR2_leaf', origin: [0, 0, 0], inheritScale: false, dir: 'shoes' },
];
const slotList = () => BX.accessorySlots() || FALLBACK_SLOTS;
const TORSO_BONES = new Set(['Spine1', 'Spine2']);
const AVATAR_KEYS = ['hatId', 'backId', 'skinId', 'headId', 'armLId', 'armRId', 'legLId', 'legRId', 'torsoId',
    'hairId', 'maskId', 'neckId', 'chestId', 'waistId', 'handId', 'shoesId', 'faceId', 'pantsId', 'shirtId', 'characterId'];

export const isEquipped = (id) => id !== undefined && id !== null && id !== '' && id !== '-1' && id !== 'undefined';

// Compact avatar description to sync to other players (only real ids)
export function packAvatar(av) {
    if (!av) return '';
    const e = {};
    for (const k of AVATAR_KEYS) if (isEquipped(av[k])) e[k] = String(av[k]).slice(0, 40);
    const p = {};
    const src = av.proportions || {};
    for (const k of ['height', 'shoulderWidth', 'armLength', 'legOffsetX', 'torsoScaleX', 'neckHeight', 'headScale']) {
        if (typeof src[k] === 'number' && Number.isFinite(src[k]) && src[k] !== 1) p[k] = Math.round(src[k] * 100) / 100;
    }
    return JSON.stringify({ e, p });
}
export function unpackAvatar(s) {
    // (what someone else sent: kept to sensible shapes, no giants)
    try {
        const o = JSON.parse(s), p = {};
        for (const [k, v] of Object.entries(o.p || {})) if (typeof v === 'number' && Number.isFinite(v)) p[k] = Math.min(1.6, Math.max(0.5, v));
        return { ...(o.e || {}), proportions: p };
    } catch (e) { return null; }
}
// Skin with face/shirt/pants drawn on (API route works for any player)
export function skinUrlFor(eq) {
    const extra = (isEquipped(eq.pantsId) ? `_pn${eq.pantsId}` : '') + (isEquipped(eq.shirtId) ? `_sh${eq.shirtId}` : '') + (isEquipped(eq.faceId) ? `_fc${eq.faceId}` : '');
    const skin = isEquipped(eq.skinId) ? eq.skinId : '0';
    return extra ? `${apiBase()}/v1/avatar/skin-texture/s${skin}${extra}.png` : `${cdn()}/skins/${skin}.png`;
}

// ----- shared asset caches -----
let basePromise = null;
export function loadBase() {
    if (!basePromise) basePromise = new Promise((res, rej) => new GLTFLoader().load(`${cdn()}/player.glb`, res, undefined, rej));
    return basePromise;
}
const texCache = new Map();
function pixelTexture(url, flipY) {
    const key = url + (flipY === false ? '|nf' : '');
    if (!texCache.has(key)) {
        texCache.set(key, new Promise((res) => new T.TextureLoader().load(url, (t) => {
            if (flipY === false) t.flipY = false;
            t.magFilter = T.NearestFilter; t.minFilter = T.NearestFilter; t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true;
            res(t);
        }, undefined, () => res(null))));
    }
    return texCache.get(key);
}
const objCache = new Map();
// an item from its CDN urls (what avatar.getAccessoryUrls gives)
function loadObjUrls(urls) {
    const key = urls.mesh;
    if (!objCache.has(key)) objCache.set(key, Promise.all([new Promise((res) => new OBJLoader().load(urls.mesh, res, undefined, () => res(null))), pixelTexture(urls.texture)]));
    return objCache.get(key).then(([obj, tex]) => {
        if (!obj) return null;
        const o = obj.clone(true);
        o.traverse((c) => { if (c.isMesh) { c.material = selfLit(new T.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.5, side: T.DoubleSide, forceSinglePass: true })); c.castShadow = true; } });
        return o;
    });
}
const partCache = new Map();
function loadPart(info, id) {
    const key = info.dir + '/' + id + info.suffix;
    if (!partCache.has(key)) {
        partCache.set(key, new Promise((res) => new GLTFLoader().load(`${cdn()}/parts/${info.dir}/${id}${info.suffix}.glb`, res, undefined, () => res(null))));
    }
    return partCache.get(key);
}

// A rigid part's geometry with every vertex bound to the bone the original part mostly follows
export function rigidToSkinned(geo, orig) {
    const g = geo.clone(), si = orig && orig.getAttribute('skinIndex'), sw = orig && orig.getAttribute('skinWeight');
    const weight = new Map();
    if (si && sw) for (let i = 0; i < si.count; i++) weight.set(si.getX(i), (weight.get(si.getX(i)) || 0) + sw.getX(i));
    let bone = 0, best = -1;
    for (const [b, w] of weight) if (w > best) { best = w; bone = b; }
    const n = g.attributes.position.count, idx = new Uint16Array(n * 4), w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { idx[i * 4] = bone; w[i * 4] = 1; }
    g.setAttribute('skinIndex', new T.Uint16BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new T.Float32BufferAttribute(w, 4));
    return g;
}

// A body part's geometry with only what it draws with, in fixed array types: parts from different
// files store joints and weights differently, and merging them needs them all alike
const GET = ['getX', 'getY', 'getZ', 'getW'];
function bodyPartGeo(g) {
    const n = g.attributes.position.count, out = new T.BufferGeometry();
    const put = (name, size, Arr, src, fill) => {
        const a = new Arr(n * size);
        if (src) for (let k = 0; k < size; k++) { const get = src[GET[k]].bind(src); for (let i = 0; i < n; i++) a[i * size + k] = get(i); }
        else for (let i = 0; i < n; i++) a.set(fill, i * size);
        out.setAttribute(name, new T.BufferAttribute(a, size));
    };
    if (!g.attributes.normal) { g = g.clone(); g.computeVertexNormals(); }
    put('position', 3, Float32Array, g.attributes.position);
    put('normal', 3, Float32Array, g.attributes.normal);
    put('uv', 2, Float32Array, g.attributes.uv, [0, 0]);
    put('skinIndex', 4, Uint16Array, g.attributes.skinIndex, [0, 0, 0, 0]);
    put('skinWeight', 4, Float32Array, g.attributes.skinWeight, [1, 0, 0, 0]);
    const idx = new Uint32Array(g.index ? g.index.count : n);
    for (let i = 0; i < idx.length; i++) idx[i] = g.index ? g.index.getX(i) : i;
    out.setIndex(new T.BufferAttribute(idx, 1));
    return out;
}

// Emote clip sampling (degrees, deltas over bind pose, smoothstep between keys)
function sampleTrack(keys, t) {
    if (!keys || !keys.length) return null;
    if (t <= keys[0][0]) return keys[0].slice(1);
    const last = keys[keys.length - 1];
    if (t >= last[0]) return last.slice(1);
    for (let i = 0; i < keys.length - 1; i++) {
        const a = keys[i], b = keys[i + 1];
        if (t >= a[0] && t <= b[0]) {
            let s = (t - a[0]) / (b[0] - a[0] || 1);
            s = s * s * (3 - 2 * s);
            return [1, 2, 3].map((j) => a[j] + (b[j] - a[j]) * s);
        }
    }
    return null;
}

const DEG = Math.PI / 180;
const tq = new T.Quaternion(), te = new T.Euler(), tm = new T.Matrix4(), tm2 = new T.Matrix4(), tp = new V3(), tqq = new T.Quaternion(), ts = new V3();
const ONE = new V3(1, 1, 1);

export const avatarStats = { created: 0, equips: 0, props: 0 };

export class BloxAvatar {
    // o: { character (a player's own uploaded character: its rig; then gltf is its GLB), base (player.glb, for a character's scale and
    // the accessories' rest placement) }
    constructor(gltf, o) {
        o = o || {};
        avatarStats.created++;
        this.root = new T.Group();
        const model = cloneSkinned(gltf.scene);
        this.model = model;
        this.character = o.character || null;
        this.partMeshes = {}; this.origGeos = {}; this.bones = {}; this.bind = {}; this.restInv = {};
        this.props = {}; this.eq = {}; this.items = {}; this.pairs = []; this.patched = new WeakSet();
        this.phase = 0; this.emote = null; this.emoteW = 0; this.disposed = false; this.kit = null; this.kitKey = ''; this.widenK = 1;
        let skeleton = null;
        model.traverse((c) => {
            if (c.isSkinnedMesh) {
                if (!skeleton) skeleton = c.skeleton;
                c.material = selfLit(new T.MeshLambertMaterial({ color: 0xffffff }));
                c.castShadow = true;
                c.frustumCulled = false;
                if (!this.character) for (const [slot, name] of Object.entries(PART_MESH_NAMES)) {
                    if (c.name.toLowerCase() === name.toLowerCase()) { this.partMeshes[slot] = c; this.origGeos[slot] = c.geometry; }
                }
            }
        });
        this.skeleton = skeleton;
        // Rest transforms in model space, captured before any pose/proportions/scale
        model.updateMatrixWorld(true);
        if (skeleton) {
            for (const bone of skeleton.bones) {
                const p = new V3(), q = new T.Quaternion(), s = new V3();
                bone.matrix.decompose(p, q, s);
                bone.position.copy(p); bone.quaternion.copy(q); bone.scale.copy(s);
                bone.matrixAutoUpdate = true;
                this.bones[bone.name] = bone;
                this.bind[bone.name] = { op: p, oq: q, os: s };
                this.restInv[bone.name] = bone.matrixWorld.clone().invert();
            }
            this.neckOffsetBindY = 0;
            skeleton.bones.forEach((b, i) => { if (b.name === 'Neck_Offset') this.neckOffsetBindY = skeleton.boneInverses[i].clone().invert().elements[13]; });
            this.patchSkeleton(model);
            // the top games' run / jump / land animation, bound in the rest pose
            this.motion = new AvatarMotion(this.bones, model, TARGET_HEIGHT);
            this.spec = {};
        }
        // Normalise to the game's character height, feet on y = 0. Measuring a skinned model walks every vertex through its bones (over a
        // second on a slow PC), and every avatar is the same base model, so it is measured once and remembered. A custom character uses
        // player.glb's scale (both are 6.4-unit rigs, feet at y 0).
        const sizer = this.character && o.base ? o.base : gltf;
        if (!sizer.userData.restBox) sizer.userData.restBox = new T.Box3().setFromObject(sizer.scene);
        const box = sizer.userData.restBox;
        const h = box.getSize(new V3()).y || 1;
        this.baseScale = TARGET_HEIGHT / h;
        this.footOffset = -box.min.y * this.baseScale;
        this.restSole = box.min.y;
        model.scale.setScalar(this.baseScale);
        model.position.y = this.footOffset;
        this.root.add(model);
        if (this.character) {
            // its own texture, nothing else: no skin, no face / shirt / pants, no body parts, no proportions
            this.baseRest = restOf(o.base);
            this.skinReady = pixelTexture(this.character.textureUrl, false).then((tex) => {
                if (!tex || this.disposed) return;
                this.model.traverse((c) => { if (c.isSkinnedMesh && !c.userData.platformOutfit) { c.material.map = tex; c.material.needsUpdate = true; } });
            }).catch(() => {});
        } else this.buildBody();
    }

    // The six body parts drawn as one skinned mesh: one draw call, one shadow draw and one skeleton
    // update per player instead of six each (busy servers draw dozens of players). Rebuilt when a
    // part changes; a part that can't be merged leaves the parts drawn on their own as before.
    buildBody() {
        const parts = Object.values(this.partMeshes).filter(Boolean);
        if (!parts.length || !this.skeleton || this.disposed || this.kit) return;
        let g = null;
        try { g = mergeGeometries(parts.map((p) => bodyPartGeo(p.geometry)), false); } catch (e) { g = null; }
        if (!g) { for (const p of parts) p.visible = true; if (this.body) this.body.visible = false; return; }
        const first = parts[0];
        if (!this.body) {
            this.body = new T.SkinnedMesh(g, first.material);
            this.body.name = 'blox_body';
            this.body.castShadow = true;
            first.parent.add(this.body);
            this.body.bind(first.skeleton, first.bindMatrix);
        } else {
            this.body.geometry.dispose();
            this.body.geometry = g;
        }
        // a fixed sphere round the whole body in any pose (arms up included), so players off screen
        // or outside the shadow's reach are skipped and nothing re-measures the posed mesh
        g.computeBoundingBox();
        const bb = g.boundingBox, c = bb.getCenter(new V3()), r = bb.getSize(new V3()).length() * 0.75;
        this.body.boundingSphere = new T.Sphere(c, r);
        this.body.boundingBox = bb.clone().expandByScalar(r * 0.35);
        this.body.visible = true;
        for (const p of parts) p.visible = false;
    }

    // Shoulder width / torso width / leg spacing move vertices through the bone matrices (every skeleton on the rig, the character kit's
    // outfit included, each patched once)
    patchSkeleton(model) {
        const self = this;
        model.traverse((c) => {
            if (!c.isSkinnedMesh || this.patched.has(c.skeleton)) return;
            this.patched.add(c.skeleton);
            const skel = c.skeleton;
            const orig = skel.update.bind(skel);
            const bindPos = new Map();
            for (let i = 0; i < skel.bones.length; i++) bindPos.set(skel.bones[i].name, new V3().setFromMatrixPosition(skel.boneInverses[i].clone().invert()));
            const spine1X = bindPos.get('Spine1') ? bindPos.get('Spine1').x : 0;
            const above = new Set(['Spine2', 'ArmL_Offset', 'ArmL1', 'ArmL2', 'ArmR_Offset', 'ArmR1', 'ArmR2', 'Neck_Offset', 'Neck1']);
            skel.update = function () {
                orig();
                const p = self.props;
                const sw = p.shoulderWidth ?? 1, lox = p.legOffsetX ?? 1, tsx = p.torsoScaleX ?? 1;
                if (sw === 1 && lox === 1 && tsx === 1) return;
                const bm = this.boneMatrices;
                for (let i = 0; i < this.bones.length; i++) {
                    const name = this.bones[i].name, off = i * 16;
                    if ((name === 'Spine1' || name === 'Spine2') && tsx !== 1) { bm[off] *= tsx; bm[off + 1] *= tsx; bm[off + 2] *= tsx; bm[off + 3] *= tsx; }
                    if (above.has(name) && tsx !== 1) { const bp = bindPos.get(name); if (bp) bm[off + 12] += (bp.x - spine1X) * (tsx - 1) * 0.8; }
                    if (sw !== 1 && name.startsWith('Arm')) { const r = bindPos.get(name.startsWith('ArmL') ? 'ArmL_Offset' : 'ArmR_Offset'); if (r) bm[off + 12] += r.x * (sw - 1) * 0.8; }
                    if (lox !== 1 && name.startsWith('Leg')) { const r = bindPos.get(name.startsWith('LegL') ? 'LegL_Offset' : 'LegR_Offset'); if (r) bm[off + 12] += r.x * (lox - 1) * 0.8; }
                }
            };
        });
    }

    setProportions(p) { avatarStats.props++; this.props = this.character ? {} : { ...(p || {}) }; }

    // The platform character kit: when Boxity can dress this look, it draws the whole of it (the body shape and every item type,
    // including ones added later) on this rig, and the game stops drawing its own parts, skin and accessories. Proportions stay the
    // game's (applied here every frame).
    async tryKit(eq) {
        if (this.character || this.kit || this.disposed) return false;
        const key = BX.outfitKeyFor({ ...(eq || {}), proportions: this.props });
        if (!BX.canDress(key)) return false;
        const h = await BX.dress({ THREE: T, GLTFLoader, root: this.model, outfitKey: key, proportions: 'game' });
        if (!h) return false;
        if (this.disposed || this.kit) { h.dispose(); return false; }
        this.kit = h; this.kitKey = key;
        this.clearItems();
        this.patchSkeleton(this.model);
        return true;
    }
    dropKit() {
        if (!this.kit) return;
        try { this.kit.dispose(); } catch (e) { /* gone */ }
        this.kit = null; this.kitKey = '';
    }
    clearItems() {
        for (const k in this.items) for (const o of this.items[k] || []) o.parent && o.parent.remove(o);
        this.items = {};
        for (const p of this.pairs) p.obj.parent && p.obj.parent.remove(p.obj);
        this.pairs = [];
    }

    // Apply equipped cosmetics; only slots that changed are reloaded
    setEquipped(eq, skinUrl) {
        avatarStats.equips++;
        eq = eq || {};
        let prev = this.eq;
        this.eq = { ...eq };
        if (this.kit) {
            const key = BX.outfitKeyFor({ ...eq, proportions: this.props });
            if (key === this.kitKey) return;
            if (BX.canDress(key)) {
                this.kitKey = key;
                this.kit.update(key).then((ok) => { if (!ok && this.kit && !this.disposed) { this.dropKit(); this.setEquippedManual(this.eq, {}, skinUrl); } }).catch(() => {});
                return;
            }
            this.dropKit();
            prev = {};
        }
        this.setEquippedManual(eq, prev, skinUrl);
    }
    setEquippedManual(eq, prev, skinUrl) {
        if (!this.character) {
            const url = skinUrl || BX.skinUrlFor(eq) || skinUrlFor(eq);
            if (url !== this.skinUrl) {
                this.skinUrl = url;
                this.skinReady = pixelTexture(url, false).then((tex) => {
                    if (!tex || this.disposed || this.skinUrl !== url) return;
                    this.model.traverse((c) => { if (c.isSkinnedMesh && !c.userData.platformOutfit) { c.material.map = tex; c.material.needsUpdate = true; } });
                }).catch(() => {});
            }
            for (const [slot, info] of Object.entries(PART_INFO)) if (eq[info.key] !== prev[info.key]) this.swapPart(slot, eq[info.key]);
        }
        if (eq.hatId !== prev.hatId) this.attachItem('hatId', { bone: 'Neck1', origin: [0, 5.6, 0], inheritScale: true, dir: 'hats', hat: true }, eq.hatId);
        if (eq.backId !== prev.backId) this.attachItem('backId', { bone: 'Spine2', origin: [0, 4.2, 0], inheritScale: true, dir: 'back', back: true }, eq.backId);
        for (const slot of slotList()) if (eq[slot.field] !== prev[slot.field]) this.attachItem(slot.field, slot, eq[slot.field]);
    }

    swapPart(slot, id) {
        const target = this.partMeshes[slot];
        if (!target) return;
        // a skinned mesh caches its bounds from the geometry it had: recompute them for the new one
        const use = (geo) => { target.geometry = geo; target.boundingSphere = null; target.boundingBox = null; this.buildBody(); };
        if (!isEquipped(id)) { use(this.origGeos[slot]); return; }
        loadPart(PART_INFO[slot], id).then((gltf) => {
            if (!gltf || this.disposed || this.eq[PART_INFO[slot].key] !== id || this.kit) return;
            let sm = null, rm = null;
            gltf.scene.traverse((c) => { if (c.isSkinnedMesh && !sm) sm = c; else if (c.isMesh && !rm) rm = c; });
            // a part made as a plain mesh gets skinned to the bone its slot follows (a skinned mesh
            // without skin data breaks the renderer's bounds and sorting: the game would freeze)
            if (!sm) { if (rm) use(rigidToSkinned(rm.geometry, this.origGeos[slot])); return; }
            if (!sm.geometry.getAttribute('skinIndex') || !sm.geometry.getAttribute('skinWeight')) { use(rigidToSkinned(sm.geometry, this.origGeos[slot])); return; }
            const geo = sm.geometry.clone();
            if (this.skeleton && sm.skeleton) {
                const nameMap = new Map();
                this.skeleton.bones.forEach((b, i) => nameMap.set(b.name, i));
                const idx = new Map();
                sm.skeleton.bones.forEach((b, i) => { const ci = nameMap.get(b.name); if (ci !== undefined) idx.set(i, ci); });
                const si = geo.getAttribute('skinIndex');
                if (si) { for (let i = 0; i < si.array.length; i++) { const m = idx.get(si.array[i]); if (m !== undefined) si.array[i] = m; } si.needsUpdate = true; }
            }
            use(geo);
        });
    }

    // Where an item sits, relative to its bone. The regular avatar: restInverse(bone) x translate(origin) (a mirrored copy: x scale(-1, 1,
    // 1) first; a torso item widened with the torso). A custom character: the platform's fitted matrix for head and torso items
    // (characterAccessoryMatrix x the item's placement in player.glb), else its anchor scale x player.glb's rest placement.
    localFor(boneName, slot, mirrored) {
        const origin = slot.origin || [0, 0, 0], tr = new T.Matrix4().makeTranslation(origin[0], origin[1], origin[2]);
        if (this.character) {
            if (boneName === 'Neck1' || TORSO_BONES.has(boneName)) {
                const M = BX.characterAccessoryMatrix(this.character, boneName);
                if (M && M.length === 16) return new T.Matrix4().fromArray(M).multiply(tr);
            }
            const a = this.character.rig && this.character.rig.anchors && this.character.rig.anchors[boneName];
            const sc = Array.isArray(a) ? new T.Matrix4().makeScale(a[0] || 1, a[1] || 1, a[2] || 1) : new T.Matrix4().makeScale(+a || 1, +a || 1, +a || 1);
            const m = sc.multiply((this.baseRest && this.baseRest[boneName]) ? this.baseRest[boneName].clone() : new T.Matrix4());
            if (mirrored) m.multiply(new T.Matrix4().makeScale(-1, 1, 1));
            return m.multiply(tr);
        }
        if (slot.hat) return new T.Matrix4().makeTranslation(0, 0.8, 0);
        if (slot.back) return new T.Matrix4();
        const m = (this.restInv[boneName] || new T.Matrix4()).clone();
        const widen = TORSO_BONES.has(boneName) ? this.widenK : 1;
        if (mirrored || widen !== 1) m.multiply(new T.Matrix4().makeScale(mirrored ? -widen : widen, 1, 1));
        return m.multiply(tr);
    }
    // An item in a slot: under its bone (and a mirrored copy under mirrorBone), or following the bone's position and rotation only
    // (inheritScale false: hands, shoes)
    attachItem(field, slot, id) {
        for (const o of this.items[field] || []) o.parent && o.parent.remove(o);
        this.items[field] = null;
        this.pairs = this.pairs.filter((p) => { if (p.key === field) { p.obj.parent && p.obj.parent.remove(p.obj); return false; } return true; });
        if (!isEquipped(id) || this.kit) return;
        const urls = BX.accessoryUrls(field, id) || { mesh: `${cdn()}/items/${slot.dir}/${id}.obj`, texture: `${cdn()}/textures/${slot.dir}/${id}.png` };
        loadObjUrls(urls).then((o) => {
            if (!o || this.disposed || this.eq[field] !== id || this.kit) return;
            const sides = [[slot.bone, false]];
            if (slot.mirrorBone) sides.push([slot.mirrorBone, true]);
            const list = [];
            sides.forEach(([boneName, mirrored], i) => {
                const bone = this.bones[boneName];
                if (!bone) return;
                const obj = i ? o.clone(true) : o;
                obj.matrixAutoUpdate = false;
                const local = this.localFor(boneName, slot, mirrored);
                if (slot.inheritScale !== false) {
                    obj.matrix.copy(local);
                    obj.userData.slot = { boneName, slot, mirrored };
                    bone.add(obj);
                    list.push(obj);
                } else {
                    obj.visible = !this.far;
                    this.model.add(obj);
                    this.pairs.push({ key: field, obj, bone, local, side: mirrored ? -1 : 1, type: slot.type });
                }
            });
            this.items[field] = list;
            if (this.far) for (const x of list) x.visible = false;
        });
    }

    playEmote(clip) { this.emote = clip ? { clip, t: 0 } : null; }

    // Per-frame pose: bind pose + proportions, then the run / jump animation (animator.js), this
    // game's own poses (climbing, swinging, sliding...) faded in over it, or an emote
    update(dt, st) {
        if (!this.skeleton) return;
        const p = this.props;
        const h = p.height ?? 1, al = p.armLength ?? 1, hs = p.headScale ?? 1, nh = p.neckHeight ?? 1, hw = 1;
        this.model.scale.set(this.baseScale, this.baseScale * h, this.baseScale);
        // (a crouch with straight legs swung forward lifts the feet: the body comes down by as much, so they stay on the springboard)
        const crouch = st.pose === 'charge' ? 2.3 * (1 - Math.cos(0.46 + (st.pump || 0) * 0.2)) : 0;
        this.model.position.y = (this.footOffset - crouch) * h;
        if (st.moving && !st.air) this.emote = null; // moving cancels an emote
        const special = !!(st.pose || st.ride), carry = !!st.carry && !special, hold = carry || !!((st.hold || st.slap) && st.pose !== 'climb');
        const breathe = Math.sin((st.t || 0) * 1.8) * 0.015;
        if (this.emote) { this.emote.t += dt; this.emoteW = Math.min(1, this.emoteW + dt / 0.1); }
        else this.emoteW = Math.max(0, this.emoteW - dt / 0.1);
        const clip = this.emote && this.emote.clip;
        const ct = clip ? (clip.loop ? this.emote.t % (clip.len || 1) : Math.min(this.emote.t, clip.len || 0)) : 0;
        if (clip && !clip.loop && this.emote.t > (clip.len || 0) + 0.2) this.emote = null;
        for (const name in this.bind) {
            const bone = this.bones[name], d = this.bind[name];
            bone.position.copy(d.op); bone.quaternion.copy(d.oq); bone.scale.copy(d.os);
            if (name.startsWith('Arm')) bone.scale.y = d.os.y * al;
            if (name === 'Neck_Offset') bone.position.y += (h - hs) * d.op.y + this.neckOffsetBindY * (nh - 1) * 0.8;
            if (name === 'Neck1') bone.scale.set(d.os.x * hs / hw, d.os.y * (hs / h), d.os.z * hs / hw);
            if (name === 'Spine2') { bone.scale.x = d.os.x * (1 + breathe); bone.position.y = d.op.y + breathe * 0.5; }
            let rx = 0, rz = 0;
            const ps = Math.sin((st.t || 0) * 14);
            if (st.pose === 'down') {
                // knocked flat (chars.js lays the body down on its back): arms and legs sprawled, a little struggling twitch
                const tt = st.t || 0, tw = Math.sin(tt * 11) * 0.12 + Math.sin(tt * 6.3) * 0.08, tw2 = Math.sin(tt * 9.2 + 1.3) * 0.12;
                if (name === 'LegL_Offset') { rx = -0.3 + tw; rz = 0.38; }
                if (name === 'LegR_Offset') { rx = -0.12 - tw2; rz = -0.38; }
                if (name === 'ArmL_Offset') { rx = -0.5 + tw * 1.5; rz = -1.3; }
                if (name === 'ArmR_Offset') { rx = -0.7 - tw2 * 1.5; rz = 1.3; }
                if (name === 'Neck1') rx = -0.3 + Math.sin(tt * 2.3) * 0.15;
            } else if (st.pose === 'crouch') {
                // down on your heels beside a pet (a cuddle, a bowl to fill): knees bent, arms reaching out to it
                const tt = st.t || 0;
                if (name === 'LegL_Offset') { rx = -1.2; rz = 0.16; }
                if (name === 'LegR_Offset') { rx = -1.2; rz = -0.16; }
                if (name === 'ArmL_Offset') { rx = -1.0 + Math.sin(tt * 6) * 0.14; rz = -0.2; }
                if (name === 'ArmR_Offset') { rx = -1.0 + Math.sin(tt * 6 + 1.6) * 0.14; rz = 0.2; }
                if (name === 'Spine1') rx = 0.3;
                if (name === 'Neck1') rx = -0.1;
            } else if (st.pose === 'sleep') {
                // asleep on your back (chars.js lays the body down): arms by your sides
                if (name === 'ArmL_Offset') rz = -0.14;
                if (name === 'ArmR_Offset') rz = 0.14;
            } else if (st.pose === 'angel') {
                // a snow angel: on your back, arms and legs sweeping out and in
                const sw = 0.5 - 0.5 * Math.cos((st.t || 0) * 3.4);
                if (name === 'ArmL_Offset') rz = -0.3 - sw * 1.9;
                if (name === 'ArmR_Offset') rz = 0.3 + sw * 1.9;
                if (name === 'LegL_Offset') rz = 0.05 + sw * 0.45;
                if (name === 'LegR_Offset') rz = -0.05 - sw * 0.45;
            } else if (st.pose === 'slide') {
                if (name === 'LegL_Offset') rx = -1.45;
                if (name === 'LegR_Offset') rx = -1.25;
                if (name === 'ArmL_Offset') { rx = -0.4; rz = -0.5; }
                if (name === 'ArmR_Offset') { rx = 0.9; rz = 0.3; }
            } else if (st.pose === 'climb') {
                if (name === 'LegL_Offset') rx = -0.6 - ps * 0.5;
                if (name === 'LegR_Offset') rx = -0.6 + ps * 0.5;
                if (name === 'ArmL_Offset') rx = -2.6 + ps * 0.5;
                if (name === 'ArmR_Offset') rx = -2.6 - ps * 0.5;
            } else if (st.pose === 'swing') {
                // on a swing, hands up on the chains, pumping in time with it (st.pump: + while it swings forward): legs reach out straight and
                // the body leans back going forward; legs tuck under and the body sits up going back
                const pu = st.pump || 0;
                if (name === 'LegL_Offset' || name === 'LegR_Offset') rx = -1.15 - pu * 0.45;
                if (name === 'ArmL_Offset') { rx = -2.75 + pu * 0.18; rz = -0.12; }
                if (name === 'ArmR_Offset') { rx = -2.75 + pu * 0.18; rz = 0.12; }
                if (name === 'Spine1') rx = -0.22 * pu;
                if (name === 'Neck1') rx = 0.12 * pu;
            } else if (st.pose === 'seesaw') {
                // on the seesaw, hands on the handle: feet down pushing off at the bottom (st.pump 1), legs out in front at the top (-1)
                const pu = st.pump || 0;
                if (name === 'LegL_Offset' || name === 'LegR_Offset') rx = -1.1 + pu * 0.45;
                if (name === 'ArmL_Offset') { rx = -1.25; rz = -0.12; }
                if (name === 'ArmR_Offset') { rx = -1.25; rz = 0.12; }
                if (name === 'Spine1') rx = 0.08 + pu * 0.1;
            } else if (st.pose === 'sled') {
                // sat on a sled (hands on its rope): legs out in front
                if (name === 'LegL_Offset' || name === 'LegR_Offset') rx = -1.5;
                if (name === 'ArmL_Offset') { rx = -1.1; rz = -0.15; }
                if (name === 'ArmR_Offset') { rx = -1.1; rz = 0.15; }
                if (name === 'Spine1') rx = 0.1;
            } else if (st.pose === 'sit' || st.pose === 'read') {
                // at a desk: sat down, hands on it (reading: a book held up, the head bent to it)
                const tt = st.t || 0;
                if (name === 'LegL_Offset' || name === 'LegR_Offset') rx = -1.5;
                if (name === 'ArmL_Offset') { rx = st.pose === 'read' ? -1.5 : -0.95 + Math.sin(tt * 5) * 0.05; rz = 0.25; }
                if (name === 'ArmR_Offset') { rx = st.pose === 'read' ? -1.5 : -0.95 + Math.sin(tt * 5 + 2) * 0.12; rz = -0.25; }
                if (name === 'Neck1') rx = st.pose === 'read' ? 0.35 : 0.15;
            } else if (st.pose === 'work' || st.pose === 'hose' || st.pose === 'carry' || st.pose === 'merry') {
                // hands out in front: busy at something (working), aiming a hose, carrying a box, holding the merry-go-round's bar
                const tt = st.t || 0, busy = st.pose === 'work' ? Math.sin(tt * 9) * 0.25 : 0;
                if (name === 'ArmL_Offset') { rx = -1.2 + busy; rz = st.pose === 'carry' ? 0.35 : 0.1; }
                if (name === 'ArmR_Offset') { rx = -1.2 - busy; rz = st.pose === 'carry' ? -0.35 : -0.1; }
                if (name === 'Spine1') rx = st.pose === 'work' ? 0.15 : 0.05;
            } else if (st.pose === 'cheer' || st.pose === 'party') {
                // both arms up, bouncing
                const tt = st.t || 0;
                if (name === 'ArmL_Offset') { rx = -2.9 + Math.sin(tt * 10) * 0.2; rz = -0.35; }
                if (name === 'ArmR_Offset') { rx = -2.9 + Math.sin(tt * 10 + 1) * 0.2; rz = 0.35; }
            } else if (st.pose === 'wave' || st.pose === 'drink' || st.pose === 'photo' || st.pose === 'throwsoft' || st.pose === 'throw') {
                const tt = st.t || 0;
                if (st.pose === 'wave' && name === 'ArmR_Offset') { rx = -2.7; rz = 0.4 + Math.sin(tt * 9) * 0.4; }
                if (st.pose === 'drink' && name === 'ArmR_Offset') { rx = -2.1 + Math.sin(tt * 1.6) * 0.25; rz = 0.6; }
                if (st.pose === 'photo' && (name === 'ArmL_Offset' || name === 'ArmR_Offset')) { rx = -1.7; rz = name === 'ArmL_Offset' ? 0.55 : -0.55; }
                if ((st.pose === 'throwsoft' || st.pose === 'throw') && name === 'ArmR_Offset') { const k = Math.sin(tt * (st.pose === 'throw' ? 6 : 4)); rx = -1.6 - k * 1.0; rz = 0.1; }
            } else if (st.pose === 'ski') {
                // on skis: knees bent, poles out in front
                if (name === 'LegL_Offset' || name === 'LegR_Offset') rx = -0.35;
                if (name === 'ArmL_Offset') { rx = -0.7; rz = 0.3; }
                if (name === 'ArmR_Offset') { rx = -0.7; rz = -0.3; }
                if (name === 'Spine1') rx = 0.25;
            } else if (st.pose === 'wallrun') {
                if (name === 'LegL_Offset') rx = ps * 1.1;
                if (name === 'LegR_Offset') rx = -ps * 1.1;
                if (name === 'ArmL_Offset') { rx = -0.6; rz = 1.2; }
                if (name === 'ArmR_Offset') { rx = -0.6; rz = -1.2; }
            } else if (st.pose === 'dash') {
                if (name === 'LegL_Offset') rx = 0.6;
                if (name === 'LegR_Offset') rx = -0.5;
                if (name === 'ArmL_Offset' || name === 'ArmR_Offset') rx = 1.2;
            } else if (st.pose === 'flip') {
                if (name === 'LegL_Offset' || name === 'LegR_Offset') rx = -1.6;
                if (name === 'ArmL_Offset') { rx = -1.2; rz = 0.3; }
                if (name === 'ArmR_Offset') { rx = -1.2; rz = -0.3; }
            } else if (st.pose === 'kart') {
                // Sat in a kart: legs out in front, both hands on the wheel (turning it with the steering:
                // st.steer + is right), the body leaning out of the turn and the head into it; st.bump
                // nods the body on a landing or a hit
                const sv = st.steer || 0, bump = st.bump || 0;
                if (name === 'LegL_Offset') { rx = -1.4; rz = 0.12; }
                if (name === 'LegR_Offset') { rx = -1.4; rz = -0.12; }
                if (name === 'ArmL_Offset') { rx = -1.02 - sv * 0.24; rz = -0.34 - sv * 0.06; }
                if (name === 'ArmR_Offset') { rx = -1.02 + sv * 0.24; rz = 0.34 - sv * 0.06; }
                if (name === 'Spine1') { rx = 0.06 + bump * 0.35; rz = sv * 0.13; }
                if (name === 'Neck1') { rx = -bump * 0.2; rz = -sv * 0.16; }
            } else if (st.pose === 'lift') {
                // pressing the training gear overhead: both hands on it, from the chest (lift 0) to arms straight up (lift 1), a dip of the
                // knees at the bottom of each rep
                const e = st.lift || 0, k = e * e * (3 - 2 * e);
                if (name === 'ArmL_Offset') { rx = -1.75 - k * 1.3; rz = -0.3 + k * 0.1; }
                if (name === 'ArmR_Offset') { rx = -1.75 - k * 1.3; rz = 0.3 - k * 0.1; }
                if (name === 'LegL_Offset' || name === 'LegR_Offset') rx = -0.3 * (1 - k);
                if (name === 'Spine1') rx = 0.08 - 0.12 * k;
                if (name === 'Neck1') rx = -0.14 * k;
            } else if (st.pose === 'charge') {
                // crouched on the springboard, bouncing as it pumps (st.pump 0..1), arms swung back, ready to fly
                const pu = st.pump || 0;
                if (name === 'LegL_Offset') { rx = -0.42 - pu * 0.2; rz = 0.2; }
                if (name === 'LegR_Offset') { rx = -0.42 - pu * 0.2; rz = -0.2; }
                if (name === 'ArmL_Offset') { rx = 0.8 + pu * 0.35; rz = -0.14; }
                if (name === 'ArmR_Offset') { rx = 0.8 + pu * 0.35; rz = 0.14; }
                if (name === 'Spine1') rx = 0.35 + pu * 0.2;
                if (name === 'Neck1') rx = -0.35;
            } else if (st.pose === 'fly_hero' || st.pose === 'fly_rocket') {
                // superhero: a fist out in front, the other arm back, legs together behind; the rocket: both arms swept back
                if (st.pose === 'fly_hero') { if (name === 'ArmR_Offset') { rx = -3.05; rz = 0.06; } if (name === 'ArmL_Offset') { rx = -0.2; rz = -0.28; } }
                else { if (name === 'ArmL_Offset') { rx = 0.35; rz = -0.22; } if (name === 'ArmR_Offset') { rx = 0.35; rz = 0.22; } }
                if (name === 'LegL_Offset') { rx = 0.1; rz = 0.04; }
                if (name === 'LegR_Offset') { rx = 0.22; rz = -0.04; }
                if (name === 'Neck1') rx = -0.7;
            } else if (st.pose === 'fly_ball' || st.pose === 'fly_flip') {
                // tucked into a ball, knees hugged to the chest
                if (name === 'LegL_Offset' || name === 'LegR_Offset') rx = -1.95;
                if (name === 'ArmL_Offset') { rx = -1.3; rz = 0.42; }
                if (name === 'ArmR_Offset') { rx = -1.3; rz = -0.42; }
                if (name === 'Spine1') rx = 0.45;
                if (name === 'Neck1') rx = 0.3;
            } else if (st.pose === 'fly_star') {
                // a starfish: arms and legs flung wide
                if (name === 'ArmL_Offset') { rx = -0.15; rz = -1.7; }
                if (name === 'ArmR_Offset') { rx = -0.15; rz = 1.7; }
                if (name === 'LegL_Offset') rz = 0.55;
                if (name === 'LegR_Offset') rz = -0.55;
                if (name === 'Neck1') rx = -0.6;
            } else if (st.pose === 'fly_screw') {
                // a corkscrew: arms tight to the sides, straight as an arrow
                if (name === 'ArmL_Offset') { rx = 0.05; rz = -0.04; }
                if (name === 'ArmR_Offset') { rx = 0.05; rz = 0.04; }
                if (name === 'Neck1') rx = -0.5;
            } else if (st.ride) {
                // Astride a pet: the legs out round its back (st.splay: how far, for how broad the animal is) and a little forward,
                // hands on the reins, a small sway with its stride
                const sp = st.splay ?? 0.45, sway = Math.sin((st.t || 0) * (st.moving ? 12 : 2)) * (st.moving ? 0.05 : 0.02);
                if (name === 'LegL_Offset') { rx = -0.28; rz = sp; }
                if (name === 'LegR_Offset') { rx = -0.28; rz = -sp; }
                if (name === 'ArmL_Offset') { rx = -0.8 + sway; rz = 0.12; }
                if (name === 'ArmR_Offset') { rx = -0.8 - sway; rz = -0.12; }
                if (name === 'Spine1') rx = 0.05;
            }
            // holding a glove or tool out in front; st.slap (0..1) sweeps it across in a slap
            // carrying a Lucky Block: the right hand holds it out at your side (the reference's)
            if (carry && name === 'ArmR_Offset') { rx = -0.5 + Math.sin((st.t || 0) * 9) * (st.moving ? 0.05 : 0.015); rz = 0.18; }
            else if (name === 'ArmR_Offset' && hold) {
                const k = Math.sin((st.slap || 0) * Math.PI);
                rx = (st.aimRx ?? -1.4) - k * 0.3; rz = k * 1.1;
            }
            if (this.emoteW > 0 && clip && clip.tracks && clip.tracks[name]) {
                const v = sampleTrack(clip.tracks[name], ct);
                if (v) {
                    const w = this.emoteW;
                    bone.quaternion.multiply(tq.setFromEuler(te.set(v[0] * DEG * w, v[1] * DEG * w, v[2] * DEG * w, 'XYZ')));
                    rx *= 1 - w; rz *= 1 - w;
                }
            }
            // kept while it fades out again
            if (special || (hold && name === 'ArmR_Offset')) { const s = this.spec[name] || (this.spec[name] = [0, 0]); s[0] = rx; s[1] = rz; }
        }
        this.motion.apply(this, dt, st, special, this.spec, hold, this.emoteW);
        // torso items widen with the torso (torsoScaleX moves vertices, not bones)
        const tsx = p.torsoScaleX ?? 1;
        if (tsx !== this.widenK && !this.character) {
            this.widenK = tsx;
            for (const k in this.items) for (const o of this.items[k] || []) { const u = o.userData.slot; if (u && TORSO_BONES.has(u.boneName)) o.matrix.copy(this.localFor(u.boneName, u.slot, u.mirrored)); }
        }
        // the renderer brings every matrix up to date anyway: only items that follow a bone (and a
        // held tool) need them right now
        if (!this.pairs.length && !hold) return;
        this.model.updateMatrixWorld(true);
        // Paired items (hands, shoes) follow their bone (position + rotation only) in model space; shoulder width / torso width / leg
        // spacing move the vertices, not the bones, so each copy moves sideways with them
        if (this.pairs.length) {
            const inv = tm.copy(this.model.matrixWorld).invert();
            const sw = p.shoulderWidth ?? 1, lox = p.legOffsetX ?? 1;
            const dxHand = 0.8 * (2 * (sw - 1) + 2 * (tsx - 1)), dxShoe = 0.8 * 0.6 * (lox - 1);
            for (const pr of this.pairs) {
                tm2.multiplyMatrices(inv, pr.bone.matrixWorld).decompose(tp, tqq, ts);
                if (!this.character) tp.x += pr.side * (pr.type === 'shoes' ? dxShoe : dxHand);
                pr.obj.matrix.compose(tp, tqq, ONE).multiply(pr.local);
            }
        }
    }

    // far away: the body alone (hats, shoes and the like are draw calls nobody can see from there)
    setFar(on) {
        if (this.far === on) return;
        this.far = on;
        for (const k in this.items) for (const o of this.items[k] || []) o.visible = !on;
        for (const p of this.pairs) p.obj.visible = !on;
        if (this.shoes) for (const m of this.shoes) m.visible = !on;
    }
    // the game's running shoes (config SHOES index i), one on each foot: each a child of its lower leg's bone, placed where the foot is
    // in the rest pose, so it follows the run. (A Bloxity shoe item, if one's worn, is drawn as well.)
    setShoe(i) {
        if (this.shoeI === i) return;
        this.shoeI = i;
        if (this.shoes) for (const m of this.shoes) m.parent && m.parent.remove(m);
        this.shoes = null;
        const geo = shoeGeo(i);
        if (!geo || this.disposed || !this.skeleton) return;
        const inv = new T.Matrix4(), foot = new V3(), sole = this.restSole ?? 0, k = 1 / this.baseScale;
        this.shoes = [];
        for (const [side, mirror] of [['L', 1], ['R', -1]]) {
            const bone = this.bones['Leg' + side + '2'], leaf = this.bones['Leg' + side + '2_leaf'] || bone;
            if (!bone || !this.restInv[bone.name]) continue;
            foot.setFromMatrixPosition(inv.copy(this.restInv[leaf.name]).invert());
            const m = new T.Mesh(geo, shoeMaterial());
            m.matrixAutoUpdate = false;
            m.matrix.copy(this.restInv[bone.name]).multiply(inv.makeTranslation(foot.x, sole, foot.z)).multiply(new T.Matrix4().makeScale(k * mirror, k, k));
            m.castShadow = false;
            m.visible = !this.far;
            bone.add(m);
            this.shoes.push(m);
        }
    }
    dispose() {
        this.disposed = true;
        this.dropKit();
        if (this.shoes) for (const m of this.shoes) m.parent && m.parent.remove(m);
        this.root.parent && this.root.parent.remove(this.root);
        this.model.traverse((c) => { if (c.material && c.isSkinnedMesh) c.material.dispose(); });
        if (this.body) this.body.geometry.dispose();
    }
}

// ----- the game's shoes: chunky sneakers in a pair's colours, a glowing strip round the sole when they glow, little wings when they have
// them. Built in studs, the sole's middle at the origin, the toe toward +z; one geometry per pair, shared by everyone wearing it -----
const shoeGeos = new Map();
let shoeMat = null;
export function shoeMaterial() { return shoeMat || (shoeMat = glowVCMaterial(CU.uNow)); }
// (the game has no boots any more: nobody wears the game's shoes; a Bloxity shoe item, if worn, still shows)
const GAME_SHOES = false;
export function shoeGeo(i) {
    const S = GAME_SHOES ? SHOES[i] : null;
    if (!S) return null;
    let g = shoeGeos.get(i);
    if (g) return g;
    const k = new Kit({ glow: true }), c1 = S.c1, c2 = S.c2, sole = S.glow ? 0xffffff : 0xf4f0e8, dark = new T.Color(c1).multiplyScalar(0.72).getHex();
    k.box(0, 0.13, 0.12, 1.16, 0.26, 1.78, sole, { soft: true });
    if (S.glow) k.box(0, 0.16, 0.12, 1.2, 0.09, 1.82, c2, { glow: 1 });
    k.box(0, 0.5, 0.02, 1.08, 0.56, 1.52, c1, { soft: true });
    k.box(0, 0.42, 0.68, 1.02, 0.4, 0.52, dark, { soft: true });
    k.box(0, 0.84, -0.5, 1.1, 0.5, 0.5, c2, { soft: true });
    for (const sx of [-1, 1]) k.box(sx * 0.55, 0.5, -0.05, 0.06, 0.18, 1.0, c2, { rx: -0.25, glow: S.glow > 0.5 ? 1 : 0 });
    for (let j = 0; j < 3; j++) k.box(0, 0.8, 0.0 + j * 0.24, 0.7, 0.08, 0.1, 0xffffff);
    if (S.wing) for (const sx of [-1, 1]) for (let j = 0; j < 3; j++) k.box(sx * 0.64, 0.82 + j * 0.16, -0.42 - j * 0.16, 0.08, 0.2, 0.62 - j * 0.12, j === 0 ? 0xffffff : c2, { glow: 1, rx: 0.5 + j * 0.15, rz: sx * 0.25 });
    g = k.geometry();
    shoeGeos.set(i, g);
    return g;
}

// player.glb's rest placement of every bone (model space), for a custom character's accessories
function restOf(gltf) {
    if (!gltf) return {};
    if (gltf.userData.restInv) return gltf.userData.restInv;
    const out = {}, sc = gltf.scene;
    sc.updateMatrixWorld(true);
    const inv = sc.matrixWorld.clone().invert();
    sc.traverse((b) => { if (b.isBone && !out[b.name]) out[b.name] = inv.clone().multiply(b.matrixWorld).invert(); });
    gltf.userData.restInv = out;
    return out;
}
const charCache = new Map();
function loadCharacterGlb(url) {
    if (!charCache.has(url)) charCache.set(url, new Promise((res) => new GLTFLoader().load(url, res, undefined, () => res(null))));
    return charCache.get(url);
}
// whose character an avatar was built for ('': the regular body)
export const characterIdOf = (av) => (av && isEquipped(av.characterId) && /^[a-fd]{24}$/i.test(String(av.characterId)) ? String(av.characterId) : '');

// Creates an avatar, or resolves null when player.glb can't be loaded (then the game keeps the blocky rig). A player wearing their own
// uploaded character gets it (its GLB in place of player.glb, the same bones, so every animation plays on it); when the platform's
// character kit can dress the look, it does (after the regular look is up, so nobody waits on it)
export async function createAvatar(av, skinUrl) {
    let gltf;
    try { gltf = await loadBase(); } catch (e) { return null; }
    if (characterIdOf(av)) {
        const ch = await BX.characterFor(av);
        const cg = ch && ch.glbUrl ? await loadCharacterGlb(ch.glbUrl) : null;
        if (cg) {
            const a = new BloxAvatar(cg, { character: ch, base: gltf });
            a.charId = characterIdOf(av);
            a.setEquipped(av, null);
            await Promise.race([a.skinReady || Promise.resolve(), new Promise((r) => setTimeout(r, 4000))]);
            return a;
        }
    }
    const a = new BloxAvatar(gltf);
    a.charId = '';
    if (av) { a.setProportions(av.proportions); a.setEquipped(av, skinUrl); } else a.setEquipped({}, null);
    // shown only once its skin is on (no blank white body for the first moments)
    await Promise.race([a.skinReady || Promise.resolve(), new Promise((r) => setTimeout(r, 4000))]);
    if (av) a.tryKit(av).catch(() => {});
    return a;
}
