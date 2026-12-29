import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = fileURLToPath(new URL("./test/", import.meta.url));
const files = readdirSync(dir).filter((file) => file.endsWith(".test.mjs")).sort();
if (files.length === 0) throw new Error("No test modules found in test/");
for (const file of files) {
	console.log(`▶ test/${file}`);
	await import(pathToFileURL(join(dir, file)).href);
}
console.log(`ALL TESTS PASSED (${files.length} modules)`);
