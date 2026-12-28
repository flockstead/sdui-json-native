// 画面のテスト（screen-test.ts）の expect の確かめ方。

import { isObject, type Json, type JsonObject, sortedKeys } from "./json.ts";
import { canonicalJson, strictlyEqual } from "./canonical-json.ts";
import { valueAt } from "./array-functions.ts";
import { embedText } from "./embedded-text.ts";
import type { NodeTarget } from "./screen-test-nodes.ts";
import { ScreenTestRun, type Fail } from "./screen-test-run.ts";

const EXPECT_KEYS = new Set(["state", "visible", "hidden", "enabled", "disabled", "text", "props", "actions", "requests", "issues"]);
/** 文字として比べる props のキー。 */
const TEXT_KEYS = ["text", "title", "label"];
/** 1 つの text に書ける部分（spans）の数の上限（両実装の MAX_SPANS と同じ）。 */
const MAX_SPANS = 1000;

/**
 * expect.text が比べる、ノードに出る文字。spans のある text は、描くときと同じく text を使わず、部分の text をつなぐ
 * （読めない部分は空文字。仕様 13.6 節）。
 */
function shownText(type: string, props: JsonObject): Json {
  if (type === "text" && Array.isArray(props.spans)) {
    return props.spans
      .slice(0, MAX_SPANS)
      .map((span) => {
        const text = isObject(span) && Object.hasOwn(span, "text") ? span.text : null;
        return typeof text === "string" ? text : typeof text === "number" || typeof text === "boolean" ? embedText(text) : "";
      })
      .join("");
  }
  const key = TEXT_KEYS.find((k) => Object.hasOwn(props, k));
  return key === undefined ? null : (props[key] as Json);
}
function contains(actual: Json, want: Json): boolean {
  if (isObject(want) && isObject(actual)) return Object.entries(want).every(([k, v]) => contains(Object.hasOwn(actual, k) ? (actual[k] as Json) : null, v as Json));
  return strictlyEqual(actual, want);
}

/** 手順の expect を確かめる。渡ったアクション・取得は、前の expect が比べ終えた続きから比べる。両実装の ScreenTestExpect と同じ。 */
export class ScreenTestExpect {
  private seenCalls = 0;
  private seenRequests = 0;
  private readonly run: ScreenTestRun;

  constructor(run: ScreenTestRun) {
    this.run = run;
  }

  /** expect を state → visible → hidden → enabled → disabled → text → props → actions → requests → issues の順に確かめる。 */
  check(expect: JsonObject, fail: Fail): void {
    const { state, text, props, actions, requests, issues }: Partial<JsonObject> = expect;
    for (const key of sortedKeys(expect)) if (!EXPECT_KEYS.has(key)) fail("step", "", `expect に知らないキー ${key}`);
    if (state !== undefined) this.checkState(state, fail);
    for (const check of ["visible", "hidden"] as const) this.checkShown(expect, check, fail);
    for (const check of ["enabled", "disabled"] as const) this.checkEnabled(expect, check, fail);
    if (text !== undefined) this.checkText(text, fail);
    if (props !== undefined) this.checkProps(props, fail);
    if (actions !== undefined) this.seenCalls = checkRecorded(actions, "actions", "アクション", this.run.calls, this.seenCalls, fail);
    if (requests !== undefined) this.seenRequests = checkRecorded(requests, "requests", "取得", this.run.requests, this.seenRequests, fail);
    if (issues !== undefined) this.checkIssues(issues, fail);
  }

  private checkState(want: Json, fail: Fail): void {
    if (!isObject(want)) return fail("step", "", "expect.state はオブジェクトで書く");
    compare(want, this.run.state, "state", (path, message) => fail("state", path, message));
  }

  private checkShown(expect: JsonObject, check: "visible" | "hidden", fail: Fail): void {
    for (const id of idList(expect, check, fail)) {
      const target = this.run.lookup(id, check, fail);
      if (target === null) continue;
      const shown = target.kind === "node" ? this.run.locals(target) !== null : target.shown;
      if (check === "visible" && !shown) fail(check, id, `${id} が出ていない`);
      if (check === "hidden" && shown) fail(check, id, `${id} が出ている`);
    }
  }

  private checkEnabled(expect: JsonObject, check: "enabled" | "disabled", fail: Fail): void {
    for (const id of idList(expect, check, fail)) {
      const target = this.run.lookup(id, check, fail);
      if (target === null) continue;
      // バーのボタン・検索欄は disabled を持たない。出ていないノードも props を評価して見る（text と同じ）。
      const props = target.kind === "node" ? this.propsOrFail(target, id, check, fail) : {};
      if (props === null) continue;
      const disabled = props.disabled === true;
      if (check === "enabled" && disabled) fail(check, id, `${id} は disabled`);
      if (check === "disabled" && !disabled) fail(check, id, `${id} は disabled でない`);
    }
  }

