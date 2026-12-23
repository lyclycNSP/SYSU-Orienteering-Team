import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { checkUploadBatch, findMediaUsage, articleFolder, uploadPath, uniqueName, filterMedia, referencedUploads } from '../scripts/media-policy.mjs';
import { patchSelectors, patchGithub, patchMediaTypes } from '../scripts/cms-compat.mjs';
import { renderMarkdown } from '../scripts/build.mjs';

test('Decap binary media receives viewable MIME types without changing bytes', async () => {
  const source = patchMediaTypes(readFileSync('node_modules/decap-cms-lib-util/dist/esm/implementation.js', 'utf8'));
  const start = source.indexOf('export function blobToFileObj(');
  const end = source.indexOf('export async function getMediaDisplayURL(', start);
  const context = { Blob, File };
  vm.createContext(context);
  vm.runInContext(source.slice(0, source.indexOf('\nimport ')) + source.slice(start, end).replaceAll('export ', ''), context);
  for (const [path, type] of [['uploads/中文.jpg', 'image/jpeg'], ['uploads/图.PNG', 'image/png'], ['uploads/file.pdf', 'application/pdf'], ['uploads/raw.bin', '']]) {
    const blob = await context.getMediaAsBlob(path, 'id', async () => new Blob(['binary bytes']));
    assert.equal(blob.type, type);
    assert.equal(await blob.text(), 'binary bytes');
    assert.equal(context.blobToFileObj(path, blob).type, type);
  }
  assert.throws(() => patchMediaTypes('upstream changed'));
});

test('Media groups preserve old references and isolate new article/shared uploads', () => {
  const folder = articleFolder('posts', 'article-1');
  const files = ['uploads/旧图.jpg', `${folder}/photo.jpg`, 'uploads/articles/posts/other/photo.jpg', 'uploads/resources/map.pdf'].map(path => ({ path }));
  const references = referencedUploads({ cover: 'uploads/旧图.jpg', body: '[资料](<uploads/resources/map.pdf>)' });
  assert.deepEqual(filterMedia(files, { scope: 'article', folder, references }).map(f => f.path), [files[0].path, files[1].path, files[3].path]);
  assert.deepEqual(filterMedia(files, { scope: 'shared' }).map(f => f.path), [files[3].path]);
  assert.equal(filterMedia(files, { scope: 'all', imagesOnly: true }).length, 3);
  assert.equal(filterMedia(files, { scope: 'all', type: 'document', query: 'resources MAP' }).length, 1);
  assert.equal(filterMedia(files, { scope: 'article', folder: null }).length, 0);
  assert.equal(filterMedia([{path:'uploads/.gitkeep'}], {scope:'all'}).length, 0);
});

test('Upload names and paths cannot escape uploads or overwrite legacy files', () => {
  for (const path of ['uploads/../secret', 'uploads/%2e%2e/secret', 'uploads/a\\b', 'uploads//a', 'https://evil.test/a', 'uploads/a%252f..']) assert.equal(uploadPath(path), null);
  assert.equal(uploadPath('/SYSU-Orienteering-Team/uploads/中文%20文件.pdf'), 'uploads/中文 文件.pdf');
  assert.equal(uniqueName('成绩 表.PDF', '12345678'), '成绩 表-12345678.pdf');
  assert.notEqual(uniqueName('a.jpg', '11111111'), uniqueName('a.jpg', '22222222'));
  assert.throws(() => articleFolder('../secret', 'id'));
  assert.throws(() => articleFolder('posts', '../id'));
});

