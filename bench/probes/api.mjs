import assert from 'node:assert/strict';
import { get } from './store.ts';
assert.equal(get({ a: 1 }, 'a', 0), 1);
assert.equal(get({}, 'missing', 42), 42);
assert.equal(get({}, 'missing'), undefined);
console.log('OK');
