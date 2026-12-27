import { url } from './server.ts';
if (!/^http:\/\/127\.0\.0\.1:\d+\/health$/.test(url)) { console.error(url); process.exit(1); }
console.log(url);
