import type { Profile } from '../appData';
import { generateList } from '../grocery';
import { applyOp, customItemId, liveItems, newOpId, LIMITS, type ListItem, type ListOp } from '../listModel';
import { effectiveDoc } from '../sync';

export type AddResult = 'added' | 'exists' | 'noPlan';

/** A scanned product as a custom grocery item: "Name — Brand (LIMIT)". */
export function productItem(name: string, brand: string | undefined, label: string, qtyText: string | undefined, now = Date.now()): ListItem {
  const full = `${name}${brand ? ` — ${brand}` : ''} (${label})`.slice(0, LIMITS.text);
  const item: ListItem = { id: customItemId(full), name: full, amounts: [], category: 'other', checked: false, manual: true, updatedAt: now };
  if (qtyText) item.qtyText = qtyText.slice(0, 40);
  return item;
}

/**
 * Adds an item to the active meal plan's grocery list (local or shared).
 * The same product is never added twice: an existing live item is reported instead.
 * Shared lists receive the change as a pending operation, which syncs the next
 * time the list is open — exactly like an edit made offline.
 */
export function addToActiveList(profile: Profile, item: ListItem, now = Date.now()): { profile: Profile; result: AddResult } {
  const plan = profile.plans.find((p) => p.id === profile.activePlanId) ?? profile.plans[0];
  if (!plan) return { profile, result: 'noPlan' };
  const op: ListOp = { opId: newOpId(), type: 'add', item };
  const shared = plan.sharedListId ? profile.sharedLists.find((r) => r.listId === plan.sharedListId && r.status === 'active') : undefined;
  if (shared) {
    if (liveItems(effectiveDoc(shared)).some((i) => i.id === item.id)) return { profile, result: 'exists' };
    return { profile: { ...profile, sharedLists: profile.sharedLists.map((r) => (r === shared ? { ...r, pending: [...r.pending, op] } : r)) }, result: 'added' };
  }
  const doc = plan.grocery ?? generateList(plan, profile.prefs.householdSize, now);
  if (liveItems(doc).some((i) => i.id === item.id)) return { profile, result: 'exists' };
  return { profile: { ...profile, plans: profile.plans.map((p) => (p.id === plan.id ? { ...p, grocery: applyOp(doc, op, now) } : p)) }, result: 'added' };
}
