export interface UpdateInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  changelog: string;
  isNewer: boolean;
}

export function compareSemver(a: string, b: string): number {
  const cleanA = (a ?? '').replace(/^v/i, '').trim();
  const cleanB = (b ?? '').replace(/^v/i, '').trim();
  const partsA = cleanA.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const partsB = cleanB.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function parseUpdateManifest(
  json: unknown,
  currentCode: number,
  currentName: string
): UpdateInfo {
  const obj = (json ?? {}) as Record<string, unknown>;

  // GitHub Releases API shape: { tag_name, body, assets: [{ browser_download_url, name }] }
  if (typeof obj.tag_name === 'string') {
    const versionName = obj.tag_name.replace(/^v/i, '').trim();
    const assets = Array.isArray(obj.assets)
      ? (obj.assets as Array<{ name?: string; browser_download_url?: string }>)
      : [];
    const apkAsset = assets.find(
      (a) =>
        typeof a.browser_download_url === 'string' &&
        (a.name?.toLowerCase().endsWith('.apk') ||
          a.browser_download_url.toLowerCase().endsWith('.apk'))
    );
    const isNewer = compareSemver(versionName, currentName) > 0;
    return {
      versionCode: currentCode + (isNewer ? 1 : 0),
      versionName,
      apkUrl: apkAsset?.browser_download_url ?? '',
      changelog: typeof obj.body === 'string' ? obj.body.trim() : '',
      isNewer,
    };
  }

  // Direct version.json shape: { versionCode, versionName, apkUrl, changelog }
  const versionCode = Number(obj.versionCode ?? 0);
  const versionName = typeof obj.versionName === 'string' ? obj.versionName.trim() : '';
  const apkUrl = typeof obj.apkUrl === 'string' ? obj.apkUrl.trim() : '';
  const changelog = typeof obj.changelog === 'string' ? obj.changelog.trim() : '';
  const isNewer =
    (Number.isFinite(versionCode) && versionCode > currentCode) ||
    (versionName !== '' && compareSemver(versionName, currentName) > 0);

  return {
    versionCode: Number.isFinite(versionCode) ? versionCode : 0,
    versionName,
    apkUrl,
    changelog,
    isNewer,
  };
}

/** The public page behind a GitHub "latest release" API URL, or null for any other URL. */
export function releasePageForApi(apiUrl: string): string | null {
  const match = apiUrl.match(
    /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/releases\/latest\/?$/i
  );
  return match ? `https://github.com/${match[1]}/releases/latest` : null;
}

/** Builds the API's shape from the tag URL that the "latest release" page redirects to. */
export function manifestFromReleasePage(finalUrl: string): unknown {
  const match = finalUrl.match(/^(https:\/\/github\.com\/[^/]+\/[^/]+\/releases)\/tag\/([^/?#]+)/i);
  if (!match) return null;
  const [, releases, tag] = match;
  return {
    tag_name: decodeURIComponent(tag),
    assets: [
      { name: 'DudManga.apk', browser_download_url: `${releases}/download/${tag}/DudManga.apk` },
    ],
  };
}
