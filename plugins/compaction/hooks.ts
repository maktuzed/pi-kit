// The plugin's hook on Durable's built-in compaction task (`CompactionTask`, pi-durable's CompactionHooks).
// `beforeCompact` runs after Durable selected the old prefix and before its summarizer asks a model:
//   - return { kind: "summary", summary } to use our own summary text instead of Durable's;
//   - return { kind: "decline" } to skip this compaction;
//   - return undefined to let the next hook, then Durable's summarizer, run.
//
// Starter slice: the hook is installed, but `decideCompaction` is a pass-through. Our own policy and summary land here
// next; see README.md and docs/plan.md.

import { type CompactionHooks, CompactionTask, hook } from "@earendil-works/pi-roam/v1/worker";

/** What Durable hands a `beforeCompact` hook: reason, replaced entries, model messages, first kept entry, instructions. */
export type Compaction = Parameters<CompactionHooks["beforeCompact"]>[0];

/** What our policy may answer; `undefined` leaves the compaction to the next hook and Durable. */
export type CompactionDecision = Awaited<ReturnType<CompactionHooks["beforeCompact"]>>;

/**
 * Our compaction decision. For now always `undefined`: Durable's own range selection and summarizer run unchanged,
 * so installing the plugin is safe. This is the seam where the plugin's own policy will live.
 */
export function decideCompaction(_compaction: Compaction): CompactionDecision {
	return undefined;
}

/** The `beforeCompact` hook registered on Durable's `CompactionTask`. */
export const beforeCompact = hook(CompactionTask, {
	beforeCompact: (compaction) => decideCompaction(compaction),
});
