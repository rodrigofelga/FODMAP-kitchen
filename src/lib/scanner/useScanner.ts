import { useCallback, useEffect, useState } from 'react';
import { analyzeProduct, ENGINE_VERSION, type ProductAnalysis, type ProductVerdict } from './analyze';
import { logDb, productDb } from './productDb';
import type { LogEntry, ProductRecord } from './types';

/** Analysis always runs with the current engine, so stored products are re-evaluated after every rules update. */
export function analyse(p: ProductRecord): ProductAnalysis {
  return analyzeProduct({ ingredientsText: p.ingredientsText, name: p.name, categories: p.categories, fat100: p.fat100, complete: p.ingredientsComplete });
}

export const VERDICT_RANK: Record<ProductVerdict, number> = { eat: 0, limit: 1, check: 2, avoid: 3 };

const listeners = new Set<() => void>();
export function notifyScanner() {
  listeners.forEach((l) => l());
}

export function useSaved() {
  const [products, setProducts] = useState<ProductRecord[] | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const reload = useCallback(async () => {
    const [p, l] = await Promise.all([productDb.all().catch(() => []), logDb.all().catch(() => [])]);
    setProducts(p.sort((a, b) => b.scannedAt - a.scannedAt));
    setLog(l);
  }, []);
  useEffect(() => {
    // Initial load from IndexedDB; state is set when the read resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    listeners.add(reload);
    return () => {
      listeners.delete(reload);
    };
  }, [reload]);
  return { products, log, reload };
}

export async function saveProduct(p: ProductRecord) {
  await productDb.put({ ...p, engineVersion: ENGINE_VERSION, analyzedAt: Date.now() });
  notifyScanner();
}

export function newId(prefix: string) {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return `${prefix}${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** "en:dairy-desserts" → "dairy desserts" (OFF tags are English slugs). */
export function tagLabel(tag: string) {
  return tag.replace(/^[a-z]{2}:/, '').replace(/-/g, ' ');
}

const DRINK_TAGS = /^en:(beverages|drinks|alcoholic-beverages|waters|sodas|juices|teas|coffees|beers|wines|plant-based-milks|milks)/;
export const isDrink = (p: ProductRecord) => p.categories.some((c) => DRINK_TAGS.test(c));

/** `datetime-local` value for a timestamp, in local time. */
export function localInput(ms: number) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

