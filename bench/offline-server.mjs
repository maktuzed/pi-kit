/* SPDX-License-Identifier: GPL-3.0-only
 * Deterministic local OpenAI-compatible endpoint for offline bench smoke runs.
 */
import { createServer } from "node:http";

const EXPLORE_ANSWER = JSON.stringify({
	"src/config.ts": { TIMEOUT_MS: 30000, RETRIES: 3 },
	"src/limits.ts": { MAX_ITEMS: 50, RETRIES: 3 },
});

function contentText(content) {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.map((part) => {
		if (typeof part === "string") return part;
		if (typeof part?.text === "string") return part.text;
		return "";
	}).join("\n");
}

function textReply(body) {
	const messages = Array.isArray(body?.messages) ? body.messages : [];
	const lastUser = [...messages].reverse().find((message) => message?.role === "user");
	const prompt = contentText(lastUser?.content);
	if (prompt.includes("Explore src/ and report every exported numeric constant")) return EXPLORE_ANSWER;
	return "offline mock: no changes";
}

function sendJson(res, status, payload) {
	res.writeHead(status, { "content-type": "application/json" });
	res.end(JSON.stringify(payload));
}

function sendCompletion(res, model, text) {
	const usage = { prompt_tokens: 10, completion_tokens: Math.max(1, text.length), total_tokens: 10 + Math.max(1, text.length) };
	res.writeHead(200, { "content-type": "application/json" });
	res.end(JSON.stringify({
		id: "chatcmpl-offline",
		object: "chat.completion",
		created: 1,
		model,
		choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
		usage,
	}));
}

function sendStream(res, model, text) {
	const usage = { prompt_tokens: 10, completion_tokens: Math.max(1, text.length), total_tokens: 10 + Math.max(1, text.length) };
	res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
	const chunk = (delta, finish = null, withUsage = false) => {
		const payload = {
			id: "chatcmpl-offline",
			object: "chat.completion.chunk",
			created: 1,
			model,
			choices: [{ index: 0, delta, finish_reason: finish }],
			...(withUsage ? { usage } : {}),
		};
		res.write(`data: ${JSON.stringify(payload)}\n\n`);
	};
	chunk({ role: "assistant", content: text });
	chunk({}, "stop", true);
	res.end("data: [DONE]\n\n");
}

/** Start a deterministic mock model on an ephemeral loopback port. */
export async function startOfflineServer() {
	const requests = [];
	const server = createServer((req, res) => {
		let raw = "";
		req.setEncoding("utf8");
		req.on("data", (chunk) => { raw += chunk; });
		req.on("end", () => {
			let body;
			try { body = raw ? JSON.parse(raw) : undefined; } catch { body = raw; }
			requests.push({ method: req.method, url: req.url, body });
			if (req.url?.endsWith("/models")) {
				sendJson(res, 200, { data: [{ id: "mock-model" }] });
				return;
			}
			if (req.method === "POST" && req.url?.endsWith("/chat/completions")) {
				const model = body?.model ?? "mock-model";
				const text = textReply(body);
				if (body?.stream === false) sendCompletion(res, model, text);
				else sendStream(res, model, text);
				return;
			}
			sendJson(res, 404, { error: "not found" });
		});
	});
	await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
	const address = server.address();
	const port = typeof address === "object" && address ? address.port : 0;
	return {
		baseUrl: `http://127.0.0.1:${port}/v1`,
		requests,
		close: () => new Promise((resolveClose) => server.close(resolveClose)),
	};
}