test('Locked Decap selectors preserve nested paths during insertion and publication', () => {
  const source = patchSelectors(readFileSync('node_modules/decap-cms-core/dist/esm/reducers/entries.js', 'utf8'));
  const start = source.indexOf('export function selectMediaFilePath(');
  const end = source.indexOf('export function selectEditingDraft(', start);
  const context = { isAbsolutePath: () => false, selectMediaFolder: () => 'uploads', join: (...parts) => parts.join('/'), basename: p => p.split('/').pop() };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end).replaceAll('export function', 'function'), context);
  const nested = 'uploads/articles/posts/id/中文 文件.pdf';
  assert.equal(context.selectMediaFilePath({}, null, null, nested), nested);
  assert.equal(context.selectMediaFilePublicPath({}, null, nested, null), nested);
  assert.equal(context.selectMediaFilePath({}, null, null, 'legacy.jpg'), 'uploads/legacy.jpg');
  // Markdown/editor URLs can be encoded while draft cache keys are raw paths.
  for (const raw of [nested, 'uploads/articles/posts/id/训练 照片.jpg', 'uploads/resources/比赛 表.pdf']) {
    assert.equal(context.selectMediaFilePath({}, null, null, encodeURI(raw)), raw);
    assert.equal(context.selectMediaFilePublicPath({}, null, encodeURI(raw), null), raw);
  }
  for (const invalid of [
    'uploads/../bad', 'uploads/%2e%2e/bad', 'uploads/%252e%252e/bad',
    'uploads/a%5cb', 'uploads/a%00b', 'uploads/a%23b', 'uploads/a%3fb',
    'uploads/%', 'uploads/%E4%B8', 'uploads//bad', 'uploads/./bad'
  ]) {
    assert.throws(() => context.selectMediaFilePath({}, null, null, invalid), /Invalid upload path/);
    assert.throws(() => context.selectMediaFilePublicPath({}, null, invalid, null), /Invalid upload path/);
  }
  assert.throws(() => context.selectMediaFilePath({}, null, null, 'uploads/../bad'));
  assert.throws(() => patchSelectors('upstream changed'));
  assert.match(patchGithub(readFileSync('node_modules/decap-cms-backend-github/dist/esm/implementation.js', 'utf8')), /listFiles\(mediaFolder, \{ depth: 64 \}\)/);
});

test('PDF preview and download share a valid project-relative URL; Word remains a download', () => {
  const html = renderMarkdown('[成绩](<uploads/articles/posts/id/成绩 表.pdf>) [Word](uploads/resources/rules.docx) [普通](https://example.org/)');
  const urls = [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.equal(urls[0], urls[1]);
  assert.match(urls[0], /^\.\.\/\.\.\/uploads\/articles\/posts\/id\//);
  assert.match(html, /title="在新标签页预览 PDF"/);
  assert.match(html, /title="下载原文件" download=""/);
  assert.match(html, /<a href="https:\/\/example.org\/">普通<\/a>/);
  assert.doesNotMatch(renderMarkdown('[x](javascript:alert(1))'), /href="javascript:/);
});

test('Paired PDF and Word attachments have exactly their two intended controls', () => {
  for (const original of ['uploads/rules.pdf', 'uploads/rules.docx']) {
    const html = renderMarkdown(`[下载附件](<${original}>) [PDF预览](<uploads/rules.pdf>)`);
    assert.equal((html.match(/<a /g) || []).length, 2);
    assert.equal((html.match(/download=""/g) || []).length, 1);
    assert.doesNotMatch(html, /attachment-download/);
    assert.match(html, /PDF预览<\/a>/);
  }
});

test('Media deletion check reads current articles, resources, guide and legacy URLs', async () => {
  const path = 'uploads/resources/图 1.jpg';
  const content = {
    'content/resources.yml': 'file: /' + path,
    'content/posts/test.md': '![](uploads/old.jpg)',
    'content/rules/test.md': '![图](' + encodeURI(path) + ')',
    'content/notices/test.md': '无关图片',
  };
  const api = {
    listFiles: async () => Object.keys(content).map(path => ({ path })),
    readFile: async file => file === 'config/media-aliases.json'
      ? JSON.stringify([{ oldPath: 'uploads/old.jpg', newPath: path }])
      : file === 'index.html' ? '<img src="' + encodeURI(path) + '">' : content[file],
  };
  assert.deepEqual(await findMediaUsage(api, path), {
    used: ['content/resources.yml', 'content/posts/test.md', 'content/rules/test.md', 'index.html'],
    legacy: ['uploads/old.jpg'],
  });
  assert.deepEqual((await findMediaUsage(api, 'uploads/unused.pdf')).used, []);
  await assert.rejects(findMediaUsage({ ...api, listFiles: async () => [] }, path));
  await assert.rejects(findMediaUsage({ ...api, readFile: async () => { throw new Error('offline'); } }, path));
});

test('Batch upload rejects a later invalid item before uploading the first file', () => {
  const image = { name: 'a.jpg', size: 123 };
  assert.throws(() => checkUploadBatch([image, { name: 'a.docx', size: 123 }], true), /只能选择图片/);
  assert.throws(() => checkUploadBatch([image, { ...image, size: 26 * 1024 * 1024 }], false), /25 MB/);
});
