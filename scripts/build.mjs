#!/usr/bin/env node

// Validates extensions/*.json and themes/*.json, builds index.json, and renders site/.
// Gallery templates and static assets live in ./templates/ and ./assets/.
// Set CHECK_INTEGRITY=false to skip network downloads (schema-only).

import { cpSync, readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, basename } from 'node:path';
import { renderGallery } from './lib/gallery.mjs';
import { normalizeRegistryVersion, registryDate, stampRegistryMetadata } from './registry-date.mjs';
import { isHTMLDownload, validateReleaseArtifacts } from './release-url.mjs';
import { compare as compareSemver, valid as validSemver } from 'semver';

import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const schemasDir = join(root, 'schemas');
const assetsDir = join(root, 'scripts', 'assets');
const checkIntegrity = process.env.CHECK_INTEGRITY !== 'false';
const checkInDate = process.env.STAMP_DATES === 'true' ? registryDate() : undefined;
const maxVersions = 5;
const requestTimeout = 30_000;

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

const readJSON = (filePath) => JSON.parse(readFileSync(filePath, 'utf8'));
const validateIndex = ajv.compile(readJSON(join(schemasDir, 'index.schema.json')));
const indexPath = join(root, 'index.json');
const baseIndexPath = process.env.REGISTRY_BASE_INDEX;
const publishedEntries = new Map((baseIndexPath ? readJSON(baseIndexPath).extensions : [])
  .map(entry => [entry.id, entry]));

function indexRelease(release) {
  const { notes, ...fields } = normalizeRegistryVersion(release);
  return notes == null ? fields : { ...fields, notes };
}

// Each source folder maps to one category; the schema is picked accordingly.
const sources = [
  { category: 'extension', dir: join(root, 'extensions'), validate: ajv.compile(readJSON(join(schemasDir, 'extension.schema.json'))) },
  { category: 'theme', dir: join(root, 'themes'), validate: ajv.compile(readJSON(join(schemasDir, 'theme.schema.json'))) },
];

const errors = [];
const onError = (message) => errors.push(message);

const seenIds = new Set();
const entries = [];
const verifyTargets = [];

for (const { category, dir, validate } of sources) {
  const files = existsSync(dir)
    ? readdirSync(dir).filter((name) => name.endsWith('.json')).sort()
    : [];

  for (const file of files) {
    let data;
    try {
      data = readJSON(join(dir, file));
    } catch (error) {
      onError(`${file}: invalid JSON - ${error.message}`);
      continue;
    }

    if (!validate(data)) {
      for (const error of validate.errors) {
        onError(`${file}: ${error.instancePath || '/'} ${error.message}`);
      }

      continue;
    }

    const allVersions = [...data.versions, ...(data.cssVersions ?? [])];
    const invalidVersions = allVersions.filter(({ version }) => validSemver(version) === null);
    for (const { version } of invalidVersions) {
      onError(`${file}: invalid semantic version "${version}"`);
    }

    const invalidMinimums = allVersions.filter(({ minAppVersion }) =>
      minAppVersion !== undefined && validSemver(minAppVersion) === null
    );

    for (const { minAppVersion } of invalidMinimums) {
      onError(`${file}: invalid minimum app version "${minAppVersion}"`);
    }

    if (invalidVersions.length > 0 || invalidMinimums.length > 0) {
      continue;
    }

    try {
      const published = publishedEntries.get(data.id);
      validateReleaseArtifacts(category, data.versions, published?.latest.url);

      if (data.cssVersions !== undefined) {
        validateReleaseArtifacts(category, data.cssVersions, published?.latestCss?.url);
      }
    } catch (error) {
      onError(`${file}: ${error.message}`);
      continue;
    }

    const expectedId = basename(file, '.json');
    if (data.id !== expectedId) {
      onError(`${file}: id "${data.id}" must equal the filename "${expectedId}"`);
    }

    if (seenIds.has(data.id)) {
      onError(`duplicate id "${data.id}"`);
    }

    seenIds.add(data.id);

    const versionKeys = ['versions', 'cssVersions'].filter(key => data[key] !== undefined);
    let sourceChanged = false;
    for (const key of versionKeys) {
      const sorted = [...data[key]].sort((a, b) => compareSemver(b.version, a.version));
      sourceChanged = JSON.stringify(data[key]) !== JSON.stringify(sorted) || sourceChanged;
      data[key] = sorted;
    }

    if (checkInDate !== undefined && stampRegistryMetadata(data, checkInDate)) {
      sourceChanged = true;
    }

    // Keep each history independently so CSS releases never displace the JavaScript fallback.
    for (const key of versionKeys) {
      const versions = data[key];
      if (versions.length > maxVersions) {
        versions.length = maxVersions;
        sourceChanged = true;
      }

      const normalized = versions.map(normalizeRegistryVersion);
      if (JSON.stringify(versions) !== JSON.stringify(normalized)) {
        data[key] = normalized;
        sourceChanged = true;
      }

      for (const version of data[key]) {
        verifyTargets.push({ id: data.id, version });
      }
    }

    if (sourceChanged) {
      writeFileSync(join(dir, file), `${JSON.stringify(data, null, 2)}\n`);
    }

    // category is derived from the folder, not stored in the source file.
    const { $schema, versions: _history, cssVersions: _cssHistory, ...fields } = data;
    const entry = { ...fields, category, latest: indexRelease(data.versions[0]) };
    if (category === 'extension') {
      entry.group = data.group ?? 'utility';
    }

    if (data.cssVersions !== undefined) {
      entry.latestCss = indexRelease(data.cssVersions[0]);
    }

    entries.push(entry);
  }
}

if (checkIntegrity) {
  for (const { id, version } of verifyTargets) {
    try {
      const response = await fetch(version.url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(requestTimeout),
      });

      if (!response.ok) {
        onError(`${id}@${version.version}: ${version.url} returned ${response.status}`);
        continue;
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      if (new URL(version.url).pathname.endsWith('.css') && isHTMLDownload(response.headers.get('content-type'), buffer)) {
        onError(`${id}@${version.version}: expected a stylesheet, but ${version.url} returned HTML`);
        continue;
      }

      const hash = createHash('sha256').update(buffer).digest('hex');
      if (hash.toLowerCase() !== version.sha256.toLowerCase()) {
        onError(`${id}@${version.version}: ${version.url} sha256 mismatch (declared ${version.sha256}, actual ${hash})`);
      }
    } catch (error) {
      onError(`${id}@${version.version}: ${version.url} fetch failed - ${error.message}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`\nRegistry validation failed (${errors.length}):`);
  for (const message of errors) {
    console.error(`  - ${message}`);
  }

  process.exit(1);
}

entries.sort((a, b) => a.id.localeCompare(b.id));
const indexData = {
  schemaVersion: 1,
  extensions: entries
};

if (!validateIndex(indexData)) {
  console.error('Generated index.json failed schema:');
  for (const error of validateIndex.errors) {
    console.error(`  - ${error.instancePath || '/'} ${error.message}`);
  }

  process.exit(1);
}

writeFileSync(indexPath, `${JSON.stringify(indexData, null, 2)}\n`);
mkdirSync(join(root, 'site'), { recursive: true });
writeFileSync(join(root, 'site', 'index.html'), renderGallery({ ...indexData, generatedAt: new Date().toISOString() }));
cpSync(assetsDir, join(root, 'site'), { recursive: true });

const extensionCount = entries.filter((entry) => entry.category === 'extension').length;
const themeCount = entries.length - extensionCount;
console.log(`Built index.json and site/ (${extensionCount} extensions, ${themeCount} themes).`);
