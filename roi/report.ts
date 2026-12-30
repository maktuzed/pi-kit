#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only */
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { roiDir } from "../lib/config.ts";
import { runReport } from "./report-core.ts";

const dir = process.argv[2] ?? roiDir(getAgentDir());
process.stdout.write(runReport(dir));
