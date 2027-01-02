import { expect, test } from 'bun:test';
import { getMobileRelease } from './mobile-release';

function channels(android, ios) {
  return async (url, options) => {
    expect(options.redirect).toBe('error');
    expect(options.credentials).toBe('omit');
    expect(options.next).toEqual({ revalidate: 300 });
    const base = 'https://lookout.rohitm.dev/mobile/updates/latest/';
    if (url === base + 'android') return android;
    if (url === base + 'ios') return ios;
    throw Error('Unexpected request');
  };
}

test('each platform uses its own approved version, including during a partial promotion', async () => {
  expect(await getMobileRelease(channels(new Response('0.2.0\n'), new Response('0.1.0')))).toEqual({
    android: { version: '0.2.0' },
    ios: { version: '0.1.0' },
  });
});

test('missing, malformed, and unreachable channels do not hide the other platform', async () => {
  const missing = new Response(null, { status: 404 });
  expect(await getMobileRelease(channels(missing, new Response('1.2.3')))).toEqual({
    android: null,
    ios: { version: '1.2.3' },
  });
  for (const invalid of ['1.0.0/other', '01.0.0', '1.0.0-alpha', 'https://example.org', '']) {
    expect(await getMobileRelease(channels(new Response('1.2.3'), new Response(invalid)))).toEqual({
      android: { version: '1.2.3' },
      ios: 'offline',
    });
  }
  const failed = new Response('0.9.9', { status: 503 });
  expect(await getMobileRelease(channels(failed, undefined))).toEqual({ android: 'offline', ios: 'offline' });
});
