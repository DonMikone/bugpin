import type * as Fabric from 'fabric';
import { WIDGET_PACKAGE_VERSION } from '../api/config-url.js';

export type FabricModule = typeof Fabric;

/** Global assigned by the `widget-annotate.js` IIFE bundle (vite.config.ts, mode `annotate`). */
export const FABRIC_GLOBAL_NAME = 'BugPinFabric';

// Captured while widget.js executes synchronously, so the injected script passes nonce-based CSPs.
const widgetScript =
  typeof document === 'undefined' ? null : (document.currentScript as HTMLScriptElement | null);
const widgetScriptNonce = widgetScript?.nonce ?? '';

let pendingScript: Promise<FabricModule> | null = null;

export function fabricScriptUrl(serverUrl: string): string {
  const url = new URL('/widget-annotate.js', serverUrl);
  // Pins the bundle to this widget release across the 1-day HTTP cache.
  url.searchParams.set('v', WIDGET_PACKAGE_VERSION);
  return url.href;
}

/** Injects the fabric IIFE bundle once; a failed load is forgotten so the next call retries. */
export function loadFabricScript(src: string, nonce = widgetScriptNonce): Promise<FabricModule> {
  pendingScript ??= new Promise<FabricModule>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    if (nonce) script.nonce = nonce;
    script.onload = () => {
      const fabric = (window as unknown as Record<string, FabricModule | undefined>)[
        FABRIC_GLOBAL_NAME
      ];
      if (fabric) resolve(fabric);
      else reject(new Error(`${src} did not define ${FABRIC_GLOBAL_NAME}`));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    pendingScript = null;
    throw error;
  });
  return pendingScript;
}

/**
 * The IIFE build (widget.js) cannot code-split, so it fetches fabric as a separate script from
 * the BugPin server. ESM/CJS builds leave the split to the consumer's bundler.
 */
export function loadFabric(serverUrl: string): Promise<FabricModule> {
  return typeof __BUGPIN_IIFE__ !== 'undefined' && __BUGPIN_IIFE__
    ? loadFabricScript(fabricScriptUrl(serverUrl))
    : import('fabric');
}
