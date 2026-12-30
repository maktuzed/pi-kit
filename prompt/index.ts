/* SPDX-License-Identifier: GPL-3.0-only */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { promptSkillFile } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";
import { applyPromptOptions, renderSkill } from "./profiles.ts";

/**
 * prompt — thin Pi event wiring around the baseline prompt rules and the
 * on-demand docs skill. Prompt shaping lives in prompt/profiles.ts; this
 * entrypoint only applies it to before_agent_start and maintains the cached
 * SKILL.md write.
 */
export default function prompt(pi: ExtensionAPI): void {
	pi.on("before_agent_start", (event) => {
		applyPromptOptions(event.systemPromptOptions);
	});

	pi.on("resources_discover", () => {
		const skillFile = promptSkillFile(getAgentDir());
		const content = renderSkill();
		try {
			if (readFileSync(skillFile, "utf8") === content) return { skillPaths: [skillFile] };
		} catch (error) {
			trace("prompt", `pi skill cache read: ${errorMessage(error)}`);
		}
		mkdirSync(dirname(skillFile), { recursive: true });
		writeFileSync(skillFile, content, "utf8");
		trace("prompt", `wrote pi skill cache ${skillFile}`);
		return { skillPaths: [skillFile] };
	});
}
