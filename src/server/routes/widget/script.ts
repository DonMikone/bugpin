import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants } from 'node:zlib';
import type { Context } from 'hono';

export const WIDGET_SCRIPT_CACHE_CONTROL = 'public, max-age=86400'; // 1 day

const brotliCompressAsync = promisify(brotliCompress);

interface CachedWidget {
  etag: string;
  raw: Uint8Array;
  gzip: Uint8Array;
  brotli: Uint8Array;
}

async function buildCachedWidget(file: Bun.BunFile): Promise<CachedWidget> {
  const raw = await file.bytes();
  // Max quality takes ~0.6 s for the 500 KB widget; runs once per file change, off the main thread.
  const brotli = await brotliCompressAsync(raw, {
    params: {
      [zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY,
      [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
    },
  });
  return {
    raw,
    gzip: Bun.gzipSync(raw),
    brotli: new Uint8Array(brotli),
    // Weak: all encodings of the same content share one validator.
    etag: `W/"${Bun.hash(raw).toString(36)}"`,
  };
}

/**
 * Serves a widget script with a weak content-hash ETag, 304 revalidation and
 * brotli/gzip. Encoded bodies are kept in memory and rebuilt only when the
 * file's size or mtime changes; concurrent requests share one rebuild.
 */
export function createWidgetScriptHandler(filePath: string): (c: Context) => Promise<Response> {
  let cache: { key: string; widget: Promise<CachedWidget> } | null = null;

  return async (c) => {
    try {
      const file = Bun.file(filePath);
      if (await file.exists()) {
        const key = `${file.size}-${file.lastModified}`;
        if (cache?.key !== key) {
          const widget = buildCachedWidget(file);
          cache = { key, widget };
          // A failed rebuild must not stick; the next request retries.
          widget.catch(() => {
            if (cache?.widget === widget) cache = null;
          });
        }
        const widget = await cache.widget;

        const baseHeaders: Record<string, string> = {
          'Cache-Control': WIDGET_SCRIPT_CACHE_CONTROL,
          ETag: widget.etag,
          Vary: 'Accept-Encoding',
          'Access-Control-Allow-Origin': '*', // Allow widget to be loaded from any domain
          'Cross-Origin-Resource-Policy': 'cross-origin',
        };

        if (ifNoneMatchMatches(c.req.header('if-none-match'), widget.etag)) {
          return new Response(null, { status: 304, headers: baseHeaders });
        }

        const headers = { ...baseHeaders, 'Content-Type': 'application/javascript' };
        const acceptEncoding = c.req.header('accept-encoding');
        if (acceptsEncoding(acceptEncoding, 'br')) {
          return new Response(widget.brotli, { headers: { ...headers, 'Content-Encoding': 'br' } });
        }
        if (acceptsEncoding(acceptEncoding, 'gzip')) {
          return new Response(widget.gzip, { headers: { ...headers, 'Content-Encoding': 'gzip' } });
        }
        return new Response(widget.raw, { headers });
      }
    } catch {
      // File not found
    }

    return c.json({ success: false, error: 'NOT_FOUND', message: 'Widget not found' }, 404);
  };
}

function ifNoneMatchMatches(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  // Weak comparison: ignore a leading W/ on both sides.
  const target = etag.replace(/^W\//, '');
  return header.split(',').some((entry) => {
    const tag = entry.trim();
    return tag === '*' || tag.replace(/^W\//, '') === target;
  });
}

/** An explicit entry for the coding wins over `*` (RFC 9110 §12.5.3). */
function acceptsEncoding(header: string | undefined, encoding: 'br' | 'gzip'): boolean {
  if (header === undefined) return false;
  const qualities = new Map<string, number>();
  for (const entry of header.split(',')) {
    const [name, ...params] = entry.split(';');
    const q = params.map((p) => p.trim()).find((p) => p.toLowerCase().startsWith('q='));
    qualities.set(name.trim().toLowerCase(), q === undefined ? 1 : parseFloat(q.slice(2)));
  }
  const quality = qualities.get(encoding) ?? qualities.get('*');
  return quality !== undefined && quality > 0;
}
