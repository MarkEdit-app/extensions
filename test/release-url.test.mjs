import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

  const legacy = { ...script, sha256: 'b'.repeat(64) };
  const dual = { ...entry, ...palette, versions: [legacy], cssVersions: [latest] };

  assert.equal(theme(dual), true);
  assert.equal(theme({ ...dual, versions: [latest] }), false);
  assert.equal(theme({ ...dual, cssVersions: [legacy] }), false);
  assert.equal(theme({ ...dual, cssVersions: [withoutMinimum] }), false);

  const dualFeed = { schemaVersion: 1, extensions: [{ ...entry, ...palette, category: 'theme', latest: legacy, latestCss: latest }] };
  assert.equal(index(dualFeed), true);
  assert.equal(index({ ...dualFeed, extensions: [{ ...dualFeed.extensions[0], category: 'extension' }] }), false);
  assert.equal(index({ ...dualFeed, extensions: [{ ...dualFeed.extensions[0], latest }] }), false);
});

test('build emits extension groups, defaults to utility, and leaves themes ungrouped', context => {
  const root = temporaryRegistry(context);
  mkdirSync(join(root, 'extensions'));

  const writeEntry = (dir, id, fields) => writeFileSync(join(root, dir, `${id}.json`), JSON.stringify({
    id, name: id, description: 'Example', author: 'Example', homepage: 'https://example.com',
    versions: [{ ...script, sha256: 'a'.repeat(64) }], ...fields,
  }));

  const build = () => spawnSync(process.execPath, ['scripts/build.mjs'], {
    cwd: root, encoding: 'utf8', env: { CHECK_INTEGRITY: 'false' },
  });

  const palette = { colorScheme: 'light', colorPatterns: ['#fff'] };
  writeEntry('extensions', 'outline', { group: 'navigation' });
  writeEntry('extensions', 'tools', {});
  writeEntry('themes', 'paper', palette);

  const result = build();
  assert.equal(result.status, 0, result.stderr);

  const { extensions } = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'));
  assert.deepEqual(extensions.map(({ id, group }) => [id, group]), [
    ['outline', 'navigation'], ['paper', undefined], ['tools', 'utility'],
  ]);

  writeEntry('extensions', 'outline', { group: 'navigaton' });
  writeEntry('themes', 'paper', { ...palette, group: 'display' });

  const invalid = build();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /outline\.json: \/group/);
  assert.match(invalid.stderr, /paper\.json: .*additional properties/);
});

test('source and feed schemas allow optional SF Symbol names only on extensions', () => {
  const ajv = new Ajv({ strict: false });
  addFormats(ajv);
  const schema = name => ajv.compile(JSON.parse(readFileSync(new URL(`../schemas/${name}.schema.json`, import.meta.url), 'utf8')));
  const index = schema('index');
  const latest = { ...script, sha256: 'a'.repeat(64) };

  for (const category of ['extension', 'theme']) {
    const validate = schema(category);
    const entry = { id: 'preview', name: 'Preview', description: 'Example', author: 'Example', homepage: 'https://example.com' };
    const palette = category === 'theme' ? { colorScheme: 'light', colorPatterns: ['#fff'] } : {};
    for (const [fields, valid] of [
      [{}, true],
      [{ icon: 'rectangle.split.2x1' }, category === 'extension'],
      [{ icon: ' ' }, false],
      [{ icon: 'a..b' }, false],
      [{ icon: 42 }, false],
    ]) {
      const metadata = { ...entry, ...palette, ...fields };
      assert.equal(validate({ ...metadata, versions: [latest] }), valid);
      assert.equal(index({ schemaVersion: 1, extensions: [{ ...metadata, category, latest }] }), valid);
    }
  }
});

test('source and feed schemas validate keyword format and length', () => {
  const ajv = new Ajv({ strict: false });
  addFormats(ajv);

  const schema = name => ajv.compile(JSON.parse(readFileSync(new URL(`../schemas/${name}.schema.json`, import.meta.url), 'utf8')));
  const index = schema('index');
  const latest = { ...script, sha256: 'a'.repeat(64) };
  const cases = [
    ['preview', true],
    ['live preview,reading mode', true],
    [' preview , reading mode ', true],
    ['\u9884\u89c8, caf\u00e9', true],
    ['a'.repeat(256), true],
    ['a'.repeat(257), false],
    ['', false],
    [' \t\n ', false],
    [',preview', false],
    ['preview,', false],
    ['preview,,markdown', false],
    ['preview, \t ,markdown', false],
  ];

  for (const category of ['extension', 'theme']) {
    const validate = schema(category);
    for (const [keywords, valid] of cases) {
      const entry = {
        id: 'sample', name: 'Sample', description: 'Example', author: 'Example', homepage: 'https://example.com',
        keywords,
        ...(category === 'theme' ? { colorScheme: 'light', colorPatterns: ['#fff'] } : {}),
      };

      assert.equal(validate({ ...entry, versions: [latest] }), valid, `${category} source: ${JSON.stringify(keywords)}`);
      assert.equal(index({ schemaVersion: 1, extensions: [{ ...entry, category, latest }] }), valid, `${category} feed: ${JSON.stringify(keywords)}`);
    }
  }
});

