/**
 * Link-preview images (WhatsApp, Messages, Facebook…): one 960 × 720 JPEG per recipe
 * photo, the whole photo uncropped (WebP is not shown by every preview), made from the app's own 960px photo.
 * Not precached by the service worker (only crawlers fetch them). Run after `npm run images`.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const images = JSON.parse(readFileSync('src/data/images.json', 'utf8'));
const out = 'public/images/share';
mkdirSync(out, { recursive: true });
const keep = new Set();
for (const [id, img] of Object.entries(images)) {
  if (img.match === 'placeholder' || !img.src960) continue;
  const file = `${id}.jpg`;
  keep.add(file);
  await sharp(join('public', img.src960))
    .jpeg({ quality: 80, mozjpeg: true })
    .toFile(join(out, file));
}
for (const f of readdirSync(out)) if (!keep.has(f)) rmSync(join(out, f));
console.log(`${keep.size} preview images in ${out}`);
