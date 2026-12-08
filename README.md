# MarkEdit Extension Registry

A curated index of extensions for [MarkEdit](https://github.com/MarkEdit-app/MarkEdit).

## What's here

- [extensions/](/extensions/)\<id\>.json: one entry per extension (the source of truth). Extensions change the editor's behavior.
- [themes/](/themes/)\<id\>.json: one entry per theme. Themes change the editor's styling.
- [index.json](/index.json): the generated feed the app reads. Do not edit by hand.
- [schemas/](/schemas/): JSON Schemas for `extensions`, `themes`, and `index.json`.
- **site/**: the generated gallery, published to [GitHub Pages](https://markedit-app.github.io/extensions/). Generated, not committed.

The folder an entry lives in determines its kind, so an entry's `category` (`extension` or `theme`) is derived from the folder, not stored in the file. In most cases, adding or updating an entry only requires changes under `extensions/` or `themes/`.

## Entry format

```json
{
  "$schema": "https://github.com/MarkEdit-app/extensions/raw/refs/heads/main/schemas/extension.schema.json",
  "id": "markedit-preview",
  "group": "display",
  "icon": "eye",
  "name": "Markdown View Modes",
  "description": "Edit with hidden syntax or preview Markdown side by side or as an overlay.",
  "keywords": "preview, live preview, reading mode",
  "author": "MarkEdit-app",
  "homepage": "https://github.com/MarkEdit-app/MarkEdit-preview",
  "addedDate": "2026-07-09T11:00:00Z",
  "versions": [
    {
      "version": "1.8.1",
      "date": "2026-07-09T11:00:00Z",
      "url": "https://github.com/MarkEdit-app/MarkEdit-preview/releases/download/v1.8.1/markedit-preview.js",
      "sha256": "1532295f78826ed78e161ffdc0c7fdcf307bf0ac4664fbf7eb50dc4c741be0c8",
      "notes": "Initial release."
    }
  ]
}
```

- `id` is kebab-case and must equal the filename.
- `icon` (extensions only) is an optional [SF Symbol](https://developer.apple.com/sf-symbols/) name, such as `eye`. Choose a symbol available in macOS 26.0 that represents the extension's main task. Themes use a fixed icon and must omit this field.
- `keywords` is a comma-separated string of nonblank search terms, up to 256 characters.
- `addedDate` is the UTC hour when the entry was first checked into the registry. The publish workflow adds it after merge.
- `versions` lists builds newest-first; the newest becomes `latest` in `index.json`. Only the newest 5 are kept, every listed build is hash-checked. Existing JavaScript themes migrating to CSS can add `cssVersions`, described below.
- `date` is the UTC hour when the version was checked into the registry, carried into `latest`. The publish workflow adds it after merge.
- `url` points at one versioned file: `.js` for extensions, `.css` or `.js` for themes. Prefer a GitHub Release asset so downloads are counted.
- `sha256` pins the exact bytes at `url`.
- `minAppVersion` is the lowest MarkEdit version a build supports and is carried into `latest`. It defaults to `1.0.0` for JavaScript; every CSS release must explicitly specify `1.38.0` or later.
- `notes` (optional) is a short release note carried into `latest`; it defaults to `Initial release.` for a first submission.

### Extension groups

For entries under `extensions/`, `group` is optional but recommended. Choose one group by the main task a user would look for. For example, a PDF exporter belongs in `export` even if it uses a preview to generate its output. If omitted, the feed uses `utility`. Do not set `group` on themes; they already have their own category.

| Group | Use for |
| --- | --- |
| `editing` | Inserting, selecting, formatting, or transforming text and Markdown. |
| `writing` | Drafting, proofreading, and reviewing a document. |
| `navigation` | Moving around a document, between files, or through version history. |
| `display` | Changing how editor content is displayed or previewed. |
| `export` | Exporting documents or publishing them to another service. |
| `utility` | General-purpose tools and workflows that don't fit the groups above. |

### Themes

A theme only restyles the editor. For new themes, prefer a single stylesheet using [MarkEdit's CSS variables](https://github.com/MarkEdit-app/MarkEdit/wiki/Theming): no JavaScript framework, and installation and theme switching work without restarting MarkEdit. Existing [JavaScript themes](https://github.com/MarkEdit-app/MarkEdit-theming) remain supported with their own settings and restart requirement. Put either kind under [themes/](/themes/) and use `theme.schema.json`. Themes require two extra fields:

- `colorScheme` is `light`, `dark`, or `both`, the palettes the theme supports. Installed CSS themes appear alongside built-in themes in Settings, and installation selects them for their supported schemes. Updates preserve the user's selections.
- `colorPatterns` is a list of one or two palettes used for the illustrated preview in the gallery and Extension Manager. Each palette is a comma-separated list of up to six hex colors in this order: background, text, accent, keyword, string, and comment. Use one palette for `light` or `dark`; for `both`, provide the light palette first and the dark palette second.

CSS themes use GitHub Light or GitHub Dark as their internal base; users select only the CSS theme. Ship a self-contained stylesheet: do not rely on `@import`, external fonts or images, or files next to the stylesheet. Each submitted file is hash-checked. New CSS-only themes use `versions` normally; they do not need a JavaScript build or `cssVersions`.

For dual-palette CSS themes, use `prefers-color-scheme` queries. Selecting a palette sets the editor window's appearance, just like a built-in theme. Unregistered CSS files remain ordinary customization and do not appear in the theme pickers.

A CSS release uses the same `versions` format as JavaScript (replace the example URL and hash with your own):

```json
{
  "version": "1.0.0",
  "url": "https://example.com/releases/v1.0.0/paper.css",
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "minAppVersion": "1.38.0"
}
```

Example JavaScript theme entry:

```json
{
  "$schema": "https://github.com/MarkEdit-app/extensions/raw/refs/heads/main/schemas/theme.schema.json",
  "id": "markedit-theme-catppuccin",
  "name": "Catppuccin",
  "description": "Soothing pastel theme for MarkEdit.",
  "keywords": "pastel, latte, mocha",
  "author": "MarkEdit-app",
  "homepage": "https://github.com/MarkEdit-app/MarkEdit-theme-catppuccin",
  "addedDate": "2026-07-09T14:00:00Z",
  "colorScheme": "both",
  "colorPatterns": [
    "#eff1f5,#4c4f69,#1e66f5,#8839ef,#40a02b,#7c7f93",
    "#1e1e2e,#cdd6f4,#89b4fa,#cba6f7,#a6e3a1,#9399b2"
  ],
  "versions": [
    {
      "version": "1.0.0",
      "date": "2026-07-09T14:00:00Z",
      "url": "https://github.com/MarkEdit-app/MarkEdit-theme-catppuccin/releases/download/v1.0.0/markedit-theme-catppuccin.js",
      "sha256": "ae27ae2f81e5865028e8c1d7d1a87254a18097e78e9dfcda113ed6f7882614d6",
      "notes": "Initial release."
    }
  ]
}
```

### Migrating JavaScript themes to CSS

Use `cssVersions` when an existing JavaScript theme moves to CSS. Keep its ID and existing JavaScript `versions`, then add the CSS release history. Do not replace the JavaScript URLs in `versions` with CSS URLs.

```json
{
  "versions": [
    {
      "version": "1.1.0",
      "url": "https://example.com/releases/v1.1.0/paper.js",
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    }
  ],
  "cssVersions": [
    {
      "version": "2.0.0",
      "url": "https://example.com/releases/v2.0.0/paper.css",
      "sha256": "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
      "minAppVersion": "1.38.0"
    }
  ]
}
```

The generated feed keeps JavaScript in `latest` and adds CSS in `latestCss`, without changing `schemaVersion: 1`. Older apps continue to read `latest`; v1.38.0+ selects `latestCss` automatically and honors its `minAppVersion`. This is not a user-facing format choice, and a CSS download failure must not silently switch the installation back to JavaScript.

Both histories are validated, hash-checked, dated, and trimmed independently to five releases. The old JavaScript history can remain frozen; this preserves existing installations during migration, not an expectation of continued JavaScript development.

Continue publishing future CSS releases for that migrated ID in `cssVersions`. A theme that started as CSS-only, such as Ayu, uses only `versions` and `latest`.

For official theme migrations, automation initially detects a CSS release asset matching the legacy JavaScript filename, with `.css` in place of `.js`. Once `cssVersions` exists, it follows the declared CSS filename or configured tagged raw source. A CSS-only release keeps the existing JavaScript fallback without requiring a new JavaScript asset. If a JavaScript asset is also supplied, an unchanged bundle stays at its existing version. Keep the existing JavaScript release files available, but no new JavaScript build is needed for CSS updates.

The gallery displays the CSS release when available. Installation links remain ID-based so the app chooses its file. The registry only publishes release metadata: the app must consume `latestCss` and implement restart-required JavaScript-to-CSS migration. Registry tooling does not convert existing installations.

## Contributing

1. Add or update [extensions/](/extensions/)\<id\>.json (or [themes/](/themes/)\<id\>.json for a theme).
2. Compute the hash for each `url`:

   ```sh
   curl -fsSL -o file "<url>" && shasum -a 256 file
   ```

3. Open a pull request.

CI validates the schema, `id`/filename match, artifact format, CSS minimum app version, and SHA-256 of every listed download. On merge, [index.json](/index.json) and the [site](https://markedit-app.github.io/extensions/) are regenerated.

### Building locally

```sh
yarn install --frozen-lockfile
yarn build # validate + fetch + hash-check, then write index.json and site/
CHECK_INTEGRITY=false yarn build # schema-only, no downloads
```

## Review criteria

We review provenance and integrity: the source is identifiable, the `url` is HTTPS and reachable, and `sha256` matches. We also do a basic quality pass: the extension should do what it claims and must not be malicious, but we don't judge taste or completeness.
