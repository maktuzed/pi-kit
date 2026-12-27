import assert from 'node:assert/strict';
import { validateUser } from './validate.ts';
assert.deepEqual(validateUser({ name: 'a', age: 20, email: 'a@b' }), []);
assert.deepEqual(validateUser({ name: 'a', age: -5, email: 'bad' }), ['age', 'email']);
assert.deepEqual(validateUser({ age: 1, email: 'x@y' }), ['name']);
console.log('OK');
