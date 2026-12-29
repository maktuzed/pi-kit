import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import * as undici from "undici";
import connectTimeout from "../connect-timeout/index.ts";
import { installConnectTimeout, isUndiciModule, loadUndici } from "../connect-timeout/dispatcher.ts";
import {
	CONNECT_TIMEOUT_MS,
	buildHttpAgentOptions,
	parseHttpIdleTimeoutMs,
} from "../connect-timeout/http.ts";
import { harness } from "./helpers.mjs";

test("buildHttpAgentOptions and parseHttpIdleTimeoutMs map Pi settings", () => {
	assert.equal(CONNECT_TIMEOUT_MS, 60_000);
	const opts = buildHttpAgentOptions(300_000);
	assert.equal(opts.connect.timeout, 60_000);
	assert.equal(opts.bodyTimeout, 300_000);
	assert.equal(opts.headersTimeout, 300_000);
	assert.equal(buildHttpAgentOptions(0).bodyTimeout, 0, "0 passed through to undici like Pi");

	assert.equal(parseHttpIdleTimeoutMs(undefined), undefined);
	assert.equal(parseHttpIdleTimeoutMs("disabled"), 0);
	assert.equal(parseHttpIdleTimeoutMs("  45_000  "), undefined, "non-decimal separator rejected");
	assert.equal(parseHttpIdleTimeoutMs(" 45000 "), 45_000);
	assert.equal(parseHttpIdleTimeoutMs(""), undefined);
	assert.equal(parseHttpIdleTimeoutMs(-5), undefined);
	assert.equal(parseHttpIdleTimeoutMs(Number.NaN), undefined);
	assert.equal(parseHttpIdleTimeoutMs(12.9), 12);

});

test("installs EnvHttpProxyAgent, reasserts after reset, and restores on shutdown", async () => {
	const prevDispatcher = undici.getGlobalDispatcher();
	try {
		let idleSetting = 300_000;
		const h = harness(connectTimeout, () => ({ httpIdleTimeoutMs: idleSetting }));
		await h.emit("session_start", { type: "session_start", reason: "startup" }, {});
		const ours = undici.getGlobalDispatcher();
		assert.notEqual(ours, prevDispatcher, "session_start installs custom dispatcher");
		assert.equal(ours.constructor, undici.EnvHttpProxyAgent, "uses undici EnvHttpProxyAgent");

		// Real local HTTP round-trip through global fetch and our dispatcher.
		const { createServer } = await import("node:http");
		const server = createServer((_req, res) => { res.writeHead(200, { "content-type": "text/plain" }); res.end("ok"); });
		await new Promise(r => server.listen(0, "127.0.0.1", r));
		try {
			const port = server.address().port;
			const res = await fetch(`http://127.0.0.1:${port}/`);
			assert.equal(res.status, 200);
			assert.equal(await res.text(), "ok");
		} finally {
			await new Promise(r => server.close(r));
		}

		// Pi resets global dispatcher (e.g. on /reload or changing httpIdleTimeoutMs in /settings).
		undici.setGlobalDispatcher(prevDispatcher);
		assert.notEqual(undici.getGlobalDispatcher(), ours);
		await h.emit("turn_start", { type: "turn_start" }, {});
		assert.equal(undici.getGlobalDispatcher(), ours, "turn_start re-asserts cached agent after Pi reset");

		// Pi-native timeout strings ("disabled", numeric strings, invalid -> Pi default) apply cleanly.
		idleSetting = "disabled";
		await h.emit("turn_start", { type: "turn_start" }, {});
		assert.notEqual(undici.getGlobalDispatcher(), ours);
		idleSetting = 45_000;
		await h.emit("turn_start", { type: "turn_start" }, {});
		idleSetting = -5; // invalid -> falls back to Pi default
		await h.emit("turn_start", { type: "turn_start" }, {});
		assert.equal(undici.getGlobalDispatcher().constructor, undici.EnvHttpProxyAgent);
		await undici.getGlobalDispatcher().close();
		await h.emit("session_shutdown", { type: "session_shutdown" }, {});
		assert.equal(undici.getGlobalDispatcher(), prevDispatcher, "session_shutdown restores previous dispatcher");
	} finally {
		undici.setGlobalDispatcher(prevDispatcher);
	}

});

// Unit coverage for the injectable undici loader/setup helpers.
function makeFakeUndici(initial = new EventEmitter()) {
	let current = initial;
	const counts = { clients: 0, pools: 0, agents: 0 };
	const undici = {
		Client: class extends EventEmitter {
			constructor(origin, opts) { super(); this.origin = origin; this.opts = opts; counts.clients++; }
		},
		Pool: class extends EventEmitter {
			constructor(origin, opts) { super(); this.origin = origin; this.opts = opts; counts.pools++; }
		},
		EnvHttpProxyAgent: class extends EventEmitter {
			constructor(opts) { super(); this.opts = opts; counts.agents++; }
		},
		getGlobalDispatcher() { return current; },
		setGlobalDispatcher(dispatcher) { current = dispatcher; },
	};
	return { undici, counts, initial, current: () => current, setCurrent: (d) => { current = d; } };
}

