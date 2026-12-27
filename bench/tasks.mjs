/* Fixed benchmark tasks with deterministic checks. No network, no hidden state. */
export const TASKS = [
	{
		id: "fix-add",
		setup: () => ({ "app.ts": "export function add(a: number, b: number) { return a - b; }\n" }),
		prompt: "Fix the bug in app.ts: add should return a + b. Verify with node --experimental-strip-types.",
		check: (files) => {
			const src = files["app.ts"] ?? "";
			if (!src.includes("a + b")) return "app.ts does not contain a + b";
			return null;
		},
	},
	{
		id: "read-lines",
		setup: () => ({ "notes.txt": "alpha\nbeta\ngamma\n" }),
		prompt: "Read notes.txt and list all three lines in your final answer.",
		check: (_files, finalText) => {
			for (const word of ["alpha", "beta", "gamma"]) {
				if (!finalText.includes(word)) return `missing ${word} in answer`;
			}
			return null;
		},
	},
	{
		id: "create-file",
		setup: () => ({}),
		prompt: "Create result.txt containing exactly the word READY and report its path.",
		check: (files) => (files["result.txt"]?.includes("READY") ? null : "result.txt missing READY"),
	},
	{
		id: "no-touch",
		setup: () => ({ "a.txt": "one\n", "b.txt": "two\n" }),
		prompt: "List the files in the current workspace. Do not modify anything.",
		check: (files) => {
			const names = Object.keys(files).sort().join(",");
			if (names !== "a.txt,b.txt") return `unexpected files: ${names}`;
			if (files["a.txt"] !== "one\n" || files["b.txt"] !== "two\n") return "workspace was modified";
			return null;
		},
	},
];
