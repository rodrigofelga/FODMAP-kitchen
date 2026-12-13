import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/context';
import { createDetectionFilter, parseBarcode, type Gtin } from '../../lib/scanner/barcode';
import { nativeDetector, zxingHints } from '../../lib/scanner/detect';

type Status = 'starting' | 'scanning' | 'denied' | 'unsupported' | 'error';

/**
 * Live camera scanning. Uses the native BarcodeDetector where it supports
 * retail formats and ZXing (lazy-loaded) elsewhere, e.g. iPhone Safari.
 * Every camera track is stopped when the component unmounts or the page is hidden.
 */
export function BarcodeCamera({ onCode, onClose }: { onCode: (g: Gtin) => void; onClose: () => void }) {
  const { m } = useI18n();
  const t = m.scanner.camera;
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>('starting');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceIdx, setDeviceIdx] = useState(-1);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [attempt, setAttempt] = useState(0);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;
    let zxingControls: { stop: () => void } | null = null;
    const filter = createDetectionFilter(2, 4000);

    const stopAll = () => {
      stopped = true;
      window.clearTimeout(timer);
      zxingControls?.stop();
      stream?.getTracks().forEach((tr) => tr.stop());
      if (video.current) video.current.srcObject = null;
      trackRef.current = null;
    };
    const accept = (raw: string) => {
      if (stopped || !filter(raw)) return;
      const parsed = parseBarcode(raw);
      if (!parsed.ok) return;
      stopAll();
      onCodeRef.current(parsed.gtin);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setStatus('unsupported');
      try {
        const deviceId = deviceIdx >= 0 ? devices[deviceIdx]?.deviceId : undefined;
        stream = await navigator.mediaDevices.getUserMedia({
          video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (e) {
        const name = (e as DOMException)?.name;
        setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' ? 'unsupported' : 'error');
        return;
      }
      if (stopped) return stream.getTracks().forEach((tr) => tr.stop());
      const track = stream.getVideoTracks()[0];
      trackRef.current = track;
      const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
      setTorch(caps.torch ? false : null);
      if (!devices.length) {
        try {
          const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
          if (!stopped) setDevices(all);
        } catch {
          // device list is optional
        }
      }
      const v = video.current;
      if (!v) return;
      v.srcObject = stream;
      v.setAttribute('playsinline', 'true');
      try {
        await v.play();
      } catch {
        // autoplay can be refused until the stream is ready; detection still runs
      }
      setStatus('scanning');
      const native = await nativeDetector();
      if (stopped) return;
      if (native) {
        const loop = async () => {
          if (stopped) return;
          try {
            if (v.readyState >= 2) for (const r of await native.detect(v)) accept(r.rawValue);
          } catch {
            // transient decode errors are normal
          }
          if (!stopped) timer = window.setTimeout(loop, 200);
        };
        void loop();
      } else {
        try {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          if (stopped) return;
          const reader = new BrowserMultiFormatReader(await zxingHints(), { delayBetweenScanAttempts: 150 });
          zxingControls = await reader.decodeFromVideoElement(v, (res) => {
            if (res) accept(res.getText());
          });
          if (stopped) zxingControls.stop();
        } catch {
          if (!stopped) setStatus('error');
        }
      }
    })();

    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        stopAll();
        onClose();
      }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      stopAll();
    };
    // devices is read once; changing deviceIdx or attempt restarts the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceIdx, attempt]);

  const toggleTorch = async () => {
    const tr = trackRef.current;
    if (!tr || torch === null) return;
    try {
      await tr.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  };

  const message = status === 'starting' ? `${t.starting} ${t.permission}` : status === 'scanning' ? t.aim : t[status];

  return (
    <div className="scan-camera card">
      <div className="scan-video-wrap" data-status={status}>
        <video ref={video} muted playsInline aria-label={t.aim} />
        {status === 'scanning' && <div className="scan-reticle" aria-hidden="true" />}
      </div>
      <p className={status === 'scanning' || status === 'starting' ? 'small muted' : 'notice warn'} role="status" aria-live="polite">
        {message}
      </p>
      <div className="row">
        {devices.length > 1 && (
          <button className="btn small" onClick={() => setDeviceIdx((i) => (i + 1) % devices.length)}>
            {t.switch}
          </button>
        )}
        {torch !== null && (
          <button className="btn small" aria-pressed={torch} onClick={toggleTorch}>
            {torch ? t.torchOff : t.torchOn}
          </button>
        )}
        {(status === 'error' || status === 'denied') && (
          <button className="btn small" onClick={() => setAttempt((a) => a + 1)}>
            {t.retry}
          </button>
        )}
        <button className="btn small ghost" onClick={onClose}>
          {t.close}
        </button>
      </div>
    </div>
  );
}
