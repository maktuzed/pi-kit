/** SPDX-License-Identifier: GPL-3.0-only */

/** True for non-null, non-array objects. */
export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True for an Error-like object with code ENOENT. */
export function isEnoent(error: unknown): boolean {
	return isRecord(error) && error.code === "ENOENT";
}
