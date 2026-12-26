import assert from 'node:assert/strict';
import test from 'node:test';
import { renderGallery } from '../scripts/lib/gallery.mjs';

function sectionLinks(html, id) {
  const section = html.split(`<section id="${id}"`)[1].split('</section>')[0];
  return [...section.matchAll(/class="permalink" href="#([^"]+)"/g)].map(match => match[1]);
}

test('gallery includes search metadata in the document head', () => {
  const html = renderGallery({
    generatedAt: '2026-08-12T02:00:00Z',
    extensions: [],
  });

  const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1];
  assert.ok(head);
  assert.match(head, /<title>MarkEdit Extensions<\/title>/);
  assert.match(head, /<meta name="description" content="Browse and install curated extensions and themes for MarkEdit, the Markdown editor for macOS\. Customize your editor with plugins, previews, and color themes\.">/);
  assert.match(head, /<link rel="canonical" href="https:\/\/markedit-app\.github\.io\/extensions\/">/);
});

test('version label tooltip combines release date and notes', () => {
  const html = renderGallery({
    generatedAt: '2026-08-12T02:00:00Z',
    extensions: [{
      id: 'sample',
      name: 'Sample',
      description: 'Sample extension.',
      author: 'Author',
      homepage: 'https://example.com',
      category: 'extension',
      latest: {
        version: '1.0.0',
        date: '2026-08-12T02:00:00Z',
        notes: 'Fix "quotes" & more.',
      },
    }],
  });

  assert.match(html, /<span class="ver" title="Aug 12, 2026 UTC: Fix &quot;quotes&quot; &amp; more\." data-date="2026-08-12T02:00:00Z" data-notes="Fix &quot;quotes&quot; &amp; more\.">v1\.0\.0<\/span>/);
});

test('dual-file themes display and sort by the CSS release while keeping ID-based installation', () => {
  const theme = {
    name: 'Theme', description: 'Theme', author: 'Author', homepage: 'https://example.com', category: 'theme',
    latest: { version: '1.0.0', date: '2026-08-12T00:00:00Z', notes: 'Legacy release.' },
  };

  const html = renderGallery({
    generatedAt: '2026-08-20T00:00:00Z',
    extensions: [
      { ...theme, id: 'other', latest: { ...theme.latest, date: '2026-08-15T00:00:00Z' } },
      { ...theme, id: 'dual', latestCss: { version: '2.0.0', date: '2026-08-20T00:00:00Z', notes: 'CSS release.' } },
    ],
  });

  assert.deepEqual([...html.matchAll(/<article id="([^"]+)"/g)].map(match => match[1]), ['dual', 'other']);
  assert.match(html, /title="Aug 20, 2026 UTC: CSS release\."[^>]*>v2\.0\.0<\/span>/);
  assert.ok(html.includes('href="markedit://install-extension?id=dual"'));
});

test('Discover and Featured have independent ordering and link to unique category anchors', () => {
  const entry = (id, fields = {}) => ({
    id,
    name: fields.name ?? id,
    description: 'Description',
    author: 'Author',
    homepage: 'https://example.com',
    category: fields.category ?? 'extension',
    addedDate: fields.addedDate,
    featured: fields.featured,
    latest: {
      version: '1.0.0',
      date: fields.releaseDate,
    },
  });

  const html = renderGallery({
    generatedAt: '2026-08-18T02:00:00Z',
    extensions: [
      entry('theme', { category: 'theme', featured: true, releaseDate: '2026-08-18T02:00:00Z' }),
      entry('theme-10', { name: 'Theme 10', category: 'theme' }),
      entry('same-z', { name: 'Same' }),
      entry('newer', { addedDate: '2026-08-10T00:00:00Z' }),
      entry('featured', { featured: true, addedDate: '2026-08-01T00:00:00Z' }),
      entry('theme-2', { name: 'Theme 2', category: 'theme' }),
      entry('updated', { addedDate: '2026-07-01T00:00:00Z', releaseDate: '2026-08-12T00:00:00Z' }),
      entry('same-a', { name: 'Same' }),
      entry('older', { featured: false, addedDate: '2026-08-01T00:00:00Z' }),
    ],
  });

  assert.deepEqual(sectionLinks(html, 'group-discover'), ['theme', 'updated', 'newer', 'featured', 'older']);
  assert.deepEqual(sectionLinks(html, 'group-featured'), ['featured', 'theme']);

  const ids = [...html.matchAll(/<article id="([^"]+)" class="card">/g)].map((match) => match[1]);
  assert.deepEqual(ids, [
    'theme',
    'theme-2',
    'theme-10',
    'featured',
    'updated',
    'newer',
    'older',
    'same-a',
    'same-z',
  ]);

  assert.match(html, /<footer>\s*Total: 9\b/);
});

test('Category dropdown keeps Discover, Featured and Themes before populated extension groups', () => {
  const entries = [
    ['paper', 'theme'], ['paste', 'extension', 'editing'], ['writer', 'extension', 'writing'],
    ['formatter', 'extension', 'editing'], ['legacy', 'extension'], ['future', 'extension', 'unknown'],
  ];

  const html = renderGallery({
    generatedAt: '2026-12-06T00:00:00Z',
    extensions: entries.map(([id, category, group]) => ({
      id, category, group, name: id, description: id, author: 'Author', homepage: 'https://example.com', latest: { version: '1' },
    })),
  });

  const header = html.match(/<header>([\s\S]*?)<\/header>/)[1];
  const menu = header.match(/<select class="jump" aria-label="Jump to category">([\s\S]*?)<\/select>/)[1];
  const sections = [...html.matchAll(/<section id="([^"]+)" class="group">([\s\S]*?)<\/section>/g)];
  assert.deepEqual(sections.map(([, id, body]) => [id, [...body.matchAll(/<article id="([^"]+)"/g)].map(match => match[1])]), [
    ['group-discover', []], ['group-featured', []], ['themes', ['paper']],
    ['group-editing', ['formatter', 'paste']], ['group-writing', ['writer']], ['group-utility', ['future', 'legacy']],
  ]);

  assert.match(menu, /<option value="" selected disabled>Category<\/option>/);
  assert.deepEqual([...menu.matchAll(/<option value="([^"]+)">[^<]*\((\d+)\)<\/option>/g)].map(match => match.slice(1)),
    [['group-discover', '0'], ['group-featured', '0'], ['themes', '1'], ['group-editing', '2'], ['group-writing', '1'], ['group-utility', '2']]);
  assert.ok(header.indexOf('</select>') < header.indexOf('class="submit"'));
  assert.match(html, /<footer>\s*Total: 6\b/);
});
