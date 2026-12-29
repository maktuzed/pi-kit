/* SPDX-License-Identifier: GPL-3.0-only */
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { getPackageDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const CONNECT_TIMEOUT_MS = 60_000;

export interface HttpAgentOptions {
	allowH2: false;
	proxyTunnel: true;
	bodyTimeout: number;
	headersTimeout: number;
	connect: { timeout: number; autoSelectFamilyAttemptTimeout: number };
}

/** Same options as Pi's configureHttpDispatcher(), with 60s TCP connect timeout. */
export function buildHttpAgentOptions(idleTimeoutMs: number): HttpAgentOptions {
	return {
		allowH2: false,
		proxyTunnel: true,
		bodyTimeout: idleTimeoutMs,
		headersTimeout: idleTimeoutMs,
		connect: { timeout: CONNECT_TIMEOUT_MS, autoSelectFamilyAttemptTimeout: 2_000 },
	};
}

function loadUndici(): any {
	try {
		return createRequire(join(getPackageDir(), "package.json"))("undici");
	} catch {
		return undefined;
	}
}

export default function connectTimeout(pi: ExtensionAPI): void {
	const undici = loadUndici();
	if (!undici) return;
	const originalDispatcher = undici.getGlobalDispatcher();
	const piHttp = import(pathToFileURL(
		join(getPackageDir(), "dist", "core", "http-dispatcher.js"),
	).href);

	// Pi keeps a no-op 'error' listener on Clients: errorRequest() in undici can emit
	// 'error' on Client directly when onResponseError throws on an aborted stream.
	const withListener = <T extends EventEmitter>(d: T): T => {
		d.on("error", () => {});
		return d;
	};
	const mkClient = (origin: unknown, opts: unknown) => withListener(new undici.Client(origin, opts));
	const factory = (origin: unknown, opts: any) =>
		opts.connections === 1 ? mkClient(origin, opts) : withListener(new undici.Pool(origin, { ...opts, factory: mkClient }));

	let agent: any;
	let currentIdle: number | undefined;

	const apply = async (): Promise<void> => {
		let piHttpMod: any;
		try { piHttpMod = await piHttp; } catch { return; }
		const { parseHttpIdleTimeoutMs, DEFAULT_HTTP_IDLE_TIMEOUT_MS } = piHttpMod;
		if (typeof parseHttpIdleTimeoutMs !== "function") return;
		let raw: unknown;
		try { raw = pi.getSettings().httpIdleTimeoutMs; } catch { raw = undefined; }
		const idle = parseHttpIdleTimeoutMs(raw) ?? DEFAULT_HTTP_IDLE_TIMEOUT_MS;
		if (!agent || currentIdle !== idle) {
			agent = withListener(new undici.EnvHttpProxyAgent({ ...buildHttpAgentOptions(idle), factory }));
			currentIdle = idle;
		}
		if (undici.getGlobalDispatcher() !== agent) undici.setGlobalDispatcher(agent);
	};

	pi.on("session_start", apply);
	pi.on("turn_start", apply);
	pi.on("session_shutdown", () => {
		if (agent && undici.getGlobalDispatcher() === agent) undici.setGlobalDispatcher(originalDispatcher);
	});
}
