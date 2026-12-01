import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { isHTMLDownload, releaseAssetURL, updateRawReleaseURL, validateReleaseArtifacts } from '../scripts/release-url.mjs';

const script = { version: '1.0.0', url: 'https://example.com/theme.js' };
const style = { version: '2.0.0', url: 'https://example.com/theme.css?raw=true', minAppVersion: '1.38.0' };

test('accepts JS in either category and CSS for new or existing CSS themes', () => {
  validateReleaseArtifacts('extension', [script]);
  validateReleaseArtifacts('theme', [script]);
  validateReleaseArtifacts('theme', [style]);
  validateReleaseArtifacts('theme', [{ ...style, minAppVersion: '1.40.0' }], style.url);
});

test('checks the artifact pathname rather than a query or fragment', () => {
  assert.throws(() => validateReleaseArtifacts('extension', [style]), /expected a .js artifact/);
  for (const ending of ['download?file=theme.css', 'theme.zip#theme.js']) {
    assert.throws(() => validateReleaseArtifacts('theme', [{ ...style, url: `https://example.com/${ending}` }]), /artifact URL/);
  }
});

test('requires a CSS-capable minimum for every CSS release', () => {
  for (const minAppVersion of [undefined, '1.9.0', '1.38.0-beta.1']) {
    assert.throws(() => validateReleaseArtifacts('theme', [style, { ...style, minAppVersion }]), /minAppVersion 1.38.0/);
  }
});

test('rejects mixed release history and switches that replace all published history', () => {
  assert.throws(() => validateReleaseArtifacts('theme', [style, script]), /changing artifact format/);
  assert.throws(() => validateReleaseArtifacts('theme', [style], script.url), /changing artifact format/);
  assert.throws(() => validateReleaseArtifacts('theme', [script], style.url), /changing artifact format/);
});

test('source and feed schemas accept CSS only for themes with a minimum app version', () => {
  const ajv = new Ajv({ strict: false });
  addFormats(ajv);

  const schema = name => ajv.compile(JSON.parse(readFileSync(new URL(`../schemas/${name}.schema.json`, import.meta.url), 'utf8')));
  const theme = schema('theme');
  const extension = schema('extension');
  const index = schema('index');
  const entry = { id: 'paper', name: 'Paper', description: 'Paper theme', author: 'Example', homepage: 'https://example.com' };
  const palette = { colorScheme: 'light', colorPatterns: ['#fff,#000'] };
  const latest = { ...style, sha256: 'a'.repeat(64) };
  const { minAppVersion, ...withoutMinimum } = latest;
  const feed = (category, release) => ({ schemaVersion: 1, extensions: [{ ...entry, ...palette, category, latest: release }] });

  assert.equal(theme({ ...entry, ...palette, versions: [latest] }), true);
  assert.equal(theme({ ...entry, ...palette, versions: [withoutMinimum] }), false);
  assert.equal(extension({ ...entry, versions: [latest] }), false);
  assert.equal(index(feed('theme', latest)), true);
  assert.equal(index(feed('theme', withoutMinimum)), false);
  assert.equal(index(feed('extension', latest)), false);
});

test('a local build is not a published format baseline', context => {
  const root = mkdtempSync(join(tmpdir(), 'registry-build-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL('../scripts', import.meta.url), join(root, 'scripts'), { recursive: true });
  for (const dir of ['schemas', 'node_modules']) {
    symlinkSync(new URL(`../${dir}`, import.meta.url), join(root, dir), 'dir');
  }

  mkdirSync(join(root, 'themes'));
  const writeTheme = release => writeFileSync(join(root, 'themes', 'paper.json'), JSON.stringify({
    id: 'paper', name: 'Paper', description: 'Paper theme', author: 'Example', homepage: 'https://example.com',
    colorScheme: 'light', colorPatterns: ['#fff,#000'], versions: [{ ...release, sha256: 'a'.repeat(64) }],
  }));

  const build = env => spawnSync(process.execPath, ['scripts/build.mjs'], {
    cwd: root, encoding: 'utf8', env: { CHECK_INTEGRITY: 'false', ...env },
  });

  writeTheme(script);
  const initial = build();
  assert.equal(initial.status, 0, initial.stderr);
  cpSync(join(root, 'index.json'), join(root, 'published.json'));

  writeTheme(style);
  const local = build();
  assert.equal(local.status, 0, local.stderr);

  const published = build({ REGISTRY_BASE_INDEX: 'published.json' });
  assert.equal(published.status, 1, published.stderr);
  assert.match(published.stderr, /changing artifact format/);
});

test('rejects HTML downloads without requiring a CSS MIME type', () => {
  const stylesheet = Buffer.from('/* paper */\n.cm-editor { color: #333; }');
  for (const type of ['text/css', 'application/octet-stream', 'text/plain', null]) {
    assert.equal(isHTMLDownload(type, stylesheet), false);
  }

  assert.equal(isHTMLDownload('text/html; charset=utf-8', Buffer.from('Not a stylesheet')), true);
  assert.equal(isHTMLDownload('text/plain', Buffer.from('\uFEFF\n<!DOCTYPE html><html lang="en">')), true);
  assert.equal(isHTMLDownload(null, Buffer.from('<html lang="en">')), true);

  const comment = `<!-- ${'license '.repeat(160)} -->`;
  assert.equal(isHTMLDownload('text/plain', Buffer.from(`${comment}\n<!DOCTYPE html>`)), true);
  assert.equal(isHTMLDownload(null, Buffer.from(`<?xml version="1.0"?>\n${comment}\n<html>`)), true);
  assert.equal(isHTMLDownload('text/plain', Buffer.from(`${comment}\n.cm-editor { color: red }`)), false);
});

test('finds a matching GitHub Release asset', () => {
  const assets = [
    { name: 'example.js', browser_download_url: 'https://github.com/MarkEdit-app/example/releases/download/v2.0.0/example.js' },
  ];
  assert.equal(releaseAssetURL(assets, 'example.js'), assets[0].browser_download_url);
  assert.equal(releaseAssetURL(assets, 'other.js'), undefined);
});

test('updates a shorthand raw tag', () => {
  const url = new URL('https://raw.githubusercontent.com/MarkEdit-app/example/v1.0.0/dist/example.js');
  assert.equal(
    updateRawReleaseURL(url, 'v2.0.0'),
    'https://raw.githubusercontent.com/MarkEdit-app/example/v2.0.0/dist/example.js'
  );
});

test('updates a fully qualified raw tag ref', () => {
  const url = new URL('https://raw.githubusercontent.com/MarkEdit-app/example/refs/tags/v1.0.0/dist/example.js');
  assert.equal(
    updateRawReleaseURL(url, 'v2.0.0'),
    'https://raw.githubusercontent.com/MarkEdit-app/example/refs/tags/v2.0.0/dist/example.js'
  );
});
