import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import parse5 from 'parse5';

export const staticPaths = ['index.html', '.nojekyll', 'assets', '_redirects', 'downloads',
  '定向越野指南-中山大学定向队.pdf', 'uploads', 'admin'];
export const teamFiles = ['style.css', 'content.css', 'filter.js', 'article-unlock.js', 'map.svg'];

export function* elements(node) {
  if (node.tagName) yield node;
  for (const child of node.childNodes || []) yield* elements(child);
}

export function localTarget(page, ref) {
  const base = new URL(page.split('/').map(encodeURIComponent).join('/'), 'https://site.invalid/');
  const url = new URL(ref, base);
  if (url.origin !== base.origin) return null;
  const path = decodeURIComponent(url.pathname).replace(/^\/(?:SYSU-Orienteering-Team\/)?/, '');
  return !path || path.endsWith('/') ? path + 'index.html' : path;
}

export function validateSite(root, pages, aliases, articles) {
  const files = new Set(pages.keys());
  const team = readdirSync(join(root, 'team'), { withFileTypes: true });
  for (const file of teamFiles) {
    if (!team.some(item => item.name === file && item.isFile())) throw new Error('缺少前端文件 team/' + file);
    files.add('team/' + file);
  }
  for (const path of staticPaths) {
    if (statSync(join(root, path)).isFile()) files.add(path);
    else for (const item of readdirSync(join(root, path), { recursive: true, withFileTypes: true })) {
      if (item.isFile()) files.add(relative(root, join(item.parentPath, item.name)).split(sep).join('/'));
    }
  }
  for (const { oldPath, newPath } of aliases) {
    if (!files.has(newPath) || files.has(oldPath)) throw new Error('媒体兼容路径缺失或冲突 ' + oldPath);
    files.add(oldPath);
  }
  const errors = new Set();
  const ids = new Map();
  const anchors = [];
  for (const [page, html] of pages) {
    const article = articles.get(page);
    const source = article?.source || (page === 'team/resources.html' ? 'content/resources.yml' : page);
    // Include gated content without writing its plaintext to disk.
    const doc = parse5.parse(html + (article?.protectedBody || ''));
    const targets = new Set();
    ids.set(page, targets);
    for (const element of elements(doc)) {
      for (const attr of element.attrs) {
        if (attr.name === 'id' || (element.tagName === 'a' && attr.name === 'name')) targets.add(attr.value);
      }
      for (const { name, value } of element.attrs) {
        if (name !== 'src' && name !== 'href') continue;
        let target;
        try {
          target = localTarget(page, value);
          if (target && pages.has(target) && value.includes('#')) {
            const fragment = decodeURIComponent(value.slice(value.indexOf('#') + 1));
            if (fragment) anchors.push({ source, target, fragment });
          }
        }
        catch { errors.add(source + ' 地址格式错误'); continue; }
        if (target && !files.has(target)) errors.add(source + ' 缺少站内资源 ' + target);
      }
    }
  }
  for (const { source, target, fragment } of anchors) {
    if (!ids.get(target).has(fragment)) errors.add(source + ' 缺少锚点 ' + target + '#' + fragment);
  }
  if (errors.size) throw new Error([...errors].join('\n'));
}
