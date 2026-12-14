import { useState } from 'react';
import { useI18n } from '../i18n/context';

type State = 'idle' | 'checking' | 'latest' | 'downloading' | 'waiting' | 'offline' | 'unavailable';

/**
 * "Check for updates" in Settings. A version found here installs the same way as from the update
 * notice: the waiting service worker takes over and the page reloads. Saved data (IndexedDB) is untouched.
 */
export function UpdateCheck() {
  const { m } = useI18n();
  const [state, setState] = useState<State>('idle');
  const [reg, setReg] = useState<ServiceWorkerRegistration | null>(null);

  const check = async () => {
    if (!navigator.onLine) return setState('offline');
    const r = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration().catch(() => undefined) : undefined;
    if (!r) return setState('unavailable');
    setReg(r);
    if (r.waiting) return setState('waiting');
    setState('checking');
    try {
      await r.update();
    } catch {
      return setState('offline');
    }
    setState(r.waiting ? 'waiting' : r.installing ? 'downloading' : 'latest');
    // A version that finishes downloading while the message is shown can be installed from here too.
    r.installing?.addEventListener('statechange', () => {
      if (r.waiting) setState('waiting');
    });
  };

  const install = () => {
    if (!reg?.waiting) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  };

  const message = state === 'idle' || state === 'checking' ? null : m.update[state];
  return (
    <p className="small muted row" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      {state === 'waiting' ? (
        <button className="btn small primary" onClick={install}>
          {m.update.update}
        </button>
      ) : (
        <button className="btn small ghost" onClick={check} disabled={state === 'checking'}>
          {state === 'checking' ? m.update.checking : m.update.check}
        </button>
      )}
      {message && <span role="status">{message}</span>}
    </p>
  );
}
