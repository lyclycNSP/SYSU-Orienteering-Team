import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { staticPaths, teamFiles, validateSite } from './site-resources.mjs';
import { root, loadContent } from './site-content.mjs';
import { renderPages } from './site-pages.mjs';

export { root, readContent, fileUrl, assetUrl, renderMarkdown } from './site-content.mjs';
export { articleCard } from './site-pages.mjs';

export function build({ checkGuide } = {}) {
  // Fixed generated-output directory only; never rewrite the source guide or team HTML.
  const output = join(root, '_site');
  const guideBefore = readFileSync(join(root, 'index.html'));
  const { articles, mediaAliases } = loadContent();
  const { pages, sources } = renderPages(articles);
  const documents = new Map(pages);
  documents.set('index.html', checkGuide ?? guideBefore.toString('utf8'));
  validateSite(root, documents, mediaAliases, sources);
  if (checkGuide !== undefined) return;
  // Validate all content before replacing a previous build. A fresh output prevents
  // deleted or unpublished articles from surviving in the deployed artifact.
  rmSync(output, { recursive: true, force: true });
  mkdirSync(join(output, 'team'), { recursive: true });
  for (const path of staticPaths) {
    cpSync(join(root, path), join(output, path), { recursive: true });
  }
  for (const file of teamFiles) cpSync(join(root, 'team', file), join(output, 'team', file));
  for (const { oldPath, newPath } of mediaAliases) {
    mkdirSync(dirname(join(output, oldPath)), { recursive: true });
    cpSync(join(root, newPath), join(output, oldPath));
  }
  mkdirSync(join(output, 'admin/vendor'), { recursive: true });
  cpSync(join(root, 'node_modules/markdown-it/dist/browser/markdown-it.umd.min.js'), join(output, 'admin/vendor/markdown-it.js'));
  for (const [path, html] of pages) {
    mkdirSync(dirname(join(output, path)), { recursive: true });
    writeFileSync(join(output, path), html);
  }
  // Netlify's pretty URLs may omit .html; Pages requires the actual file path.
  const prettyRedirects = [...pages.keys()].filter(path => path.endsWith('.html')).map(path =>
    `/${path.slice(0, -5)} https://lyclycnsp.github.io/SYSU-Orienteering-Team/${path.split('/').map(encodeURIComponent).join('/')} 302!`
  );
  writeFileSync(join(output, '_redirects'), prettyRedirects.join('\n') + '\n' + readFileSync(join(root, '_redirects'), 'utf8'));
  if (!guideBefore.equals(readFileSync(join(output, 'index.html'))) || !guideBefore.equals(readFileSync(join(root, 'index.html')))) throw new Error('指南完整性检查失败');
  console.log(`已生成 ${articles.length} 篇文章、四类栏目和下载页；指南按原字节复制至 _site。`);
  return output;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = build();
  const { optimizeImages } = await import('./optimize-images.mjs');
  await optimizeImages(output);
  if (!process.argv.includes('--pages')) {
    const { buildAdmin } = await import('./build-admin.mjs');
    await buildAdmin(output);
  } else {
    // Pages only hosts the redirect. The editor and its GitHub callback stay on Netlify.
    writeFileSync(join(output, 'admin/index.html'), readFileSync(join(root, 'templates/admin-redirect.html')));
  }
}
