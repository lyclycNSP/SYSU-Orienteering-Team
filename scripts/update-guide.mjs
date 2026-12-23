import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import { root, readContent, assetUrl, build } from './build.mjs';

export function renderGuide(html, post) {
  if (post.published === false || post.password_protected || !/^# 定向越野指南/m.test(post.body)) {
    throw new Error('只允许从已公开的定向越野指南同步');
  }
  const md = new MarkdownIt({ html: false, linkify: true });
  md.core.ruler.after('inline', 'root-guide-links', state => {
    for (const block of state.tokens) {
      for (const token of block.children || []) {
        if (!['image', 'link_open'].includes(token.type)) continue;
        const attr = token.type === 'image' ? 'src' : 'href';
        const ref = token.attrGet(attr);
        if (/^(?:\/(?:SYSU-Orienteering-Team\/)?)?uploads\//.test(ref)) token.attrSet(attr, assetUrl(ref, ''));
        else if (ref.startsWith('../../')) token.attrSet(attr, ref.slice(6));
      }
    }
  });
  const rendered = md.render(post.body).replace(/^<h1>[\s\S]*?<\/h1>\n/, '');
  const headings = [...rendered.matchAll(/<h2>(.*?)<\/h2>/g)].map(match => match[1]);
  const nav = [...html.matchAll(/href="#section-\d+">([^<]+)<\/a>/g)].map(match => match[1]);
  if (!nav.length || nav.length !== headings.length || nav.some((label, i) => label !== headings[i])) {
    throw new Error('指南章节与原目录不符，请核对六个章节及历史锚点');
  }
  const chunks = rendered.split(/(?=<h2>)/);
  let content = `<div class="intro">${chunks.shift()}</div>`;
  for (const [index, chunk] of chunks.entries()) {
    const groups = chunk.split(/(?=<h3>)/);
    let body = groups.shift();
    if (groups.length) body += '<div class="cards">' + groups.map(group => {
      if (/^<h3>(入门教程视频推荐：|优秀创作者推荐：)<\/h3>/.test(group)) return group.replace('<h3>', '<h3 class="group-heading">');
      return `<article class="card">${group}</article>`;
    }).join('') + '</div>';
    content += `<section id="section-${index + 1}">${body}</section>`;
  }
  content = content.replace(/<p><img src="([^"]+)" alt="([^"]*)"><\/p>/g,
    '<figure class="legend"><a href="$1" target="_blank" rel="noopener"><img src="$1" alt="$2" loading="lazy"></a><figcaption>$2</figcaption></figure>');
  if (!/<main>[\s\S]*?<\/main>/.test(html)) throw new Error('缺少指南正文区域');
  return html.replace(/<main>[\s\S]*?<\/main>/, () => '<main>' + content + '</main>');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const htmlPath = join(root, 'index.html');
  const post = readContent(join(root, 'content/tutorials/member-guide.md'));
  const html = renderGuide(readFileSync(htmlPath, 'utf8'), post);
  build({ checkGuide: html });
  if (!process.argv.includes('--check')) writeFileSync(htmlPath, html);
  console.log(process.argv.includes('--check') ? '指南同步预检通过' : '已从 member-guide.md 更新根指南');
}
