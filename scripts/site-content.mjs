import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import { parse } from 'yaml';
import { attachmentLinks } from './attachments.mjs';
import { parseAccessKey } from './article-access.mjs';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const categories = { '比赛故事': 'culture', '定向入门': 'guide', '规章制度': 'rules', '名单公示': 'notices' };
const aliases = { '训练回顾': '比赛故事', '队伍文化宣传': '比赛故事', '入门资料': '定向入门', '入门教程': '定向入门', '队伍规程': '规章制度' };
export const categoryPaths = { culture: 'culture', guide: 'tutorials', rules: 'rules', notices: 'notices' };
export const normalizeCategory = category => aliases[category] || category;
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

// CMS saves uploads relative to the site root. Published pages use relative URLs,
// so the same artifact works at both a domain root and a GitHub project subpath.
export function assetUrl(value, prefix) {
  const url = String(value ?? '');
  if (/^https:\/\/[^\s<>"\\]+$/i.test(url)) return url;
  const local = decodeURIComponent(url).replace(/^\/(?:SYSU-Orienteering-Team\/)?/, '');
  if (!local.startsWith('uploads/') || /[\\?#%\x00-\x1f]/.test(local) || local.split('/').some(part => part === '..' || part === '.')) {
    throw new Error(`图片必须来自 uploads 或 HTTPS 地址：${url}`);
  }
  return prefix + local.split('/').map(encodeURIComponent).join('/');
}

export function fileUrl(value, prefix) {
  const url = String(value ?? '');
  if (/^https:\/\/[^\s<>"\\]+$/i.test(url)) return url;
  const local = decodeURIComponent(url).replace(/^\/(?:SYSU-Orienteering-Team\/)?/, '');
  if (!local || local.startsWith('/') || /[:\\?#%\x00-\x1f]/.test(local) || local.split('/').some(part => part === '..' || part === '.')) throw new Error(`无效的附件或阅读地址：${url}`);
  return prefix + local.split('/').map(encodeURIComponent).join('/');
}

export function renderMarkdown(body, prefix = '../../') {
  const md = new MarkdownIt({ html: false, linkify: true });
  const imageRule = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    // Native rich-text editing can serialize an unselected image as ![]().
    // It contains no asset to publish; do not let it block unrelated articles.
    if (!(token.attrGet('src') || '').trim()) return '';
    token.attrSet('src', assetUrl(token.attrGet('src'), prefix));
    token.attrSet('loading', 'lazy');
    return imageRule(tokens, index, options, env, renderer);
  };
  const linkRule = md.renderer.rules.link_open ?? ((tokens, index, options, env, renderer) => renderer.renderToken(tokens, index, options));
  md.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    const href = token.attrGet('href');
    if (/^(?:\/(?:SYSU-Orienteering-Team\/)?)?uploads\//.test(href)) token.attrSet('href', assetUrl(href, prefix));
    return linkRule(tokens, index, options, env, renderer);
  };
  attachmentLinks(md, href => /^(?:\/(?:SYSU-Orienteering-Team\/)?)?uploads\//.test(href) ? assetUrl(href, prefix) : href);
  return md.render(body);
}

export function readContent(file) {
  const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const match = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`${file}: 缺少 Markdown 元数据`);
  const data = parse(match[1]);
  if (!data || typeof data.title !== 'string' || !data.title.trim()) throw new Error(`${file}: 标题不能为空`);
  if (typeof data.summary !== 'string') throw new Error(`${file}: 缺少摘要`);
  if (data.date && (typeof data.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || Number.isNaN(Date.parse(data.date)) || new Date(data.date).toISOString().slice(0, 10) !== data.date)) throw new Error(`${file}: 日期应为 YYYY-MM-DD`);
  for (const key of ['published', 'example', 'password_protected']) {
    if (data[key] !== undefined && typeof data[key] !== 'boolean') throw new Error(`${file}: ${key} 必须为布尔值`);
  }
  if (data.password_protected) parseAccessKey(data.reading_key);
  return { ...data, source: file, category: normalizeCategory(data.category), body: match[2], slug: basename(file, '.md') };
}

const collections = { posts: null, rules: '规章制度', tutorials: '定向入门', notices: '名单公示' };

export function loadContent() {
  const aliasFile = join(root, 'config/media-aliases.json');
  const mediaAliases = (existsSync(aliasFile) ? JSON.parse(readFileSync(aliasFile, 'utf8')) : []).map(item => {
    if (!item.oldPath.startsWith('uploads/') || !item.newPath.startsWith('uploads/')) throw new Error('图片兼容路径必须位于 uploads');
    const oldPath = decodeURIComponent(assetUrl(item.oldPath, ''));
    const newPath = decodeURIComponent(assetUrl(item.newPath, ''));
    return { oldPath, newPath };
  }).filter(item => existsSync(join(root, item.newPath))); // Explicitly deleted media loses its alias too.
  const articles = [];
  for (const [folder, category] of Object.entries(collections)) {
    const dir = join(root, 'content', folder);
    for (const name of readdirSync(dir).filter(name => name.endsWith('.md'))) {
      const post = readContent(join(dir, name));
      if (post.published === false) continue;
      if (category) post.category = category;
      post.collection = folder;
      articles.push(post);
    }
  }
  articles.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.slug.localeCompare(a.slug));
  return { articles, mediaAliases };
}
