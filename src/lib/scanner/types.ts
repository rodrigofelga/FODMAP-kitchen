import type { BarcodeFormat } from './barcode';

export type ProviderId = 'off' | 'upcitemdb' | 'cosmos' | 'user';
export type IngredientsSource = 'provider' | 'ocr' | 'manual' | 'none';

/** A product as stored on this device. Provider provenance is kept per field group. */
export interface ProductRecord {
  /** `gtin:<13/14/8-digit key>` or `manual:<random>` for products entered without a barcode. */
  id: string;
  barcode?: string;
  barcodeKey?: string;
  barcodeFormat?: BarcodeFormat;
  name: string;
  brand?: string;
  categories: string[];
  quantity?: string;
  servingSize?: string;
  /** Ingredient text the analysis uses (the user's correction when there is one). */
  ingredientsText: string;
  /** Ingredient text exactly as the provider returned it. */
  providerIngredients?: string;
  ingredientsLang?: string;
  ingredientsSource: IngredientsSource;
  /** False when the provider flags the list as incomplete or the user marked it partial. */
  ingredientsComplete: boolean;
  fat100?: number;
  imageUrl?: string;
  labels: string[];
  provider: ProviderId;
  sourceUrl?: string;
  /** Provider's own last-modified time (ms), when given. */
  providerModified?: number;
  retrievedAt: number;
  analyzedAt: number;
  engineVersion: string;
  favourite: boolean;
  inHistory: boolean;
  scannedAt: number;
  userCorrected: boolean;
  /** Free-text note the user attached. */
  note?: string;
}

export type LogKind = 'consumption' | 'symptoms';

export interface ConsumptionEntry {
  id: string;
  kind: 'consumption';
  productId: string;
  productName: string;
  at: number;
  quantity: number;
  unit: 'g' | 'ml' | 'serving' | 'unit';
  meal: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  note?: string;
}

export const SYMPTOMS = ['pain', 'upperDiscomfort', 'bloating', 'gas', 'nausea', 'reflux', 'acidBurping', 'fullness', 'bowelChange'] as const;
export type Symptom = (typeof SYMPTOMS)[number];

export interface SymptomEntry {
  id: string;
  kind: 'symptoms';
  at: number;
  /** 0–10 per symptom recorded. */
  scores: Partial<Record<Symptom, number>>;
  /** Bristol stool form 1–7, optional. */
  stool?: number;
  note?: string;
}

export type LogEntry = ConsumptionEntry | SymptomEntry;
