import type { Context } from 'hono';

export const WIDGET_SCRIPT_CACHE_CONTROL = 'public, max-age=86400'; // 1 day

interface CachedWidget {
  key: string;
  etag: string;
  raw: Uint8Array;
  gzip: Uint8Array;
}

/**
 * Serves the widget script with a weak content-hash ETag, 304 revalidation and
 * gzip. Raw and gzip bodies are kept in memory and rebuilt only when the file's
 * size or mtime changes.
 */
export function createWidgetScriptHandler(filePath: string): (c: Context) => Promise<Response> {
  let cached: CachedWidget | null = null;

  return async (c) => {
    try {
      const file = Bun.file(filePath);
      if (await file.exists()) {
        const key = `${file.size}-${file.lastModified}`;
        if (cached?.key !== key) {
          // Concurrent rebuilds may race; harmless since they produce the same result.
          const raw = await file.bytes();
          cached = {
            key,
            raw,
            gzip: Bun.gzipSync(raw),
            // Weak: gzip and identity representations share one validator.
            etag: `W/"${Bun.hash(raw).toString(36)}"`,
          };
        }

        const baseHeaders: Record<string, string> = {
          'Cache-Control': WIDGET_SCRIPT_CACHE_CONTROL,
          ETag: cached.etag,
          Vary: 'Accept-Encoding',
          'Access-Control-Allow-Origin': '*', // Allow widget to be loaded from any domain
          'Cross-Origin-Resource-Policy': 'cross-origin',
        };

        if (ifNoneMatchMatches(c.req.header('if-none-match'), cached.etag)) {
          return new Response(null, { status: 304, headers: baseHeaders });
        }

        const headers = { ...baseHeaders, 'Content-Type': 'application/javascript' };
        if (acceptsGzip(c.req.header('accept-encoding'))) {
          return new Response(cached.gzip, { headers: { ...headers, 'Content-Encoding': 'gzip' } });
        }
        return new Response(cached.raw, { headers });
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

function acceptsGzip(header: string | undefined): boolean {
  if (header === undefined) return false;
  return header.split(',').some((entry) => {
    const [name, ...params] = entry.split(';');
    const coding = name.trim().toLowerCase();
    if (coding !== 'gzip' && coding !== '*') return false;
    const q = params.map((p) => p.trim()).find((p) => p.toLowerCase().startsWith('q='));
    return q === undefined || parseFloat(q.slice(2)) > 0;
  });
}
