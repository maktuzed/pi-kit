// The compaction plugin on a session's worker: one always-installed extension holding our hook on Durable's
// `CompactionTask` (HarnessPlugins; harness.md "Hooks while held"). No kind, no toggle and no page: every conversation
// of every session in the Pi gets the hook while the plugin is on. A hook that throws is reported and skipped; this one
// currently returns undefined (Durable's own summarizer runs).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { beforeCompact } from "./hooks.ts";
import { compactionPlugin } from "./plugin.ts";

/** The extension the worker contributes to every conversation: our hook on Durable's compaction task. */
export const COMPACTION_EXTENSION = defineExtension({
	name: compactionPlugin.id("hooks"),
	hooks: [beforeCompact],
});

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [COMPACTION_EXTENSION]);
});
