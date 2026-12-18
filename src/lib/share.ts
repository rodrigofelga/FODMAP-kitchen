import { messages } from '../i18n/content';
import { getLang, type Lang } from '../i18n/core';
import { listAsText } from './grocery';
import type { ListDoc } from './listModel';
import { buildListPdf, pdfFileName } from './pdf';

export type ShareResult = 'shared' | 'cancelled' | 'failed';

async function pdfFile(doc: ListDoc): Promise<File> {
  const bytes = await buildListPdf(doc);
  return new File([bytes as BlobPart], pdfFileName(doc), { type: 'application/pdf' });
}

export function canShareNatively(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/**
 * Opens the system share sheet (WhatsApp, Messages, e-mail…): the PDF where the
 * platform can share files, otherwise the formatted text.
 */
export async function shareList(doc: ListDoc): Promise<ShareResult> {
  if (!canShareNatively()) return 'failed';
  const text = listAsText(doc);
  const title = `${messages().shopping.listTitle} — ${doc.title}`;
  try {
    let data: ShareData = { title, text };
    try {
      const file = await pdfFile(doc);
      if (navigator.canShare?.({ files: [file] })) data = { title, text, files: [file] };
    } catch {
      // PDF could not be built: share the text.
    }
    await navigator.share(data);
    return 'shared';
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

export async function downloadPdf(doc: ListDoc): Promise<void> {
  const file = await pdfFile(doc);
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Copies text, falling back to a hidden text area where the Clipboard API is unavailable. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * The public link to a recipe page. Carries only the recipe id and, in Portuguese, `?l=pt-BR` so the
 * link preview (WhatsApp, Messages…) is in the sharer's language. No profile, kitchen or health data.
 * The app ignores `l`: whoever opens the link keeps their own language.
 */
export function recipeUrl(id: string, origin: string = location.origin, lang: Lang = getLang()): string {
  return `${origin}/recipes/${encodeURIComponent(id)}${lang === 'pt-BR' ? '?l=pt-BR' : ''}`;
}

export type RecipeShareResult = ShareResult | 'copied';

/** System share sheet where available (iPhone, Android, Home Screen app), otherwise copy the link. */
export async function shareRecipe(id: string, title: string, text: string): Promise<RecipeShareResult> {
  const url = recipeUrl(id);
  if (canShareNatively()) {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      // Fall through to copying the link.
    }
  }
  return (await copyText(url)) ? 'copied' : 'failed';
}

export const whatsappUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
export const mailtoUrl = (subject: string, text: string) => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
