import { gitConfig } from './shared';

export type Release = { tag: string; apk: boolean; ipa: boolean; local?: boolean };
export const repo = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;

// Router releases have unrelated versions and assets. Only expose files from
// an explicitly published mobile release with our companion checksum file.
export function selectRelease(entries: unknown): Release | null {
  if (!Array.isArray(entries)) return null;
  for (const entry of entries) {
    const tag = entry?.tag_name;
    if (
      entry?.draft !== false ||
      typeof tag !== 'string' ||
      !/^mobile-v\d+\.\d+\.\d+$/.test(tag) ||
      !Array.isArray(entry.assets)
    )
      continue;
    const names = new Set(
      entry.assets
        .filter((a: { state: string; size: number }) => a?.state === 'uploaded' && a.size > 0)
        .map((a: { name: string }) => a.name),
    );
    const apk = names.has('Lookout.apk');
    const ipa = names.has('Lookout.ipa');
    if (names.has('SHA256SUMS') && (apk || ipa)) return { tag, apk, ipa };
  }
  return null;
}

export async function getMobileRelease(): Promise<Release | null | 'offline'> {
  try {
    const response = await fetch(
      `https://api.github.com/repos/${gitConfig.user}/${gitConfig.repo}/releases?per_page=100`,
      { signal: AbortSignal.timeout(4500), next: { revalidate: 900 } },
    );
    return response.ok ? selectRelease(await response.json()) : 'offline';
  } catch {
    return 'offline';
  }
}
