/* SPDX-License-Identifier: GPL-3.0-only */
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { getPackageDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { errorMessage, trace } from "../lib/trace.ts";
import {
	CONNECT_TIMEOUT_MS,
	DEFAULT_HTTP_IDLE_TIMEOUT_MS,
	buildHttpAgentOptions,
	parseHttpIdleTimeoutMs,
} from "./http.ts";

export type UndiciModule = {
	Client: new (origin: unknown, opts: unknown) => EventEmitter;
	Pool: new (origin: unknown, opts: unknown) => EventEmitter;
	EnvHttpProxyAgent: new (opts: unknown) => EventEmitter;
	getGlobalDispatcher(): EventEmitter;
	setGlobalDispatcher(dispatcher: EventEmitter): void;
};

export function isUndiciModule(value: unknown): value is UndiciModule {
	if (typeof value !== "object" || value === null) return false;
	if (
		!(
			"Client" in value &&
			"Pool" in value &&
			"EnvHttpProxyAgent" in value &&
			"getGlobalDispatcher" in value &&
			"setGlobalDispatcher" in value
		)
	) {
		return false;
	}
	return (
		typeof value.Client === "function" &&
		typeof value.Pool === "function" &&
		typeof value.EnvHttpProxyAgent === "function" &&
		typeof value.getGlobalDispatcher === "function" &&
		typeof value.setGlobalDispatcher === "function"
	);
}

export function loadUndici(
	loader: () => unknown = () => createRequire(join(getPackageDir(), "package.json"))("undici"),
): UndiciModule | undefined {
	try {
		const mod = loader();
		if (isUndiciModule(mod)) return mod;
		trace("connect-timeout", "undici module shape mismatch");
	} catch (error) {
		trace("connect-timeout", `undici unavailable: ${errorMessage(error)}`);
	}
	return undefined;
}

export function installConnectTimeout(pi: ExtensionAPI, undici: UndiciModule | undefined): void {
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

export default function connectTimeout(pi: ExtensionAPI): void {
	installConnectTimeout(pi, loadUndici());
}
