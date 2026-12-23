import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { renderGuide } from '../scripts/update-guide.mjs';
import { readContent, root } from '../scripts/build.mjs';
import { optimizeImages } from '../scripts/optimize-images.mjs';
import { localTarget, validateSite } from '../scripts/site-resources.mjs';

test('Manual guide sync keeps the navigation and rebases media without reading the tutorial', () => {
  const post = readContent(join(root, 'content/tutorials/member-guide.md'));
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const rendered = renderGuide(html, post);
  assert.equal(renderGuide(rendered, post), rendered);
  assert.match(rendered, /href="downloads\/IOF/);
  assert.match(rendered, /href="uploads\/articles\/tutorials\//);
  assert.match(rendered, /id="section-6"/);
  assert.doesNotMatch(rendered, /docs\/images\/editor-guide/);
  for (const change of [{ password_protected: true }, { published: false }, { body: '# 编辑教程' },
    { body: post.body.replace('## 01', '## 00') }]) {
    assert.throws(() => renderGuide(html, { ...post, ...change }), /指南/);
  }
});

test('Project URLs, nested pages, encoded paths and HTTPS targets resolve separately', () => {
  const page = 'team/posts/example.html';
  assert.equal(localTarget(page, '../rules/'), 'team/rules/index.html');
  assert.equal(localTarget(page, '/SYSU-Orienteering-Team/uploads/a%20b.pdf#page=1'), 'uploads/a b.pdf');
  assert.equal(localTarget(page, 'https://example.org/file.jpg'), null);
});

test('Long images get valid responsive sizes and keep original links', async () => {
  // Release libvips file handles before Windows removes the temporary directory.
  sharp.cache(false);
  const output = mkdtempSync(join(tmpdir(), 'team-images-'));
  try {
    mkdirSync(join(output, 'team'));
    mkdirSync(join(output, 'uploads'));
    const original = join(output, 'uploads/a.png');
    const bytes = await sharp({ create: { width: 500, height: 17200, channels: 3, background: '#ffffff' } }).png().toBuffer();
    writeFileSync(original, bytes);
    const page = join(output, 'team/index.html');
    writeFileSync(page, '<a href="doc.html"><img src="../uploads/a.png"></a><img src="../uploads/a.png"><img src="https://example.org/b.jpg">');
    await optimizeImages(output);
    const html = readFileSync(page, 'utf8');
    assert.equal((html.match(/srcset=/g) || []).length, 2);
    assert.match(html, /href="doc.html"><img/);
    assert.match(html, /href="\.\.\/uploads\/a.png"/);
    assert.match(html, /<img src="https:\/\/example.org\/b.jpg">/);
    assert.deepEqual(readFileSync(original), bytes);
    const meta = await sharp(readFileSync(join(output, 'team', html.match(/src="([^"]+\.webp)"/)[1]))).metadata();
    assert.ok(meta.height <= 16383);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});

test('Internal anchors and duplicate media aliases are checked before publication', () => {
  const pages = new Map([['index.html', '<a href="#missing">bad</a>']]);
  assert.throws(() => validateSite(root, pages, [], new Map()), /缺少锚点/);
  const mapping = { oldPath: 'uploads/old.jpg', newPath: 'assets/sprint.jpg' };
  assert.throws(() => validateSite(root, pages, [mapping, mapping], new Map()), /冲突/);
});
