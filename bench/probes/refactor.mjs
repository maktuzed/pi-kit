import { total } from './app.ts';
if (total !== 25) { console.error('got', total); process.exit(1); }
console.log('OK');
