/* SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { installConnectTimeout, loadUndici } from "./dispatcher.ts";

export default function connectTimeout(pi: ExtensionAPI): void {
	installConnectTimeout(pi, loadUndici());
}
