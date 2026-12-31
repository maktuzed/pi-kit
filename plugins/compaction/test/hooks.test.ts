// The hook's starter behaviour: it passes, leaving range selection and summarization to Durable unchanged.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { decideCompaction } from "../hooks.ts";

it("passes compaction to Durable's summarizer for now", () => {
	for (const reason of ["manual", "threshold", "overflow"] as const) {
		assert.equal(decideCompaction({ reason, entries: [], messages: [], firstKept: ids.entry(1) }), undefined);
	}
});
