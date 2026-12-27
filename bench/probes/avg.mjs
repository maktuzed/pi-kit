import assert from 'node:assert/strict';
import { avg } from './calc.ts';
assert.equal(avg([]), 0);
assert.equal(avg([1, 2, 3]), 2);
console.log('OK');
