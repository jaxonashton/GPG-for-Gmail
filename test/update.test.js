import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVersion, isNewer, safeReleaseUrl, checkForUpdate } from '../src/update.js';

const memStore = (init = {}) => {
  const data = { ...init };
  return { get: async () => ({ ...data }), set: async (o) => Object.assign(data, o), data };
};
const okFetch = (tag, url) => async () => ({ ok: true, json: async () => ({ tag_name: tag, html_url: url }) });

test('parseVersion and isNewer', () => {
  assert.deepEqual(parseVersion('v2.1.0'), [2, 1, 0]);
  assert.equal(parseVersion('nightly'), null);
  assert.ok(isNewer('v2.1.0', '2.0.0'));
  assert.ok(isNewer('2.0.1', '2.0.0'));
  assert.ok(!isNewer('2.0.0', '2.0.0'));
  assert.ok(!isNewer('1.9.9', '2.0.0'));
  assert.ok(!isNewer('garbage', '2.0.0'));
});

test('safeReleaseUrl only allows this repo', () => {
  assert.equal(safeReleaseUrl('https://evil.example/x'), 'https://github.com/jaxonashton/GPG-for-Gmail/releases/latest');
  const good = 'https://github.com/jaxonashton/GPG-for-Gmail/releases/tag/v2.1.0';
  assert.equal(safeReleaseUrl(good), good);
});

test('reports a newer release and caches for a day', async () => {
  const store = memStore();
  let calls = 0;
  const fetchFn = async (...a) => { calls++; return okFetch('v2.1.0', 'https://github.com/jaxonashton/GPG-for-Gmail/releases/tag/v2.1.0')(...a); };
  const first = await checkForUpdate({ store, fetchFn, currentVersion: '2.0.0', now: 1000 });
  assert.equal(first.available, true);
  assert.equal(first.version, '2.1.0');
  await checkForUpdate({ store, fetchFn, currentVersion: '2.0.0', now: 2000 });
  assert.equal(calls, 1);
  await checkForUpdate({ store, fetchFn, currentVersion: '2.0.0', now: 1000 + 25 * 3600 * 1000 });
  assert.equal(calls, 2);
});

test('up to date, and failures are quiet', async () => {
  const same = await checkForUpdate({ store: memStore(), fetchFn: okFetch('v2.0.0', ''), currentVersion: '2.0.0' });
  assert.equal(same.available, false);
  const boom = await checkForUpdate({ store: memStore(), fetchFn: async () => { throw new Error('offline'); }, currentVersion: '2.0.0' });
  assert.equal(boom.available, false);
  const notOk = await checkForUpdate({ store: memStore(), fetchFn: async () => ({ ok: false }), currentVersion: '2.0.0' });
  assert.equal(notOk.available, false);
});
