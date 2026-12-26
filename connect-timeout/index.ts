/* SPDX-License-Identifier: GPL-3.0-only */
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { getPackageDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const CONNECT_TIMEOUT_MS = 60_000;
const DEFAULT_HTTP_IDLE_TIMEOUT_MS = 300_000;
const MAX_INT32 = 2_147_483_647;

/**
 * Pure options matching Pi's configureHttpDispatcher(), plus connect.timeout
 * raised from undici's default 10s to 60s for slow/unstable routes.
 */
export function buildHttpAgentOptions(idleTimeoutMs: unknown): Record<string, any> {
	const idle =
		idleTimeoutMs === "disabled" || idleTimeoutMs === 0
			? MAX_INT32
			: typeof idleTimeoutMs === "number" && Number.isFinite(idleTimeoutMs) && idleTimeoutMs > 0
				? Math.floor(idleTimeoutMs)
				: DEFAULT_HTTP_IDLE_TIMEOUT_MS;
	return {
		allowH2: false,
		proxyTunnel: true,
		bodyTimeout: idle,
		headersTimeout: idle,
		connect: {
			timeout: CONNECT_TIMEOUT_MS,
			autoSelectFamilyAttemptTimeout: 2_000,
		},
	};
}

function loadUndici(): any {
	try {
		const require = createRequire(join(getPackageDir(), "package.json"));
		return require("undici");
	} catch {
		return undefined;
	}
}

function readIdleTimeoutMs(pi: ExtensionAPI): unknown {
	try {
		return (pi.getSettings?.() as any)?.httpIdleTimeoutMs;
	} catch {
		return undefined;
	}
}

export default function connectTimeout(pi: ExtensionAPI): void {
	const undici = loadUndici();
	if (!undici) return;

	const ignoreError = (_err: unknown) => {};
	const withListener = <T>(d: T): T => {
		if (d instanceof EventEmitter) d.on("error", ignoreError);
		return d;
	};
	const clientFactory = (origin: unknown, options: unknown) =>
		withListener(new undici.Client(origin, options));
	const factory = (origin: unknown, options: Record<string, any>) =>
		options.connections === 1
			? clientFactory(origin, options)
			: withListener(
					new undici.Pool(origin, { ...options, factory: clientFactory }),
				);

	let currentKey: unknown;
	let agent: any;

	const apply = (): void => {
		const opts = buildHttpAgentOptions(readIdleTimeoutMs(pi));
		const key = `${opts.bodyTimeout}:${opts.headersTimeout}`;
		if (agent && currentKey === key) {
			// Re-assert if Pi rebuilt its own dispatcher (e.g. /reload or /settings).
			if (undici.getGlobalDispatcher() !== agent) undici.setGlobalDispatcher(agent);
			return;
		}
		agent = withListener(
			new undici.EnvHttpProxyAgent({ ...opts, clientFactory, factory }),
		);
		currentKey = key;
		undici.setGlobalDispatcher(agent);
	};

	pi.on("session_start", apply);
	pi.on("turn_start", apply);
}
