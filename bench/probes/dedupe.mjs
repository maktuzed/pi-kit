import assert from 'node:assert/strict';
import { uniqueSorted } from './items.ts';
assert.deepEqual(uniqueSorted([3, 1, 2, 3, 1]), [1, 2, 3]);
assert.deepEqual(uniqueSorted([]), []);
assert.deepEqual(uniqueSorted([10, 2, 10, -1, 2]), [-1, 2, 10]);
console.log('OK');
