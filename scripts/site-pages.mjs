import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import MarkdownIt from 'markdown-it';
import { parse } from 'yaml';
import { isPDF } from './attachments.mjs';
import { protectArticle } from './article-access.mjs';
import { root, categories, categoryPaths, normalizeCategory, escape, assetUrl, fileUrl, renderMarkdown } from './site-content.mjs';

function siteHeader(prefix) {
  const base = `${prefix}team/`;
  const links = [['首页', 'index.html'], ['定向入门', 'tutorials/'], ['规章制度', 'rules/'], ['名单公示', 'notices/'], ['比赛故事', 'culture/'], ['资料下载', 'resources.html'], ['搜索', 'index.html#search']];
  return `<header class="wrap top"><a class="brand" href="${base}"><img class="team-logo" src="${prefix}assets/team-logo.svg" alt="中山大学定向队队徽"><span>中山大学定向队<small>SYSU ORIENTEERING TEAM</small></span></a><button class="menu-toggle" type="button" aria-expanded="false" aria-controls="site-nav">菜单 ☰</button><nav id="site-nav" class="nav" aria-label="主导航">${links.map(([label, path]) => `<a href="${base}${path}">${label}</a>`).join('')}</nav></header>`;
}

function searchText(body) {
  return new MarkdownIt().render(body).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function template(name, values) {
  const prefix = name === 'article.html' ? '../../' : '../';
  const footer = readFileSync(join(root, 'templates/footer.html'), 'utf8').replaceAll('{{prefix}}', prefix);
  values = { ...values, header: siteHeader(prefix), footer };
  return readFileSync(join(root, 'templates', name), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`未提供模板变量：${key}`);
    return values[key];
  });
}

function articlePath(post) {
  if (post.collection === 'notices' || post.collection === 'tutorials') return 'team/' + post.collection + '/' + post.slug + '.html';
  return (post.category === '规章制度' ? 'team/rules/doc-' : 'team/posts/') + post.slug + '.html';
}

export function articleCard(post, index, prefix = '../') {
  post = { ...post, category: normalizeCategory(post.category) };
  const category = categories[post.category];
  if (!Object.hasOwn(categories, post.category)) throw new Error(`未知分类：${post.category}`);
  const art = post.cover
    ? `<div class="art"><img src="${escape(assetUrl(post.cover, prefix))}" alt="${escape(post.cover_alt)}" loading="lazy"></div>`
    : `<div class="art ${category}" aria-hidden="true">${String(index + 1).padStart(2, '0')}</div>`;
  const href = prefix + articlePath(post).split('/').map(encodeURIComponent).join('/');
  return `<article class="card" data-category="${category}" data-search="${escape(prefix !== '../' || post.password_protected ? '' : searchText(post.body || ''))}"><a href="${href}">${art}<div class="card-body"><span class="tag">${escape(post.category)}${post.example ? ' · 排版示例' : ''}${post.password_protected ? ' · 密码阅读' : ''}</span><h3>${escape(post.title)}</h3><p>${escape(post.summary)}</p><div class="card-foot"><span>${post.example ? '内容示例' : escape(post.date || post.author || '中山大学定向队')}</span><span>阅读全文 ↗</span></div></div></a></article>`;
}

export function renderPages(articles) {
  const pages = new Map();
  const sources = new Map();
  const reserved = new Set(Object.values(categoryPaths).map(dir => 'team/' + dir + '/index.html'));
  const cards = articles.map((post, index) => articleCard(post, index));
  pages.set('team/index.html', template('home.html', { cards: cards.join('\n'), count: cards.length }));
  pages.set('team/about/index.html', template('article.html', {
    title: '队伍介绍', article: readFileSync(join(root, 'templates/about.html'), 'utf8')
  }));
  for (const post of articles) {
    const cover = post.cover ? `<img class="article-cover" src="${escape(assetUrl(post.cover, '../../'))}" alt="${escape(post.cover_alt)}">` : '';
    const meta = post.example ? '排版示例 · 非真实活动报道' : [post.date, post.author].filter(Boolean).map(escape).join(' · ');
    const body = `<div class="prose">${renderMarkdown(post.body)}</div>`;
    const article = `<p class="crumb"><a href="../index.html">首页</a> / ${escape(post.category)}</p><header class="article-head"><p class="eyebrow">${escape(post.category)}</p><h1>${escape(post.title)}</h1><p class="small">${meta}</p></header>${cover}${post.password_protected ? protectArticle(body, post.reading_key) : body}<a class="back" href="../${categoryPaths[categories[post.category]]}/index.html">← 返回所属栏目</a>`;
    const path = articlePath(post);
    if (reserved.has(path) || pages.has(path)) {
      throw new Error(post.source + ' 输出路径冲突 ' + path + ' / ' + (sources.get(path)?.source || '栏目首页'));
    }
    sources.set(path, { source: post.source, protectedBody: post.password_protected ? body : '' });
    pages.set(path, template('article.html', { title: escape(post.title), article }));
  }
  for (const [label, key] of Object.entries(categories)) {
    const selected = articles.filter(post => post.category === label);
    const listing = selected.map((post, index) => articleCard(post, index, '../../')).join('');
    const guide = key === 'guide' ? '<p><a class="button" href="../../index.html">打开队员指南 ↗</a></p>' : '';
    pages.set(`team/${categoryPaths[key]}/index.html`, template('article.html', {
      title: label,
      article: `<p class="crumb"><a href="../index.html">首页</a> / ${label}</p><header class="article-head"><h1>${label}</h1></header>${guide}<div class="rules-grid">${listing || '<p>暂无已发布文章。</p>'}</div><a class="back" href="../index.html">← 返回首页</a>`
    }));
  }
  const resources = parse(readFileSync(join(root, 'content/resources.yml'), 'utf8'));
  if (!resources || typeof resources.title !== 'string' || !Array.isArray(resources.items)) throw new Error('资料下载配置缺少标题或列表');
  const downloads = resources.items.map(item => {
    if (!item || typeof item.title !== 'string' || !item.file) throw new Error('每份资料需要名称和文件');
    if (item.preview_file && !isPDF(item.preview_file)) throw new Error('预览版附件必须是 PDF');
    const preview = item.preview_file || item.online_url || (isPDF(item.file) ? item.file : '');
    const href = fileUrl(item.file, '../');
    const file = href.startsWith('../') ? decodeURIComponent(href.slice(3)) : null;
    const bytes = file ? statSync(join(root, file), { throwIfNoEntry: false })?.size : null;
    const size = bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MiB' : Math.ceil(bytes / 1024) + ' KiB';
    const info = bytes ? '<p class="small">' + escape(file.split('.').pop().toUpperCase()) + ' · ' + size + '</p>' : '';
    return `<section class="chapter"><h2>${escape(item.title)}</h2><p>${escape(item.description)}</p>${info}<a class="button" href="${escape(href)}" download>${escape(item.button || '下载文件 ↓')}</a>${preview ? ` <a href="${escape(fileUrl(preview, '../'))}" target="_blank" rel="noopener noreferrer">在线预览 ↗</a>` : ''}</section>`;
  }).join('\n');
  pages.set('team/resources.html', template('resources.html', {
    title: escape(resources.title),
    article: `<p class="crumb"><a href="index.html">首页</a> / 资料下载</p><header class="article-head"><p class="eyebrow">RESOURCES</p><h1>${escape(resources.title)}</h1><p class="small">${escape(resources.summary)}</p></header>${downloads}<a class="back" href="index.html">← 返回首页</a>`
  }));
  return { pages, sources };
}
