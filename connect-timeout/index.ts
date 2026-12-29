/* SPDX-License-Identifier: GPL-3.0-only */
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { getPackageDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { connectTimeoutMs } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";

export const CONNECT_TIMEOUT_MS = connectTimeoutMs();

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
	const piHttp = import(
		pathToFileURL(join(getPackageDir(), "dist", "core", "http-dispatcher.js")).href
	) as Promise<{
		parseHttpIdleTimeoutMs?: (raw: unknown) => number | undefined;
		DEFAULT_HTTP_IDLE_TIMEOUT_MS?: number;
	}>;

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

	const apply = async (): Promise<void> => {
		let piHttpMod: Awaited<typeof piHttp>;
		try {
			piHttpMod = await piHttp;
		} catch (error) {
			trace("connect-timeout", `Pi http-dispatcher unavailable: ${errorMessage(error)}`);
			return;
		}
		const { parseHttpIdleTimeoutMs, DEFAULT_HTTP_IDLE_TIMEOUT_MS } = piHttpMod;
		if (typeof parseHttpIdleTimeoutMs !== "function") {
			trace("connect-timeout", "Pi http-dispatcher has no parseHttpIdleTimeoutMs");
			return;
		}
		let raw: unknown;
		try {
			raw = pi.getSettings().httpIdleTimeoutMs;
		} catch (error) {
			trace("connect-timeout", `settings read failed: ${errorMessage(error)}`);
			raw = undefined;
		}
		const idle = parseHttpIdleTimeoutMs(raw) ?? DEFAULT_HTTP_IDLE_TIMEOUT_MS;
		if (typeof idle !== "number") {
			trace("connect-timeout", "Pi http idle timeout is unavailable");
			return;
		}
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
