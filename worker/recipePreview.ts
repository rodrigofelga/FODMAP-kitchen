/**
 * Link previews for shared recipes. Crawlers (WhatsApp, Messages, Facebook, Slack…) read the
 * page's Open Graph tags without running the app, so for /recipes/<id> the Worker fills them in
 * with that recipe's title, description and photo. Everyone else gets the same app page as
 * before; the app itself ignores these tags. Only public recipe data is used.
 */
import { RECIPE_BY_ID } from '../src/data/recipes';
import { BREAKFAST_PT } from '../src/i18n/data/breakfast.pt-BR';
import { LUNCH_PT } from '../src/i18n/data/lunch.pt-BR';
import { DINNER_PT } from '../src/i18n/data/dinner.pt-BR';
import { SNACK_PT } from '../src/i18n/data/snack.pt-BR';
import images from '../src/data/images.json';

const PT: Record<string, { title: string; description: string; alt: string }> = { ...BREAKFAST_PT, ...LUNCH_PT, ...DINNER_PT, ...SNACK_PT };
const IMAGES = images as Record<string, { match: string; alt?: string; src960?: string }>;
const APP = 'My FODMAP Kitchen';

export interface RecipePreview {
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  width: number;
  height: number;
  url: string;
  locale: string;
}

/** Preview data for a recipe path, or null when the path is not a known recipe. Adapted recipes use their original. */
export function recipePreview(url: URL): RecipePreview | null {
  const m = url.pathname.match(/^\/recipes\/([^/]+)\/?$/);
  if (!m) return null;
  let id: string;
  try {
    id = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  const base = id.split('~a~')[0];
  const r = RECIPE_BY_ID.get(base);
  if (!r) return null;
  const pt = url.searchParams.get('l') === 'pt-BR' ? PT[r.id] : undefined;
  const img = IMAGES[r.id];
  const photo = img && img.match !== 'placeholder' && img.src960;
  return {
    title: `${pt?.title ?? r.title} — ${APP}`,
    description: pt?.description ?? r.description,
    image: photo ? `${url.origin}/images/share/${r.id}.jpg` : `${url.origin}/icons/icon-512.png`,
    imageAlt: photo ? (pt?.alt ?? img.alt ?? '') : APP,
    width: photo ? 960 : 512,
    height: photo ? 720 : 512,
    url: `${url.origin}/recipes/${encodeURIComponent(id)}`,
    locale: pt ? 'pt_BR' : 'en_CA',
  };
}

/** The Open Graph / Twitter tags for a preview (values are escaped). */
export function previewTags(p: RecipePreview): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const prop = (k: string, v: string | number) => `<meta property="${k}" content="${esc(String(v))}" />`;
  const name = (k: string, v: string) => `<meta name="${k}" content="${esc(v)}" />`;
  return [
    prop('og:type', 'article'),
    prop('og:site_name', APP),
    prop('og:title', p.title),
    prop('og:description', p.description),
    prop('og:url', p.url),
    prop('og:locale', p.locale),
    prop('og:image', p.image),
    prop('og:image:type', p.image.endsWith('.jpg') ? 'image/jpeg' : 'image/png'),
    prop('og:image:width', p.width),
    prop('og:image:height', p.height),
    prop('og:image:alt', p.imageAlt),
    name('twitter:card', 'summary_large_image'),
    name('twitter:title', p.title),
    name('twitter:description', p.description),
    name('twitter:image', p.image),
  ].join('\n    ');
}
