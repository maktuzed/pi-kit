/** SPDX-License-Identifier: GPL-3.0-only */
export type { BlkOp } from "./blk-lexer.ts";
export { parseBlkOps } from "./blk-lexer.ts";
export type { TextRange } from "./blk-range.ts";
export { REPLACED_OUTPUT_NOTICE, blkReadRange, coversRange, textOfContent } from "./blk-range.ts";
