import { useEffect, useState } from 'react';
import { useStorageBlocked } from '../store/idb';

declare const __BUILD__: string | undefined;

/** How often an open tab asks the server which version is live (it also asks when you come back to the tab). */
const CHECK_MS = 30 * 60_000;

/** True once the server is running a newer build than this tab loaded. */
function useNewVersion(hasServer: boolean): boolean {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const mine = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
    if (!hasServer || mine === 'dev' || stale) return;
    let last = 0;
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return;
      last = Date.now();
      try {
        const h = (await (await fetch('/api/health', { cache: 'no-store' })).json()) as { build?: string };
        if (h.build && h.build !== 'dev' && h.build !== mine) setStale(true);
      } catch {
        /* offline: ask again later */
      }
    };
    const timer = setInterval(() => void check(), CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [hasServer, stale]);
  return stale;
}

/** Thin bars under the top bar for things the person should know about this tab. */
export function Notices({ hasServer, signedIn }: { hasServer: boolean; signedIn: boolean }) {
  const blocked = useStorageBlocked();
  const stale = useNewVersion(hasServer);
  const [later, setLater] = useState(false);
  if (!blocked && !(stale && !later)) return null;
  return (
    <div className="notices" role="status">
      {blocked && (
        <div className="notice is-warn">
          <strong>This browser is blocking storage on this device.</strong>{' '}
          {signedIn ? 'Your docs are saved on the server, but nothing is kept on this computer: settings and offline work are lost when the tab closes.' : 'Nothing you type here will be kept after this tab closes.'}{' '}
          Leave private browsing, or allow site data for this site, then reload.
        </div>
      )}
      {stale && !later && (
        <div className="notice">
          <span>A new version of ParliPrepRoom is ready.</span>
          <button type="button" className="btn primary small" onClick={() => location.reload()}>
            Reload
          </button>
          <button type="button" className="btn ghost small" onClick={() => setLater(true)} title="Keep working; reload when you are between rounds">
            Later
          </button>
        </div>
      )}
    </div>
  );
}