test("undici module guard and loadUndici handle missing/malformed modules", () => {
	assert.equal(isUndiciModule(null), false);
	assert.equal(isUndiciModule({}), false);
	assert.equal(
		isUndiciModule({ Client() {}, Pool() {}, EnvHttpProxyAgent() {}, getGlobalDispatcher() {}, setGlobalDispatcher() {} }),
		true,
	);
	assert.equal(
		isUndiciModule({ Client: 1, Pool() {}, EnvHttpProxyAgent() {}, getGlobalDispatcher() {}, setGlobalDispatcher() {} }),
		false,
	);
	assert.equal(loadUndici(() => { throw new Error("missing undici"); }), undefined);
	assert.equal(loadUndici(() => ({})), undefined);

	const fakeLoad = makeFakeUndici();
	assert.equal(loadUndici(() => fakeLoad.undici), fakeLoad.undici);
	let noopRegistrations = 0;
	installConnectTimeout({ on() { noopRegistrations++; }, getSettings: () => ({}) }, undefined);
	assert.equal(noopRegistrations, 0, "missing undici skips hook registration");

});

test("installConnectTimeout caches agent and tolerates settings errors", () => {
		const fake = makeFakeUndici();
		const handlers = {};
		let idle = 45_000;
		let throwSettings = false;
		const pi = {
			on(name, fn) { handlers[name] = fn; },
			getSettings() {
				if (throwSettings) throw new Error("settings unavailable");
				return { httpIdleTimeoutMs: idle };
			},
		};
		installConnectTimeout(pi, fake.undici);
		handlers.session_start();
		assert.equal(fake.counts.agents, 1);
		const agent = fake.current();
		assert.ok(agent instanceof fake.undici.EnvHttpProxyAgent);
		const opts = agent.opts;
		const client = opts.factory("http://origin", { connections: 1 });
		assert.ok(client instanceof fake.undici.Client);
		const pool = opts.factory("http://origin", { connections: 2 });
		assert.ok(pool instanceof fake.undici.Pool);
		agent.emit("error", new Error("ignored agent error"));
		client.emit("error", new Error("ignored client error"));
		pool.emit("error", new Error("ignored pool error"));

		handlers.turn_start();
		assert.equal(fake.counts.agents, 1, "same idle keeps cached agent");
		throwSettings = true;
		handlers.turn_start();
		assert.equal(fake.counts.agents, 2, "settings error falls back to default idle");

		// A foreign dispatcher must not be overwritten on shutdown.
		const foreign = new EventEmitter();
		fake.setCurrent(foreign);
		handlers.session_shutdown();
		assert.equal(fake.current(), foreign);
});

test("installConnectTimeout restores previous dispatcher on shutdown", () => {
		const initial = new EventEmitter();
		const fake = makeFakeUndici(initial);
		const handlers = {};
		const pi = {
			on(name, fn) { handlers[name] = fn; },
			getSettings: () => ({ httpIdleTimeoutMs: 60_000 }),
		};
		installConnectTimeout(pi, fake.undici);
		handlers.session_start();
		assert.notEqual(fake.current(), initial);
		handlers.session_shutdown();
		assert.equal(fake.current(), initial, "active installed agent restores previous dispatcher");
});

test("installConnectTimeout leaves dispatcher untouched on setup error", () => {
		const initial = new EventEmitter();
		const fake = makeFakeUndici(initial);
		const handlers = {};
		const pi = { on(name, fn) { handlers[name] = fn; }, getSettings: () => ({}) };
		const broken = {
			...fake.undici,
			EnvHttpProxyAgent: class extends EventEmitter {
				constructor() { super(); throw new Error("setup boom"); }
			},
		};
		installConnectTimeout(pi, broken);
		handlers.session_start();
		assert.equal(fake.current(), initial, "setup failure leaves global dispatcher untouched");
		handlers.session_shutdown();
		assert.equal(fake.current(), initial);
});

test("installConnectTimeout swallows restore errors", () => {
		const initial = new EventEmitter();
		const fake = makeFakeUndici(initial);
		const handlers = {};
		const pi = { on(name, fn) { handlers[name] = fn; }, getSettings: () => ({}) };
		installConnectTimeout(pi, fake.undici);
		handlers.session_start();
		const originalGet = fake.undici.getGlobalDispatcher;
		fake.undici.getGlobalDispatcher = () => { throw new Error("restore boom"); };
		handlers.session_shutdown();
		fake.undici.getGlobalDispatcher = originalGet;
});
