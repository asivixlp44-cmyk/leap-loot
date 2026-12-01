import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// The dev server only (apply: 'serve'): tells a standalone local page it runs against a local Boxity, before any of the game's code.
// A production build is told nothing here: Boxity injects window.BLOXITY_ENV into the pages it serves (prod / stage), and a page
// Boxity doesn't serve runs against prod.
const localBoxity = {
    name: 'local-boxity-env',
    apply: 'serve',
    transformIndexHtml(html) {
        if (process.env.NO_LOCAL_ENV) return html;
        const env = "<script>window.BLOXITY_ENV = { env: 'local', apiUrl: 'http://localhost:4000', playUrl: 'http://localhost:2567', portalUrl: 'http://localhost:3000', staticUrl: 'https://static.bloxity.io' };</script>";
        return html.replace('<head>', '<head>\n' + env);
    },
};

// The production build loads three.js from jsDelivr (a fast public CDN, cached worldwide) instead of bundling it: Boxity's hosting can
// be very slow the first time a freshly deployed file is fetched (40+ seconds for the whole bundle from Sri Lanka), so a third of the
// bytes no longer come from there. The exact version installed here, through an import map, so the addons share the one copy.
// (Dev builds and the test runs keep using node_modules.)
const THREE_VERSION = JSON.parse(readFileSync(new URL('./node_modules/three/package.json', import.meta.url), 'utf8')).version;
const THREE_CDN = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}`;
// (jsDelivr minifies each of three's files by itself, and the minified three.module.min.js still imports the plain three.core.js (200 KB over the wire
// instead of 80): the import map points that import at its minified twin, which is the one the page preloads)
const threeFromCdn = {
    name: 'three-from-cdn',
    apply: 'build',
    transformIndexHtml() {
        return [
            { tag: 'script', attrs: { type: 'importmap' }, children: JSON.stringify({ imports: { three: `${THREE_CDN}/build/three.module.min.js`, 'three/addons/': `${THREE_CDN}/examples/jsm/`, [`${THREE_CDN}/build/three.core.js`]: `${THREE_CDN}/build/three.core.min.js` } }), injectTo: 'head-prepend' },
            { tag: 'link', attrs: { rel: 'preconnect', href: 'https://cdn.jsdelivr.net', crossorigin: '' }, injectTo: 'head' },
            { tag: 'link', attrs: { rel: 'modulepreload', href: `${THREE_CDN}/build/three.module.min.js`, crossorigin: '' }, injectTo: 'head' },
            { tag: 'link', attrs: { rel: 'modulepreload', href: `${THREE_CDN}/build/three.core.min.js`, crossorigin: '' }, injectTo: 'head' },
        ];
    },
};
// (VITE_BUNDLE_THREE=1: bundle three as before, for a build that must not depend on the CDN)
const CDN = !process.env.VITE_BUNDLE_THREE;

export default defineConfig({
    plugins: [localBoxity, ...(CDN ? [threeFromCdn] : [])],
    // shared/ lives next to client/ and is imported by both client and server.
    // NO_HMR (the test runs): no hot reload, so an edit saved mid-run never reloads a page under test
    server: { fs: { allow: ['..'] }, port: 5817, hmr: process.env.NO_HMR ? false : undefined, watch: process.env.NO_HMR ? { ignored: ['**/*'] } : undefined },
    build: {
        target: 'es2022',
        chunkSizeWarningLimit: 1500,
        rollupOptions: {
            // (only three itself comes from the CDN: its addons (the glTF and OBJ loaders, the geometry utils) are a few small files that are bundled and
            // minified with the game's own, instead of four more unminified ones fetched one after another from a second server)
            ...(CDN ? { external: (id) => id === 'three' } : {}),
            // one small file per source file instead of one big bundle: the first time a fresh deploy's file is fetched, Boxity's hosting
            // hands each file out slowly (a few KB a second, seen from Sri Lanka), so many small files fetched side by side arrive far
            // sooner than one big one. All of them are modulepreloaded at once from the page
            output: {
                codeSplitting: {
                    includeDependenciesRecursively: false,
                    groups: [{
                        name(id) {
                            const p = id.replace(/\\/g, '/');
                            const pkg = p.match(/\/node_modules\/((?:@[\w.-]+\/)?[\w.-]+)\//);
                            if (pkg) return 'vendor-' + pkg[1].replace(/[@/]/g, '_');
                            const m = p.match(/\/(client\/src|shared)\/([\w-]+)\.js$/);
                            return m ? (m[1] === 'shared' ? 'shared-' : '') + m[2] : null;
                        },
                    }],
                },
            },
        },
    },
});