test('build preserves optional string keywords for extensions and themes', context => {
  const root = temporaryRegistry(context);
  mkdirSync(join(root, 'extensions'));

  const keywords = 'preview, Live Preview, reading mode';
  const writeEntry = (category, id, fields) => writeFileSync(join(root, `${category}s`, `${id}.json`), JSON.stringify({
    id, name: id, description: 'Example', author: 'Example', homepage: 'https://example.com',
    versions: [{ ...script, sha256: 'a'.repeat(64) }],
    ...(category === 'theme' ? { colorScheme: 'light', colorPatterns: ['#fff'] } : {}),
    ...fields,
  }));

  const build = () => spawnSync(process.execPath, ['scripts/build.mjs'], {
    cwd: root, encoding: 'utf8', env: { CHECK_INTEGRITY: 'false' },
  });

  for (const category of ['extension', 'theme']) {
    writeEntry(category, `${category}-keywords`, { keywords });
    writeEntry(category, `${category}-plain`, {});
  }

  const result = build();
  assert.equal(result.status, 0, result.stderr);

  const { extensions } = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'));
  for (const category of ['extension', 'theme']) {
    assert.equal(extensions.find(entry => entry.id === `${category}-keywords`).keywords, keywords);
    assert.equal(Object.hasOwn(extensions.find(entry => entry.id === `${category}-plain`), 'keywords'), false);
  }

  for (const invalidKeywords of [['preview', 'markdown'], 42, null]) {
    for (const category of ['extension', 'theme']) {
      writeEntry(category, `${category}-keywords`, { keywords: invalidKeywords });
    }

    const invalid = build();
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /extension-keywords\.json: \/keywords must be string/);
    assert.match(invalid.stderr, /theme-keywords\.json: \/keywords must be string/);
  }
});

