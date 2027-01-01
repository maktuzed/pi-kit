// Small pure decisions of the interrupt key handling, shared by the browser bridge and its unit tests.

/** The fields of a keyboard event the plain-Enter rule reads. */
export type EnterKey = {
	readonly key: string;
	readonly altKey: boolean;
	readonly ctrlKey: boolean;
	readonly metaKey: boolean;
	readonly shiftKey: boolean;
	readonly isComposing: boolean;
	readonly keyCode: number;
};

/** Plain Enter: no modifier, not an input method's key, not composing. Alt+Enter (Queue), Shift+Enter and Mod+Enter stay theirs. */
export function isPlainEnter(event: EnterKey): boolean {
	return (
		event.key === "Enter" &&
		!event.altKey &&
		!event.ctrlKey &&
		!event.metaKey &&
		!event.shiftKey &&
		!event.isComposing &&
		event.keyCode !== 229
	);
}

/** Whether a conversation view has a run going on (`docs["pi.live"].run`, Durable's live document). */
export function isBusyView(view: unknown): boolean {
	if (typeof view !== "object" || view === null) return false;
	const docs = (view as { readonly docs?: unknown }).docs;
	if (typeof docs !== "object" || docs === null) return false;
	const live = (docs as Record<string, unknown>)["pi.live"];
	if (typeof live !== "object" || live === null) return false;
	return (live as { readonly run?: unknown }).run !== undefined;
}
