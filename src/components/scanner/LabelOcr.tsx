import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useI18n } from '../../i18n/context';
import { applySuggestion, canBeComplete, processOcr, reviewList, type OcrResult } from '../../lib/scanner/ocrText';

/** Longest side of the image sent to OCR. */
const MAX_SIDE = 1800;
/** Longest side of the on-screen preview. */
const PREVIEW_SIDE = 1000;
const MAX_PHOTOS = 6;
/** Smallest crop window, in percent of each side. */
const MIN_WINDOW = 10;

interface Crop {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
const NO_CROP: Crop = { top: 0, bottom: 0, left: 0, right: 0 };

interface Photo {
  id: string;
  bmp: ImageBitmap;
  rotation: number;
  crop: Crop;
  enhance: boolean;
}

/** Draws the whole photo rotated, scaled so its longest side is at most `maxSide`. */
function drawRotated(img: ImageBitmap, rotation: number, maxSide: number, canvas: HTMLCanvasElement) {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const quarter = rotation % 180 !== 0;
  canvas.width = quarter ? h : w;
  canvas.height = quarter ? w : h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/**
 * The cropped (in the rotated frame) and optionally contrast-enhanced image
 * that OCR reads: grayscale with a contrast stretch helps on glossy or
 * low-contrast packaging.
 */
function renderForOcr(p: Photo): HTMLCanvasElement {
  const cw = 1 - (p.crop.left + p.crop.right) / 100;
  const ch = 1 - (p.crop.top + p.crop.bottom) / 100;
  const full = document.createElement('canvas');
  const longest = Math.max(p.bmp.width, p.bmp.height);
  drawRotated(p.bmp, p.rotation, Math.min(longest, Math.round(MAX_SIDE / Math.max(cw, ch, 0.1)), 4000), full);
  const sx = (full.width * p.crop.left) / 100;
  const sy = (full.height * p.crop.top) / 100;
  const sw = Math.max(1, Math.round(full.width * cw));
  const sh = Math.max(1, Math.round(full.height * ch));
  const out = document.createElement('canvas');
  const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  out.width = Math.max(1, Math.round(sw * scale));
  out.height = Math.max(1, Math.round(sh * scale));
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(full, sx, sy, sw, sh, 0, 0, out.width, out.height);
  full.width = full.height = 0;
  if (p.enhance) {
    const data = ctx.getImageData(0, 0, out.width, out.height);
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
  return out;
}

type Edge = 'top' | 'bottom' | 'left' | 'right' | 'tl' | 'tr' | 'bl' | 'br';
const EDGES: Edge[] = ['top', 'bottom', 'left', 'right', 'tl', 'tr', 'bl', 'br'];

/** Moves crop edges to the pointer position, keeping a minimum window. */
function dragCrop(crop: Crop, edge: Edge, xPct: number, yPct: number): Crop {
  const c = { ...crop };
  const clamp = (v: number, max: number) => Math.round(Math.min(Math.max(v, 0), max));
  if (edge === 'top' || edge === 'tl' || edge === 'tr') c.top = clamp(yPct, 100 - c.bottom - MIN_WINDOW);
  if (edge === 'bottom' || edge === 'bl' || edge === 'br') c.bottom = clamp(100 - yPct, 100 - c.top - MIN_WINDOW);
  if (edge === 'left' || edge === 'tl' || edge === 'bl') c.left = clamp(xPct, 100 - c.right - MIN_WINDOW);
  if (edge === 'right' || edge === 'tr' || edge === 'br') c.right = clamp(100 - xPct, 100 - c.left - MIN_WINDOW);
  return c;
}

interface WordInfo {
  text: string;
  confidence: number;
}

let seq = 0;

/**
 * Ingredient-label OCR, entirely on the device (Tesseract.js, lazy-loaded,
 * English + Portuguese + French models). Supports several photos for long or
 * curved labels. The user reviews the original and cleaned text, accepts or
 * ignores suggestions, and confirms the list before anything is analysed.
 */
export function LabelOcr({ onConfirm, onCancel }: { onConfirm: (text: string, complete: boolean, labelInfo: string[]) => void; onCancel: () => void }) {
  const { m } = useI18n();
  const t = m.scanner.ocr;
  const preview = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [active, setActive] = useState(0);
  const replaceAt = useRef<number | null>(null);
  const [phase, setPhase] = useState<'pick' | 'adjust' | 'loading' | 'reading' | 'review' | 'failed'>('pick');
  const [progress, setProgress] = useState({ photo: 1, of: 1, pct: 0 });
  const [zoom, setZoom] = useState<{ url: string; level: number } | null>(null);
  const [result, setResult] = useState<OcrResult | null>(null);
  const [choice, setChoice] = useState<number | 'all'>(0);
  const [view, setView] = useState<'cleaned' | 'original'>('cleaned');
  const [text, setText] = useState('');
  const [low, setLow] = useState<string[]>([]);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState(false);

  const photo = photos[active];

  useEffect(() => {
    if (photo && preview.current && phase === 'adjust') drawRotated(photo.bmp, photo.rotation, PREVIEW_SIDE, preview.current);
  }, [photo, phase]);
  // Release image memory when the component closes.
  const photosRef = useRef<Photo[]>([]);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => photosRef.current.forEach((p) => p.bmp.close()), []);
  useEffect(
    () => () => {
      if (zoom) URL.revokeObjectURL(zoom.url);
    },
    [zoom],
  );

  const update = (patch: Partial<Photo>) => setPhotos((ps) => ps.map((p, i) => (i === active ? { ...p, ...patch } : p)));

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(false);
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      const p: Photo = { id: `p${++seq}`, bmp, rotation: 0, crop: { ...NO_CROP }, enhance: true };
      const at = replaceAt.current;
      replaceAt.current = null;
      if (at !== null && photos[at]) {
        photos[at].bmp.close();
        setPhotos(photos.map((x, i) => (i === at ? p : x)));
        setActive(at);
      } else if (photos.length < MAX_PHOTOS) {
        setPhotos([...photos, p]);
        setActive(photos.length);
      } else bmp.close();
      setPhase('adjust');
    } catch {
      setError(true);
    }
  };

