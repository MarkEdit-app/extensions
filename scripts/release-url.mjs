import { extname } from 'node:path/posix';
import { lt as semverLessThan } from 'semver';

export function validateReleaseArtifacts(category, versions, publishedURL) {
  let format = publishedURL && extname(new URL(publishedURL).pathname);
  for (const { version, url, minAppVersion } of versions) {
    const suffix = extname(new URL(url).pathname);
    if (suffix !== '.js' && !(category === 'theme' && suffix === '.css')) {
      throw new Error(`${version}: expected a ${category === 'theme' ? '.js or .css' : '.js'} artifact URL`);
    }

    if (suffix === '.css' && (!minAppVersion || semverLessThan(minAppVersion, '1.38.0'))) {
      throw new Error(`${version}: CSS themes require minAppVersion 1.38.0 or later`);
    }

    if (format && suffix !== format) {
      throw new Error(`${version}: changing artifact format under the same id is not supported yet`);
    }

    format = suffix;
  }
}

export function isHTMLDownload(contentType, bytes) {
  const mime = contentType?.split(';', 1)[0].trim().toLowerCase();
  if (mime === 'text/html' || mime === 'application/xhtml+xml') {
    return true;
  }

  const document = bytes.toString('utf8').trimStart()
    .replace(/^(?:<!--[\s\S]*?-->\s*|<\?xml\s[\s\S]*?\?>\s*)+/i, '');
  return /^<(?:!doctype\s+html\b|html\b|head\b|body\b)/i.test(document);
}

export function releaseAssetURL(assets, assetName) {
  return assets?.find((asset) => asset.name === assetName)?.browser_download_url;
}

export function updateRawReleaseURL(currentURL, tag) {
  if (currentURL.hostname !== 'raw.githubusercontent.com') {
    return undefined;
  }

  const parts = currentURL.pathname.split('/').filter(Boolean);
  if (parts.length < 4) {
    return undefined;
  }

  const tagIndex = parts.length >= 6 && parts[2] === 'refs' && parts[3] === 'tags' ? 4 : 2;
  parts[tagIndex] = tag;
  currentURL.pathname = `/${parts.join('/')}`;
  return currentURL.toString();
}
