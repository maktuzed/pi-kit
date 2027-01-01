// Interrupt (`maktuzed.interrupt`): plain Enter while a session conversation is busy aborts the current run like Stop,
// then immediately sends the written message as a new run instead of steering or queueing it. Alt+Enter (Queue) stays
// queueing; idle Enter, chat mode and a coarse pointer (where Enter is a newline) are untouched. A failed abort falls
// through to the ordinary send, so the text is never lost.
//
// The bridge rides in the composer's `below` row (a row that takes no vertical space: its child is a `display: contents`
// span). A capture-phase `keydown` listener on that composer's `[data-composer]` panel sees plain Enter before the
// composer's own handlers: it holds the event back, awaits the same counted Stop the Stop button calls, then re-dispatches
// an untrusted Enter on the same prompt field. The built-in composer then runs its normal send path with its chips,
// attachments, mentions, model and draft preserved.

import { Composer as ElanorComposer } from "@earendil-works/elanor-react";
import { type Context, defineFacet } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef } from "react";
import { isBusyView, isPlainEnter } from "./keys.ts";
import { interruptPlugin } from "./plugin.ts";

type Abort = (context: Context) => Promise<unknown>;

type Latest = {
	readonly busy: boolean;
	readonly abort: Abort | undefined;
	readonly overlap:
		| (<T>(
				call: (context: Context) => T | Promise<T>,
		  ) => Promise<
				{ readonly kind: "done"; readonly value: T } | { readonly kind: "failed"; readonly error: string }
		  >)
		| undefined;
	readonly empty: boolean;
	readonly disabled: boolean;
	readonly readOnly: boolean;
};

/** An untrusted Enter on `prompt` after the abort, with the key fields the composer's rules read. */
function dispatchEnter(prompt: HTMLElement, allowed: WeakSet<Event>): void {
	const event = new KeyboardEvent("keydown", {
		key: "Enter",
		code: "Enter",
		keyCode: 13,
		which: 13,
		bubbles: true,
		cancelable: true,
		composed: true,
	} as KeyboardEventInit);
	if (event.keyCode !== 13) Object.defineProperty(event, "keyCode", { configurable: true, get: () => 13 });
	if (event.which !== 13) Object.defineProperty(event, "which", { configurable: true, get: () => 13 });
	allowed.add(event);
	try {
		prompt.dispatchEvent(event);
	} finally {
		allowed.delete(event);
	}
}

/**
 * The composer's slot bridge: a display-contents span inside the below row; the composer's `[data-composer]` panel,
 * found through the shared dock parent beside that row (or as an ancestor), gets the capture listener for this composer only.
 */
function InterruptBridge({ where }: ComposerButtonProps) {
	const session = where.session;
	const conversation = where.conversation;
	const hold = useHeld(
		AgentConversation,
		session === undefined || conversation === undefined ? undefined : { session, conversation },
		["view"] as const,
	);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const status = ElanorComposer.useStatus();
	const anchor = useRef<HTMLSpanElement>(null);
	const busy = hold.kind === "ready" && isBusyView(hold.held.data.view);
	const abort = hold.kind === "ready" ? hold.held.can.stop?.abort : undefined;
	const latest = useRef<Latest>({
		busy: false,
		abort: undefined,
		overlap: undefined,
		empty: true,
		disabled: false,
		readOnly: false,
	});
	const allowed = useRef(new WeakSet<Event>());
	const inFlight = useRef(false);

	// Refresh the event handler's view of the hold and status at commit, before the next key can arrive.
	useLayoutEffect(() => {
		latest.current = {
			busy,
			abort: abort as Abort | undefined,
			overlap: action.overlap,
			empty: status.empty,
			disabled: status.disabled,
			readOnly: status.readOnly,
		};
	});

	useLayoutEffect(() => {
		if (session === undefined || conversation === undefined) return;
		const anchorEl = anchor.current;
		// The below row sits beside the panel under one dock element, so take the panel from their shared parent.
		const row = anchorEl?.closest<HTMLElement>("[data-composer-below]");
		const panel =
			row?.parentElement?.querySelector<HTMLElement>("[data-composer]") ??
			anchorEl?.closest<HTMLElement>("[data-composer]");
		if (panel === null || panel === undefined) return;

		const listener = (event: KeyboardEvent) => {
			// A re-dispatched event is the built-in send path's, never ours.
			if (allowed.current.has(event)) return;
			if (!isPlainEnter(event)) return;
			const target = event.target;
			if (!(target instanceof Element)) return;
			const prompt = target.closest<HTMLElement>("[data-message]");
			if (prompt === null || !panel.contains(prompt)) return;
			// An input method's composition, the completion popup and touch keyboards keep Enter first.
			if (prompt.hasAttribute("data-popup-open")) return;
			if (window.matchMedia("(pointer: coarse)").matches) return;
			// Empty, disabled and read-only drafts keep Enter's ordinary meaning.
			if (latest.current.empty || latest.current.disabled || latest.current.readOnly) return;
			// Chat mode sends to the people while the agent works: leave that path alone.
			if (panel.querySelector('[data-composer-chat-mode="on"]') !== null) return;

			if (inFlight.current) {
				event.preventDefault();
				event.stopImmediatePropagation();
				return;
			}
			if (!latest.current.busy) return;
			const abortNow = latest.current.abort;
			const overlap = latest.current.overlap;
			if (abortNow === undefined || overlap === undefined) return;

			event.preventDefault();
			event.stopImmediatePropagation();
			inFlight.current = true;
			void (async () => {
				try {
					await overlap((ctx) => abortNow(ctx));
				} catch {
					// A failed abort still sends the message: it is never lost.
				}
				try {
					if (prompt.isConnected) dispatchEnter(prompt, allowed.current);
				} finally {
					inFlight.current = false;
				}
			})();
		};
		panel.addEventListener("keydown", listener, true);
		return () => panel.removeEventListener("keydown", listener, true);
	}, [session, conversation]);

	if (session === undefined || conversation === undefined) return null;
	return <span data-interrupt-bridge="" ref={anchor} style={{ display: "contents" }} />;
}

export default defineFacet((_host, self) => {
	composerPart(self, {
		slot: "below",
		part: interruptPlugin.id("bridge"),
		component: InterruptBridge,
	});
});
