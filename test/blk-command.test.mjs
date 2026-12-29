import assert from "node:assert/strict";
import { test } from "node:test";
import {
	REPLACED_OUTPUT_NOTICE,
	blkReadRange,
	coversRange,
	parseBlkOps,
	textOfContent,
} from "../shared/blk-command.ts";

const brief = (command) =>
	parseBlkOps(command).map((op) => `${op.kind}:${op.path}:${op.offset ?? ""}`);

test("empty command yields no operations", () => {
assert.deepEqual(parseBlkOps(""), []);
});
test("Quotes, whitespace, newlines and command separators.", () => {
assert.deepEqual(brief("blk-read 'a b.txt' --offset 10 --limit 5"), ["read:a b.txt:10"]);
assert.deepEqual(brief('blk-edit "a b.txt" --old x --new y'), ["edit:a b.txt:"]);
assert.deepEqual(brief("FOO=bar /usr/bin/blk-read /x\t\r\nblk-write y & blk-find z"), [
	"read:/x:",
	"write:y:",
	"find:z:",
]);
assert.deepEqual(brief("blk-read a | blk-edit b || blk-grep c |& blk-write d"), [
	"read:a:",
	"edit:b:",
	"grep:c:",
	"write:d:",
]);
assert.deepEqual(brief("blk-read a < in > out >> log"), ["read:a:"]);
assert.deepEqual(brief("sudo blk-read a && env blk-edit b && command blk-grep c"), [
	"read:a:",
	"edit:b:",
	"grep:c:",
]);
});
test("Backslash escapes and line continuations for the supported bash subset.", () => {
assert.deepEqual(brief("blk-read my\\ file.txt"), ["read:my file.txt:"]);
assert.deepEqual(brief('blk-read "a\\"b"'), ['read:a"b:']);
assert.deepEqual(brief('blk-read "a\\\\b"'), ["read:a\\b:"]);
assert.deepEqual(brief('blk-read "a\\$b\\`c"'), ["read:a$b`c:"]);
assert.deepEqual(brief('blk-read "a\\qb"'), ["read:a\\qb:"]);
assert.deepEqual(brief('blk-read "a\\'), ["read:a\\:"]);
assert.deepEqual(brief("blk-read 'a\\b'"), ["read:a\\b:"]);
assert.deepEqual(brief("blk-read a\\\nb"), ["read:ab:"]);
assert.deepEqual(brief('blk-read "a\\\nb"'), ["read:ab:"]);
assert.deepEqual(brief("blk-read a\\"), ["read:a\\:"]);
});
test("Wrappers, unknown commands, blk-toolkit subcommands and redirection tokens.", () => {
assert.deepEqual(brief("echo blk-read a && grep blk-edit b"), []);
assert.deepEqual(brief("blk-toolkit read a --offset 2 && blk-toolkit.sh write b && blk-toolkit nope c"), [
	"read:a:2",
	"write:b:",
]);
assert.deepEqual(brief("blk-toolkit.sh"), []);
assert.deepEqual(brief("blk-read a -- --weird.txt"), ["read:a:"]);
assert.deepEqual(brief("blk-read -- -file.txt --offset 3"), ["read:-file.txt:3"]);
assert.deepEqual(brief("blk-read --"), []);
});
test("Flags: joined values, separate consumed values, invalid offsets and extra path args.", () => {
assert.deepEqual(
	brief("blk-read a --limit 5 --max-bytes 100 --offset 4 --old x --new y --max-depth 2 --max-count 3 --type f"),
	["read:a:4"],
);
assert.deepEqual(brief("blk-read a --limit=5 --offset=7 --unknown --offset"), ["read:a:7"]);
assert.deepEqual(brief("blk-read a --offset 0 --offset -1 --offset 2.5 --offset nope --offset="), ["read:a:"]);
assert.deepEqual(brief("blk-edit a --offset 5"), ["edit:a:"]);
assert.deepEqual(brief("blk-read first second --old last"), ["read:first:"]);
assert.deepEqual(brief("blk-read --limit"), []);
assert.deepEqual(brief("blk-read a -- --offset 9 second"), ["read:a:9"]);
assert.deepEqual(brief("blk-read a --old"), ["read:a:"]);
});
test("textOfContent covers strings, arrays and malformed blocks.", () => {
assert.equal(textOfContent("plain"), "plain");
assert.equal(textOfContent(null), "");
assert.equal(textOfContent({ type: "text", text: "not-array" }), "");
assert.equal(
	textOfContent([
		{ type: "text", text: "one" },
		null,
		{ type: "image" },
		{ type: "text", text: 42 },
		{ type: "text", text: "two" },
	]),
	"one\ntwo",
);
});
test("blkReadRange: offsets, message shapes, empty/replaced output, JSON and notices.", () => {
assert.deepEqual(blkReadRange("ignored", 0), { start: 1, end: 1 });
assert.deepEqual(blkReadRange("ignored", -1), { start: 1, end: 1 });
assert.deepEqual(blkReadRange("ignored", 1.5), { start: 1, end: 1 });
assert.deepEqual(blkReadRange({ content: "one\ntwo" }), { start: 1, end: 2 });
assert.deepEqual(blkReadRange(null), { start: 1, end: 0 });
assert.deepEqual(blkReadRange({ content: [] }), { start: 1, end: 0 });
assert.deepEqual(blkReadRange({ content: "   " }), { start: 1, end: 0 });
assert.deepEqual(blkReadRange("[Output truncated - 3 tokens; command: x]"), { start: 1, end: 0 });
assert.match("[Output truncated - 3 tokens; x]", REPLACED_OUTPUT_NOTICE);
assert.match("[Output too large (3 tokens); full result text saved to /tmp/x. Read that file if needed.]", REPLACED_OUTPUT_NOTICE);
assert.match("[Stale read of /tmp/x omitted: modified]", REPLACED_OUTPUT_NOTICE);

assert.deepEqual(blkReadRange(JSON.stringify({ offset: 5, lines: ["a", "b"] }), 2), { start: 5, end: 6 });
assert.deepEqual(blkReadRange(JSON.stringify({ lines: ["a"] }), 4), { start: 4, end: 4 });
assert.deepEqual(blkReadRange(JSON.stringify({ lines: [] }), 4), { start: 4, end: 3 });
assert.deepEqual(blkReadRange('{"lines":"bad"}'), { start: 1, end: 1 });
assert.deepEqual(blkReadRange('{"not":"lines"}'), { start: 1, end: 1 });
assert.deepEqual(blkReadRange("{not json"), { start: 1, end: 1 });
assert.deepEqual(
	blkReadRange("[Showing lines 3-7 of 99. Use --offset 8 to continue.]"),
	{ start: 3, end: 7 },
);
assert.deepEqual(blkReadRange("a\nb\nc"), { start: 1, end: 3 });
});
test("coversRange covers all ordering and open-ended range branches.", () => {
assert.equal(coversRange({ start: 2, end: 5 }, { start: 1, end: 5 }), false);
assert.equal(coversRange({ start: 1, end: null }, { start: 1, end: 5 }), true);
assert.equal(coversRange({ start: 1, end: 5 }, { start: 1, end: null }), false);
assert.equal(coversRange({ start: 1, end: 5 }, { start: 1, end: 4 }), true);
assert.equal(coversRange({ start: 1, end: 4 }, { start: 1, end: 5 }), false);
});
