import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, posix, sep } from 'node:path';
import parse5 from 'parse5';
import sharp from 'sharp';
import { elements, localTarget } from './site-resources.mjs';

async function variants(output, path) {
  const input = join(output, path);
  const image = sharp(input);
  const meta = await image.metadata();
  if (meta.pages > 1) return [];
  const width = meta.orientation >= 5 ? meta.height : meta.width;
  const height = meta.orientation >= 5 ? meta.width : meta.height;
  // Long scanned notices can exceed WebP's height limit even at 1200px wide.
  const maxWidth = Math.min(width, Math.floor(16380 * width / height));
  if (!maxWidth) return [];
  const id = createHash('sha256').update(path).digest('hex').slice(0, 20);
  const files = [];
  for (const size of new Set([480, 800, 1200].map(n => Math.min(maxWidth, n)))) {
    const file = 'responsive/' + id + '-' + size + '.webp';
    await image.clone().rotate().resize({ width: size, withoutEnlargement: true })
      .webp({ quality: size === 1200 ? 88 : 80 }).toFile(join(output, file));
    files.push({ file, size });
  }
  return files;
}

export async function optimizeImages(output) {
  const cache = new Map();
  await mkdir(join(output, 'responsive'), { recursive: true });
  const entries = await readdir(join(output, 'team'), { recursive: true });
  for (const entry of entries.filter(name => name.endsWith('.html'))) {
    const page = 'team/' + entry.split(sep).join('/');
    const html = await readFile(join(output, page), 'utf8');
    const doc = parse5.parse(html, { sourceCodeLocationInfo: true });
    const changes = [];
    for (const img of elements(doc)) {
      if (img.tagName !== 'img') continue;
      const attrs = Object.fromEntries(img.attrs.map(a => [a.name, a.value]));
      const path = localTarget(page, attrs.src);
      if (!path?.startsWith('uploads/') || !/\.(jpe?g|png|webp)$/i.test(path)) continue;
      if (!cache.has(path)) cache.set(path, await variants(output, path));
      const files = cache.get(path);
      if (!files.length) continue;
      const relative = file => posix.relative(posix.dirname(page), file);
      const srcset = files.map(v => relative(v.file) + ' ' + v.size + 'w').join(', ');
      const card = img.parentNode.attrs.some(a => a.name === 'class' && a.value.split(' ').includes('art'));
      const sizes = card ? '(max-width: 760px) 95vw, 360px' : '(max-width: 820px) 95vw, 780px';
      // Edit the start tag only, preserving link destinations and inline JSON byte for byte.
      const { startOffset, endOffset, attrs: locations } = img.sourceCodeLocation;
      const src = locations.src;
      const fallback = relative(files[card ? 0 : files.length - 1].file);
      let tag = html.slice(startOffset, src.startOffset) + 'src="' + fallback + '" srcset="' + srcset +
        '" sizes="' + sizes + '"' + html.slice(src.endOffset, endOffset);
      let parent = img.parentNode;
      while (parent && parent.tagName !== 'a') parent = parent.parentNode;
      if (!parent) {
        const original = html.slice(src.startOffset, src.endOffset).replace(/^src=/, 'href=');
        tag = '<a ' + original + ' target="_blank" rel="noopener">' + tag + '</a>';
      }
      changes.push({ startOffset, endOffset, tag });
    }
    if (changes.length) {
      let cursor = 0;
      const parts = [];
      for (const change of changes.sort((a, b) => a.startOffset - b.startOffset)) {
        parts.push(html.slice(cursor, change.startOffset), change.tag);
        cursor = change.endOffset;
      }
      await writeFile(join(output, page), parts.join('') + html.slice(cursor));
    }
  }
  console.log('已处理 ' + cache.size + ' 张本地图片，保留原件。');
}
