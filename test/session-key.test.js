import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_IDLE_MS, sessionKey } from '../src/session-key.js';

function fakeStore() {
  const data = {};
  return {
    data,
    get: async (k) => (k in data ? { [k]: data[k] } : {}),
    set: async (o) => { Object.assign(data, o); },
    remove: async (k) => { delete data[k]; },
  };
}

test('keeps the key while in use, then drops it after an idle hour', async () => {
  let now = 0;
  const store = fakeStore();
  const session = sessionKey(store, () => now);
  await session.save('KEY');
  now += MAX_IDLE_MS - 1;
  assert.equal(await session.load(), 'KEY');
  now += MAX_IDLE_MS - 1; // using it restarted the hour
  assert.equal(await session.load(), 'KEY');
  now += MAX_IDLE_MS + 1;
  assert.equal(await session.load(), null);
  assert.deepEqual(store.data, {});
});

test('clear forgets the key, and without a store nothing is kept', async () => {
  const store = fakeStore();
  await sessionKey(store).save('KEY');
  await sessionKey(store).clear();
  assert.equal(await sessionKey(store).load(), null);
  await sessionKey(undefined).save('KEY');
  assert.equal(await sessionKey(undefined).load(), null);
});
