// setState で見本の値（`${item}`・`${data.x.value.y}` など）を入れる state のパスと、入れる値の見本。決まりは release-data.ts の頭。

import type { ChainStep } from "./expression-reads.ts";
import { isObject, type Json, objectOf } from "./json.ts";
import { addSamples } from "./sample-values.ts";

/** たどる深さの上限（壊れた・巨大な文書で止まるため）。 */
const MAX_WALK = 512;

/** パスの段（`a.b`）。式で組み立てたもの・空の段があれば null。 */
const pathSteps = (path: string): string[] | null => (path.includes("${") || path.split(".").some((s) => s === "") ? null : path.split("."));

/** state の中の段の初めの値（無ければ null）。 */
function initialAt(state: Json | undefined, steps: readonly string[]): Json {
  let at: Json | undefined = state;
  for (const step of steps) {
    if (!isObject(at) || !Object.hasOwn(at, step)) return null;
    at = at[step];
  }
  return at ?? null;
}

/** setState・入力・scrollState が書く state のパス（setState の分は値も）。式で組み立てた path があれば dynamic。 */
function stateWriters(document: Json, library: Json | null): { others: string[][]; dynamic: boolean } {
  const others: string[][] = [];
  let dynamic = false;
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > MAX_WALK) {
      dynamic = true;
      return;
    }
    if (at === "/state") return;
    if (Array.isArray(value)) {
      value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    for (const key of ["bind", "scrollState"]) {
      const path = value[key];
      if (typeof path !== "string") continue;
      const steps = pathSteps(path);
      if (steps === null) dynamic = true;
      else others.push(steps);
    }
    if (value.type === "setState" && typeof value.path === "string" && pathSteps(value.path) === null) dynamic = true;
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${key}`, depth + 1);
  };
  visit(document, "", 0);
  if (library !== null) visit(library, "/library", 0);
  return { others, dynamic };
}

const overlaps = (a: readonly string[], b: readonly string[]): boolean => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return false;
  return true;
};

/** setState で見本の値を入れる state のパスと、その候補。 */
export class StateSamples {
  /** state のパス → 入れる値の候補（形の分からない書き込みがあれば null）。集める回ごとに作り直す。 */
  sets = new Map<string, Json[] | null>();
  private readonly writers: ReturnType<typeof stateWriters>;
  private readonly initial: Json | undefined;

  constructor(document: Json, library: Json | null) {
    this.writers = stateWriters(document, library);
    this.initial = objectOf(document).state;
  }

  /** setState が書く値の候補を足す。式で組み立てたパスは見ない。 */
  record(path: Json | undefined, values: Json[] | null): void {
    if (typeof path !== "string" || pathSteps(path) === null) return;
    addSamples(this.sets, path, values?.some((v) => v === null) ? null : values);
  }

  /** `state.…` の並びが、見本の値だけを入れるパスの下を読むなら、そのパスと候補。 */
  find(steps: readonly ChainStep[]): { path: string[]; values: Json[] } | null {
    if (this.writers.dynamic) return null;
    for (const [joined, values] of this.sets) {
      const path = joined.split(".");
      if (values === null || path.length > steps.length) continue;
      if (!path.every((key, i) => { const step = steps[i]; return step !== null && step !== undefined && "key" in step && step.key === key; })) continue;
      if (initialAt(this.initial, path) !== null) return null;
      if (this.writers.others.some((other) => overlaps(other, path))) return null;
      // 上下の別のパスへの setState も見ない。
      for (const [other] of this.sets) if (other !== joined && overlaps(other.split("."), path)) return null;
      return { path, values };
    }
    return null;
  }
}
