/** Barcode decoding helpers shared by the live camera and photo upload. */
interface Detector {
  detect(source: CanvasImageSource | ImageBitmap): Promise<{ rawValue: string }[]>;
}
type DetectorCtor = { new (opts: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf'];

/** Native BarcodeDetector when it supports retail formats (Chrome on Android, some desktops). */
export async function nativeDetector(): Promise<Detector | null> {
  const Ctor = (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    const supported = await Ctor.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    return formats.includes('ean_13') ? new Ctor({ formats }) : null;
  } catch {
    return null;
  }
}

export async function zxingHints() {
  const lib = await import('@zxing/library');
  const hints = new Map();
  hints.set(lib.DecodeHintType.POSSIBLE_FORMATS, [lib.BarcodeFormat.EAN_13, lib.BarcodeFormat.EAN_8, lib.BarcodeFormat.UPC_A, lib.BarcodeFormat.UPC_E, lib.BarcodeFormat.ITF]);
  return hints;
}

/** Reads a barcode from a still image (upload). Returns the raw digits or null. */
export async function decodeImage(file: Blob): Promise<string | null> {
  const native = await nativeDetector();
  if (native) {
    try {
      const bmp = await createImageBitmap(file);
      const found = await native.detect(bmp);
      bmp.close();
      if (found[0]?.rawValue) return found[0].rawValue;
    } catch {
      // fall through to ZXing
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const { BrowserMultiFormatReader } = await import('@zxing/browser');
    const reader = new BrowserMultiFormatReader(await zxingHints());
    const res = await reader.decodeFromImageUrl(url);
    return res.getText();
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

