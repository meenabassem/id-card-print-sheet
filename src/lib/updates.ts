import { useEffect, useState } from 'react';

/**
 * Detecting new deploys.
 *
 * Hosting caches index.html for a few minutes, and a tab can stay open across a deploy. Either
 * way the page runs an old build whose lazily-loaded files (OpenCV, PDF/Word export) may no longer
 * exist on the server. Every build publishes `version.json`; it is fetched with caching disabled
 * and compared with the build this page is running.
 */

const CHECK_INTERVAL_MS = 15 * 60 * 1000;

/** Fired by our own code when a lazily-loaded file fails to download (e.g. OpenCV.js). */
export const STALE_ASSET_EVENT = 'app:stale-asset';

async function fetchLiveBuildId(): Promise<string | null> {
  try {
    const response = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) {
      return null;
    }
    const data: unknown = await response.json();
    if (data && typeof data === 'object' && 'buildId' in data && typeof data.buildId === 'string') {
      return data.buildId;
    }
    return null;
  } catch {
    // Offline or blocked: keep running the current build.
    return null;
  }
}

/** Returns the id of a newer deployed build, or null while this page is up to date. */
export function useNewerBuild(): string | null {
  const [newerBuild, setNewerBuild] = useState<string | null>(null);

  useEffect(() => {
    if (import.meta.env.DEV) {
      return;
    }
    let cancelled = false;
    const check = async () => {
      const live = await fetchLiveBuildId();
      if (!cancelled && live && live !== __BUILD_ID__) {
        setNewerBuild(live);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void check();
      }
    };
    // Vite fires this when a lazily-imported chunk fails to load; the import still rejects
    // normally (no preventDefault), we only use it as a hint to look for a new build.
    const onStale = () => void check();

    void check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('vite:preloadError', onStale);
    window.addEventListener(STALE_ASSET_EVENT, onStale);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('vite:preloadError', onStale);
      window.removeEventListener(STALE_ASSET_EVENT, onStale);
    };
  }, []);

  return newerBuild;
}

const reloadKey = (buildId: string) => `reloaded-for-build:${buildId}`;

/** Whether this tab already reloaded once to pick up `buildId` (avoids reload loops). */
export function alreadyReloadedFor(buildId: string): boolean {
  try {
    return sessionStorage.getItem(reloadKey(buildId)) !== null;
  } catch {
    return true;
  }
}

/** Reload the page to pick up `buildId`, remembering the attempt for this tab. */
export function reloadForBuild(buildId: string) {
  try {
    sessionStorage.setItem(reloadKey(buildId), '1');
  } catch {
    // Storage unavailable: the reload still works, we just can't guard against repeats.
  }
  window.location.reload();
}
