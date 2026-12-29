/** SPDX-License-Identifier: GPL-3.0-only */
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";

/** Resolve a tool path against cwd, expanding `~` and following symlinks when the path exists. */
export function canonicalPath(rawPath: string, cwd?: string): string {
	const path = rawPath.trim();
	const home = homedir();
	const expanded = path === "~" ? home : path.startsWith("~/") ? home + path.slice(1) : path;
	const abs = isAbsolute(expanded) ? expanded : resolve(cwd || process.cwd(), expanded);
	try {
		return realpathSync(abs);
	} catch {
		return abs;
	}
}
