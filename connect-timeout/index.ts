/* SPDX-License-Identifier: GPL-3.0-only */
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { getPackageDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { connectTimeoutMs } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";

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

type UndiciModule = {
	Client: new (origin: unknown, opts: unknown) => EventEmitter;
	Pool: new (origin: unknown, opts: unknown) => EventEmitter;
	EnvHttpProxyAgent: new (opts: unknown) => EventEmitter;
	getGlobalDispatcher(): EventEmitter;
	setGlobalDispatcher(dispatcher: EventEmitter): void;
};

function loadUndici(): UndiciModule | undefined {
	try {
		const undici = createRequire(join(getPackageDir(), "package.json"))("undici") as UndiciModule;
		return undici;
	} catch (error) {
		trace("connect-timeout", `undici unavailable: ${errorMessage(error)}`);
		return undefined;
	}
}

export default function connectTimeout(pi: ExtensionAPI): void {
	const undici = loadUndici();
	if (!undici) return;

	// Pi keeps a no-op 'error' listener on Clients: errorRequest() in undici can emit
	// 'error' on Client directly when onResponseError throws on an aborted stream.
	const withListener = <T extends EventEmitter>(d: T): T => {
		d.on("error", () => {});
		return d;
	};
	const mkClient = (origin: unknown, opts: unknown) => withListener(new undici.Client(origin, opts));
	const factory = (origin: unknown, opts: { connections?: number; [key: string]: unknown }) =>
		opts.connections === 1
			? mkClient(origin, opts)
			: withListener(new undici.Pool(origin, { ...opts, factory: mkClient }));

	let agent: EventEmitter | undefined;
	let currentIdle: number | undefined;
	let originalDispatcher: EventEmitter | undefined;

	const apply = (): void => {
		let raw: unknown;
		try {
			raw = pi.getSettings().httpIdleTimeoutMs;
		} catch (error) {
			trace("connect-timeout", `settings read failed: ${errorMessage(error)}`);
			raw = undefined;
		}
		const idle = parseHttpIdleTimeoutMs(raw) ?? DEFAULT_HTTP_IDLE_TIMEOUT_MS;
		try {
			if (!agent || currentIdle !== idle) {
				agent = withListener(new undici.EnvHttpProxyAgent({ ...buildHttpAgentOptions(idle), factory }));
				currentIdle = idle;
			}
			if (undici.getGlobalDispatcher() !== agent) {
				if (originalDispatcher === undefined) originalDispatcher = undici.getGlobalDispatcher();
				undici.setGlobalDispatcher(agent);
				trace("connect-timeout", `installed dispatcher (connect=${CONNECT_TIMEOUT_MS}ms, idle=${idle}ms)`);
			}
		} catch (error) {
			trace("connect-timeout", `dispatcher setup failed: ${errorMessage(error)}`);
		}
	};

	const restore = (): void => {
		try {
			if (originalDispatcher && agent && undici.getGlobalDispatcher() === agent) {
				undici.setGlobalDispatcher(originalDispatcher);
				trace("connect-timeout", "restored previous global dispatcher");
			}
		} catch (error) {
			trace("connect-timeout", `dispatcher restore failed: ${errorMessage(error)}`);
		}
		originalDispatcher = undefined;
	};

	pi.on("session_start", apply);
	pi.on("turn_start", apply);
	pi.on("session_shutdown", restore);
}
