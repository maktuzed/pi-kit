// The interrupt behavior in a real Chromium page against a real Pi server and session worker. A faux model calls the
// coding `bash` tool with `sleep`, keeping the conversation busy; plain Enter must abort that run and send the written
// text as a new run right away (well before the sleep would end), Alt+Enter must queue without aborting, and idle Enter
// must behave as before. Skipped unless PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN are set.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	targetPath,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));
const PROMPT = "[data-composer] [data-message]";
const STOP = "[data-composer-stop]";
const SKIP = BROWSER_SKIP === false ? false : BROWSER_SKIP;

type Setup = {
	readonly page: OpenedPage;
	readonly pi: WorkspaceId;
	readonly project: WorkspaceId;
	readonly session: SessionId;
};

/** Opens a page on a fresh project and session whose faux model answers with `script`; the session's folder is the test home. */
async function openSession(script: readonly string[]): Promise<Setup> {
	const page = await openPage(
		{ as: machineOwner, plugins: [PLUGIN, TEST_MODEL_PROVIDER], viewport: DESKTOP },
		context,
	);
	try {
		const made = await page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const by = { kind: "person", person: page.as.person } as const;
			const { workspace: project } = await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name: "Interrupt project", input: { folder: ids.folder(page.server.home) }, by },
				ctx,
			);
			const provider = await testModelProvider(
				page.server,
				{ workspace: pi, by: page.as as PagePerson, script },
				ctx,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const { workspace: sessionWorkspace } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project, name: "Busy session", input: { model }, by },
				ctx,
			);
			return { pi, project, session: sessionOf(sessionWorkspace) };
		}, context);
		await page.open(
			targetPath([made.pi, made.project, made.session], { kind: "workspace", workspace: made.session }),
		);
		await page.browser.wait(
			`document.querySelector(${JSON.stringify(PROMPT)})?.getAttribute("contenteditable") === "true"`,
		);
		return { page, ...made };
	} catch (error) {
		await page.close(context);
		throw error;
	}
}

/** Types `text` into the composer and sends `keys`: plain Enter, or Alt+Enter for Queue. */
async function send(setup: Setup, text: string, keys: "enter" | "alt-enter"): Promise<void> {
	const { browser } = setup.page;
	await browser.type(PROMPT, text);
	if (keys === "enter") {
		await browser.enter();
	} else {
		const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, modifiers: 1 };
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" });
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
	}
}

describe("interrupt in a real page", { skip: SKIP }, () => {
	it("busy plain Enter aborts the run and sends the message as a new run immediately", async () => {
		const s = await openSession([callAnswer("bash", { command: "sleep 15" }), "second answer"]);
		try {
			await send(s, "Start a long task.", "enter");
			await s.page.browser.wait(`document.querySelector(${JSON.stringify(STOP)}) !== null`);
			await new Promise((resolve) => setTimeout(resolve, 350));
			assert.equal(
				await s.page.browser.evaluate(`document.querySelector(${JSON.stringify(STOP)}) !== null`),
				true,
				"the first run must still be busy before the interrupt",
			);
			const started = Date.now();
			await send(s, "Now do the next thing.", "enter");
			await s.page.browser.wait(`document.body.innerText.includes("second answer")`);
			const elapsed = Date.now() - started;
			assert.ok(
				elapsed < 8_000,
				`expected interrupt to answer promptly, took ${elapsed} ms (steer would wait 15 s)`,
			);
			const text = await s.page.browser.evaluate<string>("document.body.innerText");
			assert.match(text, /Now do the next thing\./);
		} finally {
			await s.page.close(context);
		}
	});

	it("idle Enter sends normally", async () => {
		const s = await openSession(["idle answer"]);
		try {
			await send(s, "Hello while idle.", "enter");
			await s.page.browser.wait(`document.body.innerText.includes("idle answer")`);
			const text = await s.page.browser.evaluate<string>("document.body.innerText");
			assert.match(text, /Hello while idle\./);
		} finally {
			await s.page.close(context);
		}
	});

	it("busy Alt+Enter queues without aborting the run", async () => {
		const s = await openSession([callAnswer("bash", { command: "sleep 3" }), "queued answer"]);
		try {
			await send(s, "Start a shorter task.", "enter");
			await s.page.browser.wait(`document.querySelector(${JSON.stringify(STOP)}) !== null`);
			await new Promise((resolve) => setTimeout(resolve, 350));
			assert.equal(
				await s.page.browser.evaluate(`document.querySelector(${JSON.stringify(STOP)}) !== null`),
				true,
				"the first run must still be busy before queueing",
			);
			const started = Date.now();
			await send(s, "Queue this instead.", "alt-enter");
			await s.page.browser.wait(`document.body.innerText.includes("queued answer")`);
			const elapsed = Date.now() - started;
			assert.ok(elapsed >= 1_800, `Alt+Enter must queue behind the running tool, took only ${elapsed} ms`);
			const text = await s.page.browser.evaluate<string>("document.body.innerText");
			assert.match(text, /Queue this instead\./);
		} finally {
			await s.page.close(context);
		}
	});
});