  private checkText(texts: Json, fail: Fail): void {
    if (!isObject(texts)) return fail("step", "", "expect.text は id → 文字 のオブジェクトで書く");
    for (const id of sortedKeys(texts)) {
      const target = this.run.lookup(id, "text", fail);
      if (target === null) continue;
      let raw: Json;
      if (target.kind === "node") {
        const props = this.propsOrFail(target, id, "text", fail);
        if (props === null) continue;
        raw = shownText(target.found.node.type, props);
      } else if (target.label !== undefined) {
        raw = this.run.evaluate(target.label, {});
      } else {
        raw = target.bind === null ? null : (valueAt(this.run.state, target.bind) ?? null);
      }
      // 描くときと同じく、数値・bool は `${}` の埋め込みと同じ文字にして比べる。
      const actual = typeof raw === "number" || typeof raw === "boolean" ? embedText(raw) : raw;
      const want = texts[id] as Json;
      if (!strictlyEqual(actual, want)) fail("text", id, `${id} の文字は ${canonicalJson(want)} のはずが ${canonicalJson(actual)}`);
    }
  }

  /** 評価した props の部分一致（text と同じく出ていないノードも評価する。値は評価したまま比べる）。 */
  private checkProps(map: Json, fail: Fail): void {
    if (!isObject(map) || Object.values(map).some((v) => !isObject(v))) return fail("step", "", "expect.props は id → props のオブジェクトで書く");
    for (const id of sortedKeys(map)) {
      const target = this.run.lookup(id, "props", fail);
      if (target === null) continue;
      if (target.kind !== "node") {
        fail("props", id, `${id} はナビゲーションのバーのボタン・検索欄で、props を比べられない（text で確かめる）`);
        continue;
      }
      const props = this.propsOrFail(target, id, "props", fail);
      if (props !== null) compare(map[id] as Json, props, id, (path, message) => fail("props", path, message));
    }
  }

  private checkIssues(want: Json, fail: Fail): void {
    if (!Array.isArray(want) || want.some((w) => typeof w !== "string")) return fail("step", "", "expect.issues は報告の種類の配列で書く");
    const got = this.run.issues;
    if (want.length !== got.length || want.some((w, i) => w !== got[i])) fail("issues", "", `報告は ${canonicalJson(want)} のはずが ${canonicalJson(got)}`);
  }

  /** 出ていなくても評価した props。項目が無ければ check の失敗にして null。 */
  private propsOrFail(target: NodeTarget, id: string, check: string, fail: Fail): JsonObject | null {
    const props = this.run.propsEvenHidden(target);
    if (props === null) fail(check, id, `${id} の項目が無い`);
    return props;
  }
}

/** expect の check に並べた id。書いていなければ空、id の配列でなければ報告して空。 */
function idList(expect: JsonObject, check: string, fail: Fail): string[] {
  if (!Object.hasOwn(expect, check)) return [];
  const ids = expect[check];
  if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) return ids;
  fail("step", "", `expect.${check} は id の配列で書く`);
  return [];
}

/** 記録 all の seen 個より後を、書いてある並びと比べる。比べ終えた数を返す（読めない書き方なら比べず seen のまま）。 */
function checkRecorded(want: Json, check: string, what: string, all: readonly Json[], seen: number, fail: Fail): number {
  if (!Array.isArray(want)) {
    fail("step", "", `expect.${check} は配列で書く`);
    return seen;
  }
  const got = all.slice(seen);
  if (want.length !== got.length || want.some((w, i) => !contains(got[i] as Json, w))) fail(check, "", `${what}は ${canonicalJson(want)} のはずが ${canonicalJson(got)}`);
  return all.length;
}

/** want のキーが actual にすべてあり同じか（オブジェクトは入れ子まで部分一致、無いキーは null）。キーは UTF-16 の順に見る。 */
function compare(want: Json, actual: Json, path: string, fail: (path: string, message: string) => void): void {
  if (isObject(want) && isObject(actual)) {
    for (const key of sortedKeys(want)) compare(want[key] as Json, Object.hasOwn(actual, key) ? (actual[key] as Json) : null, `${path}.${key}`, fail);
  } else if (!strictlyEqual(actual, want)) {
    fail(path, `${path} は ${canonicalJson(want)} のはずが ${canonicalJson(actual)}`);
  }
}
