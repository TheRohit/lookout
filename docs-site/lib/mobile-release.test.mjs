import { expect, test } from 'bun:test';
import { selectRelease } from './mobile-release';

const entry = (tag_name, ...names) => ({
  tag_name,
  draft: false,
  assets: names.map((name) => ({ name, state: 'uploaded', size: 1024 })),
});

test('offer only uploaded mobile artifacts with checksums', () => {
  const apk = entry('mobile-v0.1.0', 'Lookout.apk', 'SHA256SUMS');
  const both = entry('mobile-v0.2.0', 'Lookout.apk', 'Lookout.ipa', 'SHA256SUMS');
  const router = entry('v1.2.0', 'Lookout.apk', 'SHA256SUMS');
  expect(selectRelease([router, { ...both, draft: true }, apk])).toEqual({
    tag: 'mobile-v0.1.0', apk: true, ipa: false,
  });
  expect(selectRelease([both, apk])).toEqual({ tag: 'mobile-v0.2.0', apk: true, ipa: true });
  expect(selectRelease([entry('mobile-v0.2.0', 'Lookout.ipa')])).toBeNull();
  expect(selectRelease([entry('mobile-v0.2.0/other', 'Lookout.ipa', 'SHA256SUMS')])).toBeNull();
  apk.assets[0].state = 'starter';
  expect(selectRelease([apk])).toBeNull();
});