test('published formats stay stable while CSS alternatives get an independent history', context => {
  const root = temporaryRegistry(context);
  const writeTheme = (release, cssVersions) => writeFileSync(join(root, 'themes', 'paper.json'), JSON.stringify({
    id: 'paper', name: 'Paper', description: 'Paper theme', author: 'Example', homepage: 'https://example.com',
    colorScheme: 'light', colorPatterns: ['#fff,#000'], versions: [{ ...release, sha256: 'a'.repeat(64) }],
    ...(cssVersions === undefined ? {} : { cssVersions }),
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

  writeTheme(script, Array.from({ length: 6 }, (_, index) => ({
    ...style, version: `${index + 2}.0.0`, sha256: 'b'.repeat(64),
  })));

  const dual = build({ REGISTRY_BASE_INDEX: 'published.json' });
  assert.equal(dual.status, 0, dual.stderr);

  const feed = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'));
  const previous = JSON.parse(readFileSync(join(root, 'published.json'), 'utf8'));
  assert.equal(feed.schemaVersion, 1);
  assert.deepEqual(feed.extensions[0].latest, previous.extensions[0].latest);
  assert.equal(feed.extensions[0].latestCss.version, '7.0.0');

  const source = JSON.parse(readFileSync(join(root, 'themes', 'paper.json'), 'utf8'));
  assert.equal(source.versions.length, 1);
  assert.deepEqual(source.cssVersions.map(release => release.version), ['7.0.0', '6.0.0', '5.0.0', '4.0.0', '3.0.0']);

  writeTheme(script, [{ ...style, minAppVersion: '1.37.0', sha256: 'b'.repeat(64) }]);
  const incompatible = build();
  assert.equal(incompatible.status, 1, incompatible.stderr);
  assert.match(incompatible.stderr, /minAppVersion 1.38.0/);
});

test('official CSS releases preserve the JavaScript fallback and verify both files', context => {
  const root = temporaryRegistry(context);
  const prefix = 'https://github.com/MarkEdit-app/paper/releases/download';
  const hash = value => createHash('sha256').update(value).digest('hex');
  const legacy = { ...script, url: `${prefix}/v1.0.0/paper.js`, sha256: hash('legacy') };
  const sourcePath = join(root, 'themes', 'paper.json');
  writeFileSync(sourcePath, JSON.stringify({
    id: 'paper', author: 'MarkEdit-app', homepage: 'https://github.com/MarkEdit-app/paper', versions: [legacy],
    name: 'Paper', description: 'Paper theme', colorScheme: 'light', colorPatterns: ['#fff,#123'],
  }));

  const css = '.cm-editor { color: #123; }';
  const mock = join(root, 'fetch.mjs');
  writeFileSync(mock, `
    globalThis.fetch = async url => {
      if (url === 'https://api.github.com/repos/MarkEdit-app/paper/releases/latest') {
        const tag = 'v' + (process.env.RELEASE_VERSION ?? '2.0.0');
        return Response.json({
          tag_name: tag,
          body: 'CSS release.',
          assets: (process.env.NO_ASSETS ? [] : process.env.CSS_ONLY ? ['css'] : ['js', 'css']).map(ext => {
            const name = ext === 'css' ? (process.env.CSS_NAME ?? 'paper.css') : 'paper.js';
            return { name, browser_download_url: '${prefix}/' + tag + '/' + name };
          }),
        });
      }
      if (url === '${prefix}/v1.0.0/paper.js' || url === '${prefix}/v2.0.0/paper.js') return new Response('legacy');
      if ([
        '${prefix}/v2.0.0/paper.css', '${prefix}/v2.0.0/palette.css', '${prefix}/v3.0.0/palette.css',
        'https://raw.githubusercontent.com/MarkEdit-app/paper/v3.0.0/dist/palette.css',
        'https://raw.githubusercontent.com/MarkEdit-app/paper/v4.0.0/dist/palette.css',
      ].includes(url)) {
        return new Response(process.env.BAD_CSS ? 'changed' : ${JSON.stringify(css)});
      }

      throw new Error('Unexpected request: ' + url);
    };
  `);

  const update = (env = {}) => spawnSync(process.execPath, ['--import', mock, 'scripts/update-official.mjs'], {
    cwd: root, encoding: 'utf8', env, timeout: 10_000,
  });
  const result = update({ CSS_ONLY: '1' });
  assert.equal(result.status, 0, result.stderr);

  const updated = JSON.parse(readFileSync(sourcePath, 'utf8'));
  assert.deepEqual(updated.versions, [legacy]);
  assert.deepEqual(updated.cssVersions, [{
    version: '2.0.0', url: `${prefix}/v2.0.0/paper.css`, sha256: hash(css), minAppVersion: '1.38.0', notes: 'CSS release.',
  }]);

  const repeated = update();
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.deepEqual(JSON.parse(readFileSync(sourcePath, 'utf8')), updated);

  updated.cssVersions[0].url = `${prefix}/v2.0.0/palette.css`;
  writeFileSync(sourcePath, JSON.stringify(updated));

  const next = update({ CSS_ONLY: '1', CSS_NAME: 'palette.css', RELEASE_VERSION: '3.0.0' });
  assert.equal(next.status, 0, next.stderr);

  const renamed = JSON.parse(readFileSync(sourcePath, 'utf8'));
  assert.deepEqual(renamed.versions, [legacy]);
  assert.equal(renamed.cssVersions[0].url, `${prefix}/v3.0.0/palette.css`);

  renamed.cssVersions[0].url = 'https://raw.githubusercontent.com/MarkEdit-app/paper/v3.0.0/dist/palette.css';
  writeFileSync(sourcePath, JSON.stringify(renamed));

  const raw = update({ NO_ASSETS: '1', RELEASE_VERSION: '4.0.0' });
  assert.equal(raw.status, 0, raw.stderr);

  const rawUpdated = JSON.parse(readFileSync(sourcePath, 'utf8'));
  assert.deepEqual(rawUpdated.versions, [legacy]);
  assert.equal(rawUpdated.cssVersions[0].url, 'https://raw.githubusercontent.com/MarkEdit-app/paper/v4.0.0/dist/palette.css');

  const build = env => spawnSync(process.execPath, ['--import', mock, 'scripts/build.mjs'], {
    cwd: root, encoding: 'utf8', env: { CHECK_INTEGRITY: 'true', ...env }, timeout: 10_000,
  });

  const verified = build();
  assert.equal(verified.status, 0, verified.stderr);

  const mismatch = build({ BAD_CSS: '1' });
  assert.equal(mismatch.status, 1, mismatch.stderr);
  assert.match(mismatch.stderr, /palette\.css sha256 mismatch/);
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

function temporaryRegistry(context) {
  const root = mkdtempSync(join(tmpdir(), 'registry-build-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL('../scripts', import.meta.url), join(root, 'scripts'), { recursive: true });
  for (const dir of ['schemas', 'node_modules']) {
    symlinkSync(new URL(`../${dir}`, import.meta.url), join(root, dir), 'dir');
  }

  mkdirSync(join(root, 'themes'));
  return root;
}
