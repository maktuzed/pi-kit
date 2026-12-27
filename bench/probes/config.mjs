import assert from 'node:assert/strict';
import { loadConfig } from './config.ts';
assert.deepEqual(loadConfig({}), { port: 3000, retries: 3, debug: false });
assert.deepEqual(loadConfig({ PORT: '8080', RETRIES: '5', DEBUG: '0' }), { port: 8080, retries: 5, debug: false });
assert.deepEqual(loadConfig({ PORT: 'abc', DEBUG: 'false' }), { port: 3000, retries: 3, debug: false });
console.log('OK');
