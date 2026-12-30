/** SPDX-License-Identifier: GPL-3.0-only */
import { DEFAULT_COMPACTION_SETTINGS, estimateTokens, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { handoffTimeoutMs } from "../lib/config.ts";
import {
	createHandoffSignal,
	readSessionId,
	runContextHandoff,
} from "../shared/handoff-core.ts";
import { buildHandoffPreparation, resolveHandoffCompactionSettings } from "../shared/handoff-prep.ts";
import { HANDOFF_FORMAT, HANDOFF_FRAMING } from "../shared/handoff-format.ts";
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
			const contextSignal = "signal" in ctx && ctx.signal instanceof AbortSignal ? ctx.signal : undefined;
			const { timeout, signal } = createHandoffSignal(timeoutMs, contextSignal);
			try {
				if (signal.aborted) {
					ctx.ui.notify("handoff: отменено", "warning");
					return;
				}

				let compactionSettings = DEFAULT_COMPACTION_SETTINGS;
				try {
					compactionSettings = resolveHandoffCompactionSettings(pi.getSettings(), model, DEFAULT_COMPACTION_SETTINGS);
				} catch (error) {
					trace("handoff", `settings unavailable: ${errorMessage(error)}`);
				}
				const { messages, preparation } = buildHandoffPreparation(
					ctx.sessionManager.buildSessionProjection(),
					estimateTokens,
					compactionSettings,
				);
				if (messages.length === 0) {
					ctx.ui.notify("handoff: нечего переносить — в сессии нет сообщений", "warning");
					return;
				}

				const focus = typeof args === "string" ? args.trim() : "";
				const customInstructions = [focus, HANDOFF_FORMAT].filter(Boolean).join("\n\n");
				const sessionId = readSessionId(ctx.sessionManager);
				trace("handoff", `compacting session ${sessionId ?? "unknown"}`);

				const outcome = await runContextHandoff(pi, ctx, model, { preparation, customInstructions, signal });
				if (!outcome.ok) {
					ctx.ui.notify("handoff: нет авторизации для модели", "warning");
					return;
				}
				if (signal.aborted) {
					ctx.ui.notify("handoff: отменено", "warning");
					return;
				}
				const result = outcome.result;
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
