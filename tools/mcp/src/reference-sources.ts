// 参照（reference.ts）が読むリポジトリの正本の置き場。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Json, JsonObject } from "../../editor/src/json.ts";

/** リポジトリの直下。 */
export const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");

/** 読める仕様のファイル（docs/spec の中の名前 → パス）。 */
export const SPEC_FILES = ["schema-v1", "screen-tests", "screen-loading", "screen-explore"] as const;
export type SpecFile = (typeof SPEC_FILES)[number];

interface Capabilities {
  functions: Array<{ name: string; minArgs: number; maxArgs: number | null; since: string; example?: Json }>;
  components: Array<{ type: string; props: string[]; since: string }>;
  actions: Array<{ type: string; params: string[]; example: Json; since: string }>;
  enums: Array<{ component?: string; action?: string; prop?: string; param?: string; values: Json[] }>;
  additions: Array<{ navigation?: string; node?: string; function?: string; arg?: number; component?: string; action?: string; prop?: string; param?: string; since: string; example?: Json; older?: string }>;
}

export interface ReferenceSources {
  capabilities: Capabilities;
  schema: JsonObject;
  /** 仕様のファイル名 → 本文。 */
  specs: Record<SpecFile, string>;
  /** 見本の置き場（tools/editor/samples）と画面のテストの置き場（tools/editor/screen-tests）。 */
  samplesDir: string;
  testsDir: string;
  /** データの契約の見本（examples/shared/data-contract.json）。 */
  contractPath: string;
}

let cached: ReferenceSources | null = null;

/** リポジトリから正本を読む（サーバの間は一度だけ。正本を変えたらサーバを立ち上げ直す）。 */
export function repoSources(): ReferenceSources {
  if (cached !== null) return cached;
  const read = (...parts: string[]): string => readFileSync(join(REPO_ROOT, ...parts), "utf8");
  cached = {
    capabilities: JSON.parse(read("schema", "capabilities.json")) as Capabilities,
    schema: JSON.parse(read("schema", "sdui.schema.json")) as JsonObject,
    specs: Object.fromEntries(SPEC_FILES.map((file) => [file, read("docs", "spec", `${file}.md`)])) as Record<SpecFile, string>,
    samplesDir: join(REPO_ROOT, "tools", "editor", "samples"),
    testsDir: join(REPO_ROOT, "tools", "editor", "screen-tests"),
    contractPath: join(REPO_ROOT, "examples", "shared", "data-contract.json"),
  };
  return cached;
}

// ---- 仕様の節 ----
