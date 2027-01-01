import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { Metadata } from 'next';
import '@fontsource-variable/geist';
import { MobileDownload } from './mobile-download';
import { getMobileRelease } from '@/lib/mobile-release';

export const metadata: Metadata = {
  title: 'Download Lookout for Android and iOS',
  description:
    'Watch traffic, check Wi-Fi and see connected devices from your phone. Find the Android and iPhone installation steps and pair with your router.',
};

export const revalidate = 900;

// Local staging for checking device builds before a public release.
// The directory is ignored by Git. Only offer files whose checksums match.
async function localBuild() {
  const dir = 'public/mobile/builds/';
  const version = await readFile(dir + 'VERSION', 'utf8').catch(() => '');
  if (!/^\d+\.\d+\.\d+$/.test(version.trim())) return null;
  const sums = (await readFile(dir + 'SHA256SUMS', 'utf8').catch(() => '')).split(/\r?\n/);
  async function valid(name: string) {
    const bytes = await readFile(dir + name).catch(() => null);
    if (!bytes?.length) return false;
    return sums.includes(createHash('sha256').update(bytes).digest('hex') + '  ' + name);
  }
  const apk = await valid('Lookout.apk');
  const ipa = await valid('Lookout.ipa');
  return apk || ipa ? { tag: 'mobile-v' + version.trim(), apk, ipa, local: true } : null;
}

export default async function DownloadPage() {
  const release = (await localBuild()) ?? (await getMobileRelease());
  return <MobileDownload release={release} />;
}
