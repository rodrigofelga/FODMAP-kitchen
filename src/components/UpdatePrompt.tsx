import { useRegisterSW } from 'virtual:pwa-register/react';
import { useI18n } from '../i18n/context';

/**
 * Shows a small toast when a new version has been downloaded. The new service
 * worker only takes over when the user taps "Update", so nothing changes under
 * them mid-task. Saved data lives in IndexedDB and is untouched by updates.
 */
export function UpdatePrompt() {
  const { m } = useI18n();
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // Check hourly while the app stays open, and whenever it comes back to the foreground:
      // an installed iPhone app is usually resumed rather than reopened, and iOS pauses timers in the background.
      let last = Date.now();
      const check = () => {
        if (!navigator.onLine || Date.now() - last < 60 * 1000) return;
        last = Date.now();
        reg.update().catch(() => undefined);
      };
      setInterval(check, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
  });

  if (needRefresh) {
    return (
      <div className="update-toast" role="status">
        <span>{m.update.ready}</span>
        <span className="row">
          <button className="btn small ghost" style={{ color: 'inherit' }} onClick={() => setNeedRefresh(false)}>
            {m.update.later}
          </button>
          <button className="btn small primary" onClick={() => updateServiceWorker(true)}>
            {m.update.update}
          </button>
        </span>
      </div>
    );
  }
  // "Offline ready" is reported quietly in Settings rather than with a toast.
  return null;
}
