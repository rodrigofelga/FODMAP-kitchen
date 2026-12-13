/**
 * Retail barcode (GTIN) validation and normalisation.
 *
 * Supported: EAN-13, UPC-A (12), EAN-8, GTIN-14, and UPC-E (8 digits starting
 * with 0 or 1, expanded to UPC-A). Codes are kept as strings so leading zeros
 * survive. Every equivalent representation (UPC-A, EAN-13 with a leading 0,
 * GTIN-14 with leading zeros) normalises to the same 13-digit key when possible.
 * The prefix is never used to infer a country of origin or a market.
 */

export type BarcodeFormat = 'EAN-13' | 'UPC-A' | 'EAN-8' | 'UPC-E' | 'GTIN-14';

export interface Gtin {
  /** Digits exactly as scanned or typed (spaces/dashes removed). */
  raw: string;
  /** Canonical key: 13 digits when the code fits, else 14 (GTIN-14) or 8 (EAN-8). */
  key: string;
  format: BarcodeFormat;
}

export type BarcodeError = 'empty' | 'not_digits' | 'length' | 'check_digit';

/** GS1 mod-10 check: weights 3,1,3,1… from the right, excluding the check digit. */
export function checkDigit(body: string): number {
  let sum = 0;
  for (let i = body.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += Number(body[i]) * w;
  return (10 - (sum % 10)) % 10;
}

export function validCheckDigit(code: string): boolean {
  return /^\d+$/.test(code) && code.length >= 8 && checkDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

/** Expands an 8-digit UPC-E (number system 0 or 1) to its 12-digit UPC-A. */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const ns = code[0];
  const d = code.slice(1, 7);
  const check = code[7];
  const last = d[5];
  let body: string;
  if (last <= '2') body = `${d[0]}${d[1]}${last}0000${d[2]}${d[3]}${d[4]}`;
  else if (last === '3') body = `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`;
  else if (last === '4') body = `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`;
  else body = `${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}0000${last}`;
  const upcA = `${ns}${body}${check}`;
  return validCheckDigit(upcA) ? upcA : null;
}

export function parseBarcode(input: string): { ok: true; gtin: Gtin } | { ok: false; error: BarcodeError } {
  const raw = input.replace(/[\s-]/g, '');
  if (!raw) return { ok: false, error: 'empty' };
  if (!/^\d+$/.test(raw)) return { ok: false, error: 'not_digits' };
  if (raw.length === 8) {
    // EAN-8 first; a UPC-E that is not a valid EAN-8 is expanded.
    if (validCheckDigit(raw)) return { ok: true, gtin: { raw, key: raw, format: 'EAN-8' } };
    const upcA = expandUpcE(raw);
    if (upcA) return { ok: true, gtin: { raw, key: `0${upcA}`, format: 'UPC-E' } };
    return { ok: false, error: 'check_digit' };
  }
  if (![12, 13, 14].includes(raw.length)) return { ok: false, error: 'length' };
  if (!validCheckDigit(raw)) return { ok: false, error: 'check_digit' };
  if (raw.length === 12) return { ok: true, gtin: { raw, key: `0${raw}`, format: 'UPC-A' } };
  if (raw.length === 13) return { ok: true, gtin: { raw, key: raw, format: 'EAN-13' } };
  // GTIN-14 with a leading 0 is the same item as the EAN-13 inside it.
  return { ok: true, gtin: { raw, key: raw.startsWith('0') ? raw.slice(1) : raw, format: 'GTIN-14' } };
}

/** Forms to try with providers, most likely first (Open Food Facts stores 13 digits, or 8 for EAN-8). */
export function lookupCodes(g: Gtin): string[] {
  const out = [g.key];
  if (g.key.length === 13 && g.key.startsWith('0')) out.push(g.key.slice(1)); // UPC-A form
  if (!out.includes(g.raw)) out.push(g.raw);
  return out;
}

/**
 * Debounces repeated camera detections: a code is accepted only after it is
 * seen `confirm` times in a row, and the same code is not accepted again
 * within `cooldownMs`.
 */
export function createDetectionFilter(confirm = 2, cooldownMs = 4000) {
  let last = '';
  let streak = 0;
  const accepted = new Map<string, number>();
  return (code: string, now = Date.now()): boolean => {
    if (code === last) streak++;
    else {
      last = code;
      streak = 1;
    }
    if (streak < confirm) return false;
    const prev = accepted.get(code);
    if (prev !== undefined && now - prev < cooldownMs) return false;
    accepted.set(code, now);
    return true;
  };
}