  const removePhoto = (i: number) => {
    photos[i]?.bmp.close();
    const next = photos.filter((_, j) => j !== i);
    setPhotos(next);
    setActive(Math.max(0, Math.min(active, next.length - 1)));
    if (!next.length) setPhase('pick');
  };

  const startDrag = (edge: Edge) => (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    const el = frame.current;
    if (!el || !photo) return;
    const idx = active;
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = ((ev.clientX - r.left) / r.width) * 100;
      const y = ((ev.clientY - r.top) / r.height) * 100;
      setPhotos((ps) => ps.map((p, i) => (i === idx ? { ...p, crop: dragCrop(p.crop, edge, x, y) } : p)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const openZoom = () => {
    if (!photo) return;
    renderForOcr(photo).toBlob(
      (b) => {
        if (b) setZoom({ url: URL.createObjectURL(b), level: 1 });
      },
      'image/jpeg',
      0.9,
    );
  };

  const read = async () => {
    if (!photos.length) return;
    setPhase('loading');
    setProgress({ photo: 1, of: photos.length, pct: 0 });
    type OcrWorker = { recognize: (c: HTMLCanvasElement, o?: object, out?: object) => Promise<{ data: { text: string; blocks?: unknown } }>; terminate: () => Promise<unknown> };
    const box: { worker: OcrWorker | null; current: number } = { worker: null, current: 1 };
    try {
      const { createWorker } = await import('tesseract.js');
      box.worker = (await createWorker(['eng', 'por', 'fra'], 1, {
        logger: (msg: { status: string; progress: number }) => {
          if (msg.status === 'recognizing text') {
            setPhase('reading');
            setProgress({ photo: box.current, of: photos.length, pct: Math.round(msg.progress * 100) });
          }
        },
      })) as unknown as OcrWorker;
      const texts: string[] = [];
      const words: WordInfo[] = [];
      for (let i = 0; i < photos.length; i++) {
        box.current = i + 1;
        const canvas = renderForOcr(photos[i]);
        const { data } = await box.worker.recognize(canvas, {}, { text: true, blocks: true });
        canvas.width = canvas.height = 0;
        const walk = (n: unknown) => {
          if (!n || typeof n !== 'object') return;
          const o = n as Record<string, unknown>;
          if (typeof o.text === 'string' && typeof o.confidence === 'number' && !('lines' in o) && !('paragraphs' in o) && !('words' in o)) words.push({ text: o.text, confidence: o.confidence });
          for (const k of ['paragraphs', 'lines', 'words']) if (Array.isArray(o[k])) (o[k] as unknown[]).forEach(walk);
        };
        if (Array.isArray(data.blocks)) data.blocks.forEach(walk);
        texts.push(data.text.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim());
      }
      if (!texts.some(Boolean)) throw new Error('empty');
      const r = processOcr(texts.join('\n'), texts.length > 1 ? texts : undefined);
      setResult(r);
      setChoice(0);
      setView('cleaned');
      setText(r.sections[0]?.text ?? '');
      setComplete(false);
      setLow([...new Set(words.filter((w) => w.confidence < 60 && /[a-zà-ÿ]{3}/i.test(w.text)).map((w) => w.text))].slice(0, 30));
      setPhase('review');
    } catch {
      setPhase('failed');
    } finally {
      await box.worker?.terminate().catch(() => undefined);
    }
  };

  const chooseSection = (c: number | 'all') => {
    if (!result) return;
    setChoice(c);
    setText(c === 'all' ? result.sections.map((s) => s.text).join(', ') : (result.sections[c]?.text ?? ''));
  };

  const headingFound = !!result?.sections.length && (choice === 'all' ? result.sections.every((s) => s.heading !== 'none') : result.sections[choice]?.heading !== 'none');
  const suspects = useMemo(() => (phase === 'review' ? reviewList(text) : []), [phase, text]);
  const allowComplete = phase === 'review' && canBeComplete(text, headingFound);
  const sectionWarn = !!result && result.sections.length > 1 && Math.max(...result.sections.map((s) => s.items)) - Math.min(...result.sections.map((s) => s.items)) > 2;
  const chosen = result && choice !== 'all' ? result.sections[choice] : undefined;

  const filePick = (label: string, primary: boolean, capture: boolean, replace: number | null) => (
    <label className={`btn${primary ? ' primary' : ''}`}>
      {label}
      <input
        type="file"
        accept="image/*"
        {...(capture ? { capture: 'environment' as const } : {})}
        className="sr-only"
        onClick={() => {
          replaceAt.current = replace;
        }}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </label>
  );

  return (
    <section className="card scan-ocr" aria-labelledby="ocr-title">
      <h2 id="ocr-title">{t.title}</h2>
      <p className="small muted">{t.privacy}</p>
      {(phase === 'pick' || phase === 'failed') && (
        <>
          {(phase === 'failed' || error) && (
            <p className="notice warn" role="alert">
              {t.failed}
            </p>
          )}
          <details className="ocr-tips" open>
            <summary>{t.tipsTitle}</summary>
            <ul className="small">
              {t.tips.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </details>
          <div className="row">
            {filePick(t.take, true, true, null)}
            {filePick(t.upload, false, false, null)}
            {photos.length > 0 && (
              <button className="btn" onClick={() => setPhase('adjust')}>
                {t.backToPhotos}
              </button>
            )}
            <button className="btn ghost" onClick={onCancel}>
              {m.scanner.act.cancel}
            </button>
          </div>
        </>
      )}

      {photo && phase === 'adjust' && (
        <>
          <div className="ocr-thumbs" role="tablist" aria-label={t.photos}>
            {photos.map((p, i) => (
              <button key={p.id} role="tab" aria-selected={i === active} className={`btn small${i === active ? ' primary' : ''}`} onClick={() => setActive(i)}>
                {t.photoN(i + 1)}
              </button>
            ))}
          </div>
          <p className="small muted">{t.cropHint}</p>
          <div className="ocr-frame" ref={frame}>
            <canvas ref={preview} className="ocr-preview" aria-label={t.cropTitle} />
            <div className="ocr-shade" style={{ top: 0, left: 0, right: 0, height: `${photo.crop.top}%` }} />
            <div className="ocr-shade" style={{ bottom: 0, left: 0, right: 0, height: `${photo.crop.bottom}%` }} />
            <div className="ocr-shade" style={{ top: `${photo.crop.top}%`, bottom: `${photo.crop.bottom}%`, left: 0, width: `${photo.crop.left}%` }} />
            <div className="ocr-shade" style={{ top: `${photo.crop.top}%`, bottom: `${photo.crop.bottom}%`, right: 0, width: `${photo.crop.right}%` }} />
            <div className="ocr-window" style={{ top: `${photo.crop.top}%`, bottom: `${photo.crop.bottom}%`, left: `${photo.crop.left}%`, right: `${photo.crop.right}%` }}>
              {EDGES.map((edge) => (
                <span key={edge} className={`ocr-handle ${edge}`} onPointerDown={startDrag(edge)} aria-hidden="true" />
              ))}
            </div>
          </div>
          <details className="ocr-crop">
            <summary className="small">{t.cropTitle}</summary>
            {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
              <label key={side} className="small">
                {t[`crop${side[0].toUpperCase()}${side.slice(1)}` as 'cropTop']}
                <input
                  type="range"
                  min={0}
                  max={90}
                  value={photo.crop[side]}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;
                    update({ crop: { ...photo.crop, [side]: Math.min(v, 100 - photo.crop[opposite[side]] - MIN_WINDOW) } });
                  }}
                />
              </label>
            ))}
          </details>
          <div className="row">
            <button className="btn small" onClick={() => update({ rotation: (photo.rotation + 90) % 360, crop: { ...NO_CROP } })}>
              {t.rotate}
            </button>
            <button className="btn small" onClick={() => update({ crop: { ...NO_CROP } })}>
              {t.resetCrop}
            </button>
            <button className="btn small" onClick={openZoom}>
              {t.zoom}
            </button>
            <label className="small">
              <input type="checkbox" checked={photo.enhance} onChange={(e) => update({ enhance: e.target.checked })} /> {t.enhance}
            </label>
          </div>
          <div className="row">
            {filePick(t.replace, false, true, active)}
            <button className="btn small ghost" onClick={() => removePhoto(active)}>
              {t.removePhoto}
            </button>
            {photos.length < MAX_PHOTOS && filePick(t.addPhoto, false, true, null)}
          </div>
          <p className="small muted">{t.multiHint}</p>
          <div className="row">
            <button className="btn primary" onClick={() => void read()}>
              {photos.length > 1 ? t.readAll(photos.length) : t.read}
            </button>
            <button className="btn ghost" onClick={onCancel}>
              {m.scanner.act.cancel}
            </button>
          </div>
        </>
      )}

      {zoom && (
        <div className="ocr-zoom" role="dialog" aria-modal="true" aria-label={t.zoom}>
          <div className="row">
            <button className="btn small" onClick={() => setZoom({ ...zoom, level: Math.max(1, zoom.level - 0.5) })} aria-label={t.zoomOut}>
              −
            </button>
            <span className="small">{Math.round(zoom.level * 100)}%</span>
            <button className="btn small" onClick={() => setZoom({ ...zoom, level: Math.min(4, zoom.level + 0.5) })} aria-label={t.zoomIn}>
              +
            </button>
            <button className="btn small primary" onClick={() => setZoom(null)}>
              {t.closeZoom}
            </button>
          </div>
          <div className="ocr-zoom-body">
            <img src={zoom.url} alt={t.zoom} style={{ width: `${zoom.level * 100}%` }} />
          </div>
        </div>
      )}

      {(phase === 'loading' || phase === 'reading') && (
        <div role="status" aria-live="polite">
          <p className="small">{phase === 'loading' ? t.loading : progress.of > 1 ? t.readingN(progress.photo, progress.of, progress.pct) : t.reading(progress.pct)}</p>
          <progress max={100} value={phase === 'reading' ? progress.pct : undefined} />
        </div>
      )}

      {phase === 'review' && result && (
        <>
          <p className="notice info">{t.review}</p>
          {!result.sections.length && <p className="notice warn">{t.noList}</p>}
          {result.sections.length > 1 && (
            <fieldset className="ocr-sections">
              <legend className="small">{t.sectionsTitle}</legend>
              {result.sections.map((s, i) => (
                <label key={i} className="small">
                  <input type="radio" name="ocr-section" checked={choice === i} onChange={() => chooseSection(i)} /> {t.sectionLabel(t.langs[s.lang], s.items)}
                </label>
              ))}
              <label className="small">
                <input type="radio" name="ocr-section" checked={choice === 'all'} onChange={() => chooseSection('all')} /> {t.sectionAll}
              </label>
              {sectionWarn && <p className="small notice warn">{t.sectionsDiffer}</p>}
            </fieldset>
          )}
          {chosen?.boundaryUncertain && <p className="small notice warn">{t.boundary}</p>}
          {result.sections.length > 0 && !headingFound && <p className="small notice warn">{t.noHeading}</p>}
          {(chosen?.bracketFixed || (choice === 'all' && result.sections.some((s) => s.bracketFixed))) && <p className="small notice warn">{t.bracketFixed}</p>}
          {result.possibleOverlap && <p className="small notice warn">{t.possibleOverlap}</p>}

          <div className="row" role="group" aria-label={t.viewLabel}>
            <button className={`btn small${view === 'cleaned' ? ' primary' : ''}`} aria-pressed={view === 'cleaned'} onClick={() => setView('cleaned')}>
              {t.viewCleaned}
            </button>
            <button className={`btn small${view === 'original' ? ' primary' : ''}`} aria-pressed={view === 'original'} onClick={() => setView('original')}>
              {t.viewOriginal}
            </button>
          </div>
          {view === 'original' ? (
            <div className="field">
              <label htmlFor="ocr-original">{t.originalLabel}</label>
              <textarea id="ocr-original" rows={10} readOnly value={result.original} />
            </div>
          ) : (
            <div className="field">
              <label htmlFor="ocr-text">{t.textLabel}</label>
              <textarea id="ocr-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          )}

          {suspects.length > 0 && (
            <div className="small ocr-suspects">
              <p>{t.suspectsTitle}</p>
              <ul>
                {suspects.map((s) => (
                  <li key={`${s.kind}:${s.text}`}>
                    <mark className="ocr-low">{s.text}</mark>{' '}
                    {s.kind === 'truncated' ? (
                      <>
                        {t.truncated(s.suggestion ?? '')}{' '}
                        <button className="btn small" onClick={() => setText(applySuggestion(text, s))}>
                          {t.useSuggestion}
                        </button>
                      </>
                    ) : (
                      t.unrecognised
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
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

          {result.declarations.length > 0 && (
            <div className="small">
              <p>
                <strong>{t.declarationsTitle}</strong> {t.declarationsHint}
              </p>
              <ul>
                {result.declarations.map((d, i) => (
                  <li key={i}>
                    <span className="badge">{t.declKinds[d.kind]}</span> {d.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.removed.length > 0 && (
            <details className="small">
              <summary>{t.removedTitle(result.removed.length)}</summary>
              <p className="muted">{t.removedHint}</p>
              <ul>
                {result.removed.map((r, i) => (
                  <li key={i}>
                    <span className="muted">{t.reasons[r.reason]}:</span> {r.text}{' '}
                    <button className="btn small ghost" onClick={() => setText(text ? `${text}, ${r.text}` : r.text)}>
                      {t.addBack}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <label className="small">
            <input type="checkbox" disabled={!allowComplete} checked={complete && allowComplete} onChange={(e) => setComplete(e.target.checked)} /> {m.scanner.manual.complete}
          </label>
          <p className="small muted">{allowComplete ? m.scanner.manual.completeHint : t.cannotComplete}</p>
          <div className="row">
            <button className="btn primary" disabled={!text.trim()} onClick={() => onConfirm(text.trim(), complete && allowComplete, result.declarations.map((d) => d.text))}>
              {m.scanner.manual.analyse}
            </button>
            <button className="btn" onClick={() => setPhase('adjust')}>
              {t.backToPhotos}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
