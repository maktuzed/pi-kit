import assert from 'node:assert/strict';
import { fib } from './fib.ts';
assert.equal(fib(0), 0);
assert.equal(fib(1), 1);
assert.equal(fib(10), 55);
assert.equal(fib(45), 1134903170);
console.log('OK');
