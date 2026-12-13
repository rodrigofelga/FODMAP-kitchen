import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/context';

const MAX_SIDE = 1800;

interface Crop {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Draws the photo rotated and cropped, scaled to at most MAX_SIDE px, and
 * optionally converted to grayscale with a contrast stretch (helps OCR on
 * glossy or low-contrast packaging).
 */
function render(img: ImageBitmap, rotation: number, crop: Crop, enhance: boolean, canvas: HTMLCanvasElement) {
  const sw = img.width * (1 - (crop.left + crop.right) / 100);
  const sh = img.height * (1 - (crop.top + crop.bottom) / 100);
  const sx = (img.width * crop.left) / 100;
  const sy = (img.height * crop.top) / 100;
  const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const quarter = rotation % 180 !== 0;
  canvas.width = quarter ? h : w;
  canvas.height = quarter ? w : h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  ctx.restore();
  if (!enhance) return;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < px.length; i += 4) {
    const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    px[i] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < px.length; i += 4) {
    const v = ((px[i] - min) * 255) / range;
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(data, 0, 0);
}

interface WordInfo {
  text: string;
  confidence: number;
}

/**
 * Ingredient-label OCR, entirely on the device (Tesseract.js, lazy-loaded,
 * English + Portuguese + French models). The user must confirm the text
 * before anything is analysed.
 */
export function LabelOcr({ onConfirm, onCancel }: { onConfirm: (text: string, complete: boolean) => void; onCancel: () => void }) {
  const { m } = useI18n();
  const t = m.scanner.ocr;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [rotation, setRotation] = useState(0);
  const [crop, setCrop] = useState<Crop>({ top: 0, bottom: 0, left: 0, right: 0 });
  const [enhance, setEnhance] = useState(true);
  const [phase, setPhase] = useState<'pick' | 'adjust' | 'loading' | 'reading' | 'review' | 'failed'>('pick');
  const [progress, setProgress] = useState(0);
  const [text, setText] = useState('');
  const [low, setLow] = useState<string[]>([]);
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    if (img && canvas.current) render(img, rotation, crop, enhance, canvas.current);
  }, [img, rotation, crop, enhance]);
  useEffect(() => () => img?.close(), [img]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      setImg(bmp);
      setRotation(0);
      setCrop({ top: 0, bottom: 0, left: 0, right: 0 });
      setPhase('adjust');
    } catch {
      setPhase('failed');
    }
  };

  const read = async () => {
    if (!canvas.current) return;
    setPhase('loading');
    setProgress(0);
    type OcrWorker = { recognize: (c: HTMLCanvasElement, o?: object, out?: object) => Promise<{ data: { text: string; blocks?: unknown } }>; terminate: () => Promise<unknown> };
    const box: { worker: OcrWorker | null } = { worker: null };
    try {
      const { createWorker } = await import('tesseract.js');
      box.worker = (await createWorker(['eng', 'por', 'fra'], 1, {
        logger: (msg: { status: string; progress: number }) => {
          if (msg.status === 'recognizing text') {
            setPhase('reading');
            setProgress(Math.round(msg.progress * 100));
          }
        },
      })) as unknown as OcrWorker;
      const { data } = await box.worker.recognize(canvas.current, {}, { text: true, blocks: true });
      const words: WordInfo[] = [];
      const walk = (n: unknown) => {
        if (!n || typeof n !== 'object') return;
        const o = n as Record<string, unknown>;
        if (typeof o.text === 'string' && typeof o.confidence === 'number' && !('lines' in o) && !('paragraphs' in o) && !('words' in o)) words.push({ text: o.text, confidence: o.confidence });
        for (const k of ['paragraphs', 'lines', 'words']) if (Array.isArray(o[k])) (o[k] as unknown[]).forEach(walk);
      };
      if (Array.isArray(data.blocks)) data.blocks.forEach(walk);
      const cleaned = data.text.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
      if (!cleaned) throw new Error('empty');
      setText(cleaned);
      setLow([...new Set(words.filter((w) => w.confidence < 60 && /[a-zà-ÿ]{3}/i.test(w.text)).map((w) => w.text))].slice(0, 30));
      setPhase('review');
    } catch {
      setPhase('failed');
    } finally {
      await box.worker?.terminate().catch(() => undefined);
    }
  };

  const fileInputs = (
    <div className="row">
      <label className="btn primary">
        {t.take}
        <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <label className="btn">
        {t.upload}
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <button className="btn ghost" onClick={onCancel}>
        {m.scanner.act.cancel}
      </button>
    </div>
  );

  return (
    <section className="card scan-ocr" aria-labelledby="ocr-title">
      <h2 id="ocr-title">{t.title}</h2>
      <p className="small muted">{t.privacy}</p>
      {(phase === 'pick' || phase === 'failed') && (
        <>
          {phase === 'failed' && (
            <p className="notice warn" role="alert">
              {t.failed}
            </p>
          )}
          {fileInputs}
        </>
      )}
      {img && (phase === 'adjust' || phase === 'loading' || phase === 'reading') && (
        <>
          <canvas ref={canvas} className="ocr-preview" aria-label={t.cropTitle} />
          {phase === 'adjust' && (
            <>
              <fieldset className="ocr-crop">
                <legend className="small">{t.cropTitle}</legend>
                {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                  <label key={side} className="small">
                    {t[`crop${side[0].toUpperCase()}${side.slice(1)}` as 'cropTop']}
                    <input type="range" min={0} max={45} value={crop[side]} onChange={(e) => setCrop({ ...crop, [side]: Number(e.target.value) })} />
                  </label>
                ))}
              </fieldset>
              <div className="row">
                <button className="btn small" onClick={() => setRotation((r) => (r + 90) % 360)}>
                  {t.rotate}
                </button>
                <label className="small">
                  <input type="checkbox" checked={enhance} onChange={(e) => setEnhance(e.target.checked)} /> {t.enhance}
                </label>
              </div>
              <div className="row">
                <button className="btn primary" onClick={read}>
                  {t.read}
                </button>
                <button className="btn" onClick={() => setPhase('pick')}>
                  {t.retake}
                </button>
              </div>
            </>
          )}
          {(phase === 'loading' || phase === 'reading') && (
            <div role="status" aria-live="polite">
              <p className="small">{phase === 'loading' ? t.loading : t.reading(progress)}</p>
              <progress max={100} value={phase === 'reading' ? progress : undefined} />
            </div>
          )}
        </>
      )}
      {phase === 'review' && (
        <>
          <p className="notice info">{t.review}</p>
          {low.length > 0 && (
            <p className="small">
              {t.lowConfidence}{' '}
              {low.map((w) => (
                <mark key={w} className="ocr-low">
                  {w}
                </mark>
              ))}
            </p>
          )}
          <div className="field">
            <label htmlFor="ocr-text">{t.textLabel}</label>
            <textarea id="ocr-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <label className="small">
            <input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} /> {m.scanner.manual.complete}
          </label>
          <p className="small muted">{m.scanner.manual.completeHint}</p>
          <div className="row">
            <button className="btn primary" disabled={!text.trim()} onClick={() => onConfirm(text.trim(), complete)}>
              {m.scanner.manual.analyse}
            </button>
            <button className="btn" onClick={() => setPhase('pick')}>
              {t.retake}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
