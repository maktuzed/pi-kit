/* SPDX-License-Identifier: GPL-3.0-only */
import { connectTimeoutMs } from "../lib/config.ts";

export const CONNECT_TIMEOUT_MS = connectTimeoutMs();
export const DEFAULT_HTTP_IDLE_TIMEOUT_MS = 300_000;

export interface HttpAgentOptions {
	allowH2: false;
	proxyTunnel: true;
	bodyTimeout: number;
	headersTimeout: number;
	connect: { timeout: number; autoSelectFamilyAttemptTimeout: number };
}

/** Same options as Pi's configureHttpDispatcher(), with a 60s TCP connect timeout by default. */
export function buildHttpAgentOptions(idleTimeoutMs: number): HttpAgentOptions {
	return {
		allowH2: false,
		proxyTunnel: true,
		bodyTimeout: idleTimeoutMs,
		headersTimeout: idleTimeoutMs,
		connect: { timeout: CONNECT_TIMEOUT_MS, autoSelectFamilyAttemptTimeout: 2_000 },
	};
}

/** Pi's httpIdleTimeoutMs setting: numeric milliseconds or "disabled"; invalid returns undefined and falls back. */
export function parseHttpIdleTimeoutMs(value: unknown): number | undefined {
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed.toLowerCase() === "disabled") return 0;
		if (trimmed.length === 0) return undefined;
		return parseHttpIdleTimeoutMs(Number(trimmed));
	}
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
	return Math.floor(value);
}
