import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { Hono } from '../../../src/server/node_modules/hono/dist/index.js';
import { createWidgetScriptHandler } from '../../../src/server/routes/widget/script';

const V1 = 'console.log("v1");'.repeat(200);
const V2 = 'console.log("v2");'.repeat(200);

describe('GET /widget.js', () => {
  let dir: string;
  let file: string;
  let get: (headers?: Record<string, string>) => Promise<Response>;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bugpin-widget-'));
    file = path.join(dir, 'widget.js');
    const app = new Hono();
    app.get('/widget.js', createWidgetScriptHandler(file));
    get = (headers = {}) => app.request('/widget.js', { headers });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('serves the raw script with caching headers when no compression is accepted', async () => {
    fs.writeFileSync(file, V1);
    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.text()).toBe(V1);
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('content-type')).toBe('application/javascript');
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    expect(res.headers.get('etag')).toMatch(/^W\/"[0-9a-z]+"$/);
    expect(res.headers.get('vary')).toBe('Accept-Encoding');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  });

  it('prefers brotli when the client accepts it', async () => {
    fs.writeFileSync(file, V1);
    const res = await get({ 'accept-encoding': 'gzip, deflate, br' });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('br');
    const body = Buffer.from(await res.arrayBuffer());
    expect(brotliDecompressSync(body).toString('utf8')).toBe(V1);
    expect(body.byteLength).toBeLessThan(V1.length);
  });

  it('serves a gzipped body when the client accepts gzip but not brotli', async () => {
    fs.writeFileSync(file, V1);
    const res = await get({ 'accept-encoding': 'gzip, deflate' });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('gzip');
    const body = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(Bun.gunzipSync(body))).toBe(V1);
    expect(body.byteLength).toBeLessThan(V1.length);
  });

  it('serves the raw body when gzip is explicitly refused with q=0', async () => {
    fs.writeFileSync(file, V1);
    const res = await get({ 'accept-encoding': 'gzip;q=0' });

    expect(res.headers.get('content-encoding')).toBeNull();
    expect(await res.text()).toBe(V1);
  });

  it('lets an explicit q=0 override the * wildcard', async () => {
    fs.writeFileSync(file, V1);
    const res = await get({ 'accept-encoding': 'br;q=0, *' });

    expect(res.headers.get('content-encoding')).toBe('gzip');
  });

  it('answers 304 without body for a matching If-None-Match', async () => {
    fs.writeFileSync(file, V1);
    const etag = (await get()).headers.get('etag')!;

    for (const ifNoneMatch of [etag, `"other", ${etag}`, '*']) {
      const res = await get({ 'if-none-match': ifNoneMatch });
      expect(res.status).toBe(304);
      expect(await res.text()).toBe('');
      expect(res.headers.get('etag')).toBe(etag);
      expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    }
  });

  it('serves 200 when If-None-Match does not match', async () => {
    fs.writeFileSync(file, V1);
    const res = await get({ 'if-none-match': 'W/"nope"' });

    expect(res.status).toBe(200);
    expect(await res.text()).toBe(V1);
  });

  it('rebuilds the cache when the file changes', async () => {
    fs.writeFileSync(file, V1);
    const oldEtag = (await get()).headers.get('etag')!;

    // Same size as V1, so force a different mtime to change the cache key.
    fs.writeFileSync(file, V2);
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));

    const res = await get();
    const newEtag = res.headers.get('etag');
    expect(newEtag).not.toBe(oldEtag);
    expect(await res.text()).toBe(V2);

    const revalidated = await get({ 'if-none-match': oldEtag });
    expect(revalidated.status).toBe(200);
    expect(await revalidated.text()).toBe(V2);
  });

  it('returns 404 JSON when the widget file is missing', async () => {
    const res = await get();

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      success: false,
      error: 'NOT_FOUND',
      message: 'Widget not found',
    });
  });
});
