import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { installDom } from '../helpers/dom';
import { WIDGET_PACKAGE_VERSION } from '../../api/config-url';
import type * as FabricLoader from '../../annotate/fabric-loader';

type LoaderModule = typeof FabricLoader;

let restoreDom: (() => void) | null = null;
let isolation = 0;

// Fresh module instance per test: the loader caches its pending script at module level.
async function importLoader(): Promise<LoaderModule> {
  isolation += 1;
  return import(`../../annotate/fabric-loader?isolation=${isolation}`);
}

function injectedScripts(): HTMLScriptElement[] {
  return Array.from(document.head.querySelectorAll('script'));
}

const SRC = 'https://bugs.example.com/widget-annotate.js?v=1';

beforeEach(() => {
  restoreDom = installDom();
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).BugPinFabric;
  restoreDom?.();
  restoreDom = null;
});

describe('fabricScriptUrl', () => {
  it('points at the server root and pins the widget version', async () => {
    const { fabricScriptUrl } = await importLoader();

    expect(fabricScriptUrl('https://bugs.example.com')).toBe(
      `https://bugs.example.com/widget-annotate.js?v=${encodeURIComponent(WIDGET_PACKAGE_VERSION)}`
    );
    expect(fabricScriptUrl('http://localhost:7300/ignored/path')).toStartWith(
      'http://localhost:7300/widget-annotate.js?v='
    );
  });
});

describe('loadFabricScript', () => {
  it('injects one script for concurrent calls and resolves the BugPinFabric global', async () => {
    const { loadFabricScript } = await importLoader();
    const fabric = { Canvas: class {} };

    const first = loadFabricScript(SRC, 'nonce-123');
    const second = loadFabricScript(SRC, 'nonce-123');

    const scripts = injectedScripts();
    expect(scripts).toHaveLength(1);
    expect(scripts[0].src).toBe(SRC);
    expect(scripts[0].async).toBe(true);
    expect(scripts[0].nonce).toBe('nonce-123');

    (window as unknown as Record<string, unknown>).BugPinFabric = fabric;
    scripts[0].dispatchEvent(new window.Event('load'));

    expect(await first).toBe(fabric as never);
    expect(await second).toBe(fabric as never);
    // Cached: no further script after success.
    expect(await loadFabricScript(SRC)).toBe(fabric as never);
    expect(injectedScripts()).toHaveLength(1);
  });

  it('rejects when the script loads but does not define the global', async () => {
    const { loadFabricScript } = await importLoader();

    const pending = loadFabricScript(SRC);
    injectedScripts()[0].dispatchEvent(new window.Event('load'));

    await expect(pending).rejects.toThrow('did not define BugPinFabric');
  });

  it('removes a failed script and retries on the next call', async () => {
    const { loadFabricScript } = await importLoader();

    const failed = loadFabricScript(SRC);
    injectedScripts()[0].dispatchEvent(new window.Event('error'));
    await expect(failed).rejects.toThrow(`Failed to load ${SRC}`);
    expect(injectedScripts()).toHaveLength(0);

    const retried = loadFabricScript(SRC);
    expect(injectedScripts()).toHaveLength(1);
    (window as unknown as Record<string, unknown>).BugPinFabric = { retried: true };
    injectedScripts()[0].dispatchEvent(new window.Event('load'));

    expect(await retried).toEqual({ retried: true } as never);
  });
});
