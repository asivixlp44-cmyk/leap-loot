// Serves the built client (client/dist) the way a slow connection wants it: compressed (brotli, else gzip: text is 3-4x smaller), the
// hashed files in /assets/ cached for good (their names change with their contents), the page itself revalidated every time (so a new
// deploy is picked up at once, and a revisit costs one tiny 304). No dependency: zlib only. Each file is compressed once, the first
// time it's asked for, and kept in memory (the whole client is about 250 KB compressed).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';

const brotli = promisify(zlib.brotliCompress), gzip = promisify(zlib.gzip);
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json; charset=utf-8',
};
// (what the build's files are called: /assets/<name>-<hash>.<ext>)
const HASHED = /^\/assets\/.+-[\w-]{6,}\.[a-z0-9]+$/;
const CACHE_FOREVER = 'public, max-age=31536000, immutable';
// (the fonts have no hash in their name, and never change: a month)
const cacheFor = (urlPath) => (HASHED.test(urlPath) ? CACHE_FOREVER : /^\/fonts\//.test(urlPath) ? 'public, max-age=2592000' : 'no-cache');

// path + encoding -> { buf, etag, mtime, type }, made once (a changed file on disk is made again)
const made = new Map();
async function compressed(file, enc) {
    const st = await fs.promises.stat(file).catch(() => null);
    if (!st || !st.isFile()) return null;
    const key = file + '|' + enc, had = made.get(key);
    if (had && had.mtime === st.mtimeMs) return had.p;
    const p = (async () => {
        const raw = await fs.promises.readFile(file);
        const buf = enc === 'br'
            ? await brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: raw.length > 400000 ? 9 : 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT } })
            : await gzip(raw, { level: 9 });
        return { buf, etag: '"' + crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 20) + '"' };
    })();
    made.set(key, { mtime: st.mtimeMs, p });
    p.catch(() => made.delete(key));
    return p;
}

// every file made once now, in the background, two at a time (the first visitor after a deploy would otherwise wait for the brotli of forty files
// on top of their download): by the time anybody asks, they're all in memory
async function warm(root) {
    const files = [];
    (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (TYPES[path.extname(f).toLowerCase()]) files.push(f); } })(root);
    const next = async () => { for (let f = files.pop(); f; f = files.pop()) { await compressed(f, 'br').catch(() => {}); await compressed(f, 'gzip').catch(() => {}); } };
    await Promise.all([next(), next()]);
}

export function serveClient(app, dir) {
    const root = path.resolve(dir);
    if (!process.env.STATIC_PLAIN) setTimeout(() => warm(root).catch(() => {}), 50);
    // (QA only: the plain file server of before, to measure this against)
    if (process.env.STATIC_PLAIN && !process.env.BLOXITY_GAME_ID) { app.use(express.static(root)); return; }
    app.use(async (req, res, next) => {
        try {
            if (req.method !== 'GET' && req.method !== 'HEAD') return next();
            let urlPath;
            try { urlPath = decodeURIComponent(req.path); } catch (e) { return next(); }
            if (urlPath.endsWith('/')) urlPath += 'index.html';
            const type = TYPES[path.extname(urlPath).toLowerCase()];
            if (!type) return next();
            const ae = String(req.headers['accept-encoding'] || '');
            const enc = /\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : '';
            const file = path.resolve(root, '.' + urlPath);
            if (!enc || !file.startsWith(root + path.sep)) return next();
            const c = await compressed(file, enc);
            if (!c) return next();
            res.set({ 'Content-Type': type, 'Content-Encoding': enc, Vary: 'Accept-Encoding', 'Cache-Control': cacheFor(urlPath), ETag: c.etag, 'Content-Length': String(c.buf.length) });
            if (req.headers['if-none-match'] === c.etag) { res.status(304).end(); return; }
            res.end(req.method === 'HEAD' ? undefined : c.buf);
        } catch (e) { next(); }
    });
    // everything else (images, fonts: already compressed; a browser that takes no encoding): as it is, with the same cache rules
    app.use(express.static(root, { etag: true, lastModified: true, setHeaders: (res, file) => { res.setHeader('Cache-Control', cacheFor('/' + path.relative(root, file).split(path.sep).join('/'))); res.setHeader('Vary', 'Accept-Encoding'); } }));
}
