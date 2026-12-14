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
  /** Label declarations captured with OCR ("may contain…", "lactose-free", serving size). Shown, never analysed as ingredients. */
  labelInfo?: string[];
  /** Free-text note the user attached. */
  note?: string;
}

export type LogKind = 'consumption' | 'symptoms';

export const UNITS = ['g', 'ml', 'serving', 'unit', 'cup', 'tbsp', 'tsp', 'oz', 'slice', 'piece'] as const;
export type Unit = (typeof UNITS)[number];
export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack', 'drink', 'other'] as const;
export type Meal = (typeof MEALS)[number];

export interface ConsumptionEntry {
  id: string;
  kind: 'consumption';
  /** `gtin:…`/`manual:…` for a saved product, `food:<slug>` for a food or meal typed in the journal. */
  productId: string;
  productName: string;
  /** What was logged; entries from before v1.1.1 are products. */
  source?: 'product' | 'food' | 'meal';
  at: number;
  quantity: number;
  unit: Unit;
  meal: Meal;
  note?: string;
}

export const SYMPTOMS = ['pain', 'upperDiscomfort', 'leftRibPain', 'bloating', 'gas', 'nausea', 'reflux', 'acidBurping', 'fullness', 'reducedAppetite', 'analDiscomfort', 'bowelChange'] as const;
export type Symptom = (typeof SYMPTOMS)[number];

export const POSITIONS = ['lying', 'sitting', 'standing', 'walking', 'any'] as const;
export const TIMINGS = ['fasting', 'beforeEating', 'afterEating', 'night', 'unrelated'] as const;
export const RELIEF = ['eating', 'walking', 'burping', 'passingGas', 'bowelMovement', 'nothing'] as const;

export interface SymptomEntry {
  id: string;
  kind: 'symptoms';
  at: number;
  /** 0–10 per symptom recorded. */
  scores: Partial<Record<Symptom, number>>;
  /** Bristol stool form 1–7, optional. */
  stool?: number;
  /** Bowel movements since the last entry or that day, as the user counts them. */
  bowelMovements?: number;
  /** Feeling of incomplete evacuation. */
  incomplete?: boolean;
  position?: (typeof POSITIONS)[number];
  timing?: (typeof TIMINGS)[number];
  /** What made symptoms better, if anything. */
  relief?: (typeof RELIEF)[number][];
  /** Free text: name, dose, time. */
  medications?: string;
  weight?: { value: number; unit: 'kg' | 'lb' };
  note?: string;
}

export type LogEntry = ConsumptionEntry | SymptomEntry;
