import { gitConfig } from './shared';

export type Release = { version: string; local?: boolean };
export type Downloads = Record<'android' | 'ios', Release | null | 'offline'>;
export const repo = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;
const endpoint = 'https://lookout.rohitm.dev/mobile/updates/latest/';
export const mobileVersion = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;

// These are the same approved pointers used by the phone. A missing or
// unavailable channel must never suppress the other platform's download.
export async function getMobileRelease(request = fetch): Promise<Downloads> {
  async function read(platform: keyof Downloads): Promise<Downloads[keyof Downloads]> {
    try {
      const response = await request(endpoint + platform, {
        signal: AbortSignal.timeout(4500),
        redirect: 'error',
        credentials: 'omit',
        next: { revalidate: 300 },
      });
      if (response.status === 404) return null;
      if (response.status !== 200) return 'offline';
      const version = (await response.text()).trim();
      return mobileVersion.test(version) ? { version } : 'offline';
    } catch {
      return 'offline';
    }
  }

  const [android, ios] = await Promise.all([read('android'), read('ios')]);
  return { android, ios };
}
