// The gold rings of your flight (shared/world.js ringsOf): hanging along your arc, spinning and pulsing, a soft glow in the middle. Steer
// through one and it bursts into light and swells away; miss it and it turns grey and fades. Only your own rings are drawn.
import { T, scene } from './engine.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getQuality } from './fx.js';
import { ringsOf, leapPos } from '../../shared/world.js';
import { CFG } from '../../shared/config.js';

const N = CFG.rings;
// one mesh a ring: the gold band, and short dashes round it (they show it spinning); on Low without the glow inside it
const low = () => getQuality() === 'low';
const ringGeo = (tube, around) => mergeGeometries([new T.TorusGeometry(CFG.ringR, 0.46, tube, around), ...Array.from({ length: 10 }, (_, i) => new T.TorusGeometry(CFG.ringR + 0.72, 0.17, 4, 3, 0.34).rotateZ(i / 10 * Math.PI * 2))]);
let geos = null;
const geoNow = () => { if (!geos) geos = { hi: ringGeo(8, 40), lo: ringGeo(5, 26) }; return low() ? geos.lo : geos.hi; };
const inner = new T.RingGeometry(CFG.ringR * 0.55, CFG.ringR * 0.92, 28);
const tmpA = new T.Vector3(), tmpB = new T.Vector3();

export class Rings {
    constructor() {
        this.list = Array.from({ length: N }, () => {
            const g = new T.Group();
            const mat = new T.MeshBasicMaterial({ color: 0xffd23a, transparent: true, toneMapped: false, fog: false });
            const glow = new T.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.22, side: T.DoubleSide, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending, fog: false });
            const a = new T.Mesh(geoNow(), mat), b = new T.Mesh(inner, glow);
            g.add(a, b);
            g.visible = false;
            scene.add(g);
            return { g, a, b, mat, glow, data: null, state: 0, t: 0, pos: new T.Vector3() };
        });
        this.on = false; this.data = [];
    }
    // the rings of the flight L ({ x, d, secs, apex, cid }): returns how many
    show(L) {
        this.data = ringsOf(L.cid, L.d);
        const P = { x: 0, y: 0, z: 0, k: 0, vy: 0 };
        this.list.forEach((R, i) => {
            const q = this.data[i];
            R.data = q || null; R.state = 0; R.t = 0;
            if (!q) { R.g.visible = false; return; }
            R.a.geometry = geoNow(); R.b.visible = !low();
            leapPos(L, q.k * L.secs, P);
            // facing along the flight (the ring's plane square to the way you're going there)
            R.pos.set(L.x + q.off, P.y + 3.2, P.z);
            const climb = P.vy, along = -L.d / L.secs;
            tmpA.set(0, climb, along).normalize();
            R.g.position.copy(R.pos);
            R.g.lookAt(tmpB.copy(R.pos).add(tmpA));
            R.g.scale.setScalar(1); R.g.visible = true;
            R.mat.color.set(0xffd23a); R.mat.opacity = 1; R.glow.opacity = 0.22;
        });
        this.on = this.data.length > 0;
        return this.data.length;
    }
    // k: how far along the flight; off: your steer. Returns [{ i, hit, pos }] for the rings you've just reached
    update(dt, t, k, off) {
        const out = [];
        if (!this.on) return out;
        this.list.forEach((R, i) => {
            if (!R.data || !R.g.visible) return;
            R.t += dt;
            if (R.state === 0) {
                R.a.rotation.z = t * 1.5 + i;
                const s = 1 + 0.045 * Math.sin(t * 6 + i);
                R.a.scale.setScalar(s); R.b.scale.setScalar(s);
                if (k >= R.data.k) {
                    const hit = Math.abs(off - R.data.off) <= CFG.ringR + 0.4;
                    R.state = hit ? 1 : 2; R.t = 0;
                    if (hit) R.mat.color.set(0xffffff); else R.mat.color.set(0x9aa0ac);
                    out.push({ i, hit, off, pos: R.pos });
                }
            } else {
                const e = Math.min(1, R.t / (R.state === 1 ? 0.4 : 0.6));
                R.g.scale.setScalar(R.state === 1 ? 1 + e * 0.9 : 1 - e * 0.2);
                R.mat.opacity = 1 - e; R.glow.opacity = 0.22 * (1 - e);
                if (e >= 1) R.g.visible = false;
            }
        });
        return out;
    }
    hide() { this.on = false; for (const R of this.list) { R.g.visible = false; R.data = null; } }
    // for the loading warm-up
    warm(on) { for (const R of this.list) { R.g.visible = on; R.b.visible = true; if (on) R.g.position.set(0, -60, 0); } }
}
