// Pure decisions of the interrupt bridge: plain Enter recognition (Alt+Enter Queue stays Queue) and the live-view busy check.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBusyView, isPlainEnter } from "../keys.ts";

const plain = {
	key: "Enter",
	altKey: false,
	ctrlKey: false,
	metaKey: false,
	shiftKey: false,
	isComposing: false,
	keyCode: 13,
};

describe("isPlainEnter", () => {
	it("accepts plain Enter only", () => {
		assert.equal(isPlainEnter(plain), true);
		assert.equal(isPlainEnter({ ...plain, altKey: true }), false); // Queue
		assert.equal(isPlainEnter({ ...plain, shiftKey: true }), false); // newline
		assert.equal(isPlainEnter({ ...plain, ctrlKey: true }), false);
		assert.equal(isPlainEnter({ ...plain, metaKey: true }), false); // Send other
		assert.equal(isPlainEnter({ ...plain, key: "Escape" }), false);
		assert.equal(isPlainEnter({ ...plain, isComposing: true }), false);
		assert.equal(isPlainEnter({ ...plain, keyCode: 229 }), false);
	});
});

describe("isBusyView", () => {
	it("is busy exactly while pi.live carries a run", () => {
		assert.equal(isBusyView({ docs: { "pi.live": { run: { turns: 1 } } } }), true);
		assert.equal(isBusyView({ docs: { "pi.live": {} } }), false);
		assert.equal(isBusyView({ docs: {} }), false);
		assert.equal(isBusyView({}), false);
		assert.equal(isBusyView(null), false);
		assert.equal(isBusyView(undefined), false);
	});
});
