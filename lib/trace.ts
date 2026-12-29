/** SPDX-License-Identifier: GPL-3.0-only */
export function traceEnabled(): boolean {
	const raw = process.env.PI_KIT_TRACE?.trim().toLowerCase();
	return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

/** Opt-in hook diagnostics: silent unless PI_KIT_TRACE is enabled. */
export function trace(plugin: string, message: string): void {
	if (!traceEnabled()) return;
	try {
		process.stderr.write(`[pi-kit] ${plugin}: ${message}\n`);
	} catch {
		// stderr is unavailable; tracing must never affect plugin behavior.
	}
}

export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
