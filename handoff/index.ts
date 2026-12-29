/** SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { handoffTimeoutMs } from "../lib/config.ts";
import {
	HANDOFF_FORMAT,
	HANDOFF_FRAMING,
	buildHandoffPreparation,
	compactWithHandoff,
} from "../lib/handoff-core.ts";
import { errorMessage, trace } from "../lib/trace.ts";

export default function handoff(pi: ExtensionAPI): void {
	pi.registerCommand("handoff", {
		description: "Создать новую сессию с handoff-сводкой текущей",
		handler: async (args, ctx) => {
			await ctx.waitForIdle();

			const model = ctx.model;
			if (!model) {
				ctx.ui.notify("handoff: модель не выбрана", "warning");
				return;
			}

			const timeoutMs = handoffTimeoutMs();
			const timeout = AbortSignal.timeout(timeoutMs);
			const contextSignal = "signal" in ctx && ctx.signal instanceof AbortSignal ? ctx.signal : undefined;
			const signal = contextSignal ? AbortSignal.any([contextSignal, timeout]) : timeout;
			try {
				const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
				if (!auth?.ok) {
					ctx.ui.notify("handoff: нет авторизации для модели", "warning");
					return;
				}
				if (signal.aborted) {
					ctx.ui.notify("handoff: отменено", "warning");
					return;
				}

				const { messages, preparation } = buildHandoffPreparation(ctx.sessionManager.buildSessionProjection());
				if (messages.length === 0) {
					ctx.ui.notify("handoff: нечего переносить — в сессии нет сообщений", "warning");
					return;
				}

				const focus = typeof args === "string" ? args.trim() : "";
				const customInstructions = [focus, HANDOFF_FORMAT].filter(Boolean).join("\n\n");
				const sessionId =
					typeof ctx.sessionManager.getSessionId === "function" ? ctx.sessionManager.getSessionId() : undefined;
				trace("handoff", `compacting session ${sessionId ?? "unknown"}`);

				const result = await compactWithHandoff({
					pi,
					preparation,
					model,
					auth,
					customInstructions,
					signal,
					streamFn: (m, c, o) => ctx.modelRegistry.streamSimple(m, c, o),
					sessionId,
				});
				if (!result) throw new Error("пустая сводка");
				if (signal.aborted) {
					ctx.ui.notify("handoff: отменено", "warning");
					return;
				}

				const handoffText = `${HANDOFF_FRAMING}\n\n${result.summary}`;
				const parentSession =
					typeof ctx.sessionManager.getSessionFile === "function" ? ctx.sessionManager.getSessionFile() : undefined;

				const newResult = await ctx.newSession({
					...(parentSession ? { parentSession } : {}),
					setup: async (sessionManager) => {
						sessionManager.appendMessage({
							role: "user",
							content: [{ type: "text", text: handoffText }],
							timestamp: Date.now(),
						});
					},
					withSession: async (newCtx) => {
						newCtx.ui.notify("handoff: создана новая сессия", "info");
					},
				});
				if (newResult?.cancelled) {
					ctx.ui.notify("handoff: создание новой сессии отменено", "warning");
				} else {
					trace("handoff", "new session created");
				}
			} catch (err) {
				const message = timeout.aborted ? `таймаут ${timeoutMs / 1000} с` : errorMessage(err);
				ctx.ui.notify(`handoff: не удалось создать новую сессию (${message})`, "warning");
				trace("handoff", `failed: ${message}`);
			}
		},
	});
}
