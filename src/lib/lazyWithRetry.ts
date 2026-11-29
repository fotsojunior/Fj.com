import { lazy, type ComponentType } from 'react';

const RELOAD_GUARD_KEY = 'fj_chunk_reload_at';

function isChunkLoadFailure(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk') ||
    msg.includes('unable to preload css')
  );
}

/**
 * Wraps React.lazy with transient network retries and a safe one-time
 * page reload when a new deployment invalidates cached JS chunks.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstErr) {
      if (typeof window === 'undefined' || !isChunkLoadFailure(firstErr)) {
        throw firstErr;
      }

      // Brief retry in case of momentary mobile network blip
      await new Promise((r) => window.setTimeout(r, 450));
      try {
        return await importer();
      } catch (secondErr) {
        if (isChunkLoadFailure(secondErr)) {
          try {
            const lastReload = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
            if (!lastReload || Date.now() - lastReload > 15_000) {
              window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
              window.location.reload();
              return new Promise<{ default: T }>(() => {});
            }
          } catch {
            // ignore sessionStorage failure
          }
        }
        throw secondErr;
      }
    }
  });
}
