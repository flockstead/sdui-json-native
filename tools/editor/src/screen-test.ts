// 画面ドキュメントのユニットテストの実行器（仕様 docs/spec/screen-tests.md）。両実装の SduiScreenTest と同じ書式・同じ判定で、
// 共有の表 schema/samples/screen-tests と見本のテスト tools/editor/screen-tests で一致を確かめる。
// 描かずに、state・data・env とアクションの実行器（action-run.ts）と式の評価（evaluate.ts）だけで「操作 → 状態・アクション・表示」を見る。
// アプリのハンドラ・取得は、テストの given に書いた返事を返す偽物に置き換える。React に触れない。

import { isObject, type Json, type JsonObject, objectOf, put, sortedKeys } from "./json.ts";
import { strictlyEqual } from "./canonical-json.ts";
import type { ScreenDocument } from "./screen-doc.ts";
import { ScreenTestRun, type Fail, type Given } from "./screen-test-run.ts";
import { ScreenTestExpect } from "./screen-test-expect.ts";


/** 1 つの失敗。step は手順の番号（テスト全体・given の誤りは -1）、check は確かめの名前か step、target は確かめた先。 */
export interface ScreenTestFailure {
  step: number;
  check: string;
  target: string;
  message: string;
}

export interface ScreenTestResult {
  name: string | null;
  failures: ScreenTestFailure[];
}

export interface ScreenTestOptions {
  functions?: Readonly<Record<string, (args: Json[]) => Json>>;
  strings?: (key: string) => string | null;
}




const TEST_KEYS = new Set(["name", "given", "steps"]);
const GIVEN_KEYS = new Set(["state", "data", "env", "actions", "fetch"]);
const STEP_KINDS = ["tap", "event", "input", "swipe", "menu", "swipeAction", "reorder", "data", "env", "expect"];

function readGiven(value: Json | undefined, error: (message: string) => void): Given | null {
  if (value === undefined) return { state: {}, data: {}, env: {}, actions: {}, fetch: [] };
  if (!isObject(value)) {
    error("given はオブジェクトで書く");
    return null;
  }
  let ok = true;
  for (const key of sortedKeys(value)) {
    if (!GIVEN_KEYS.has(key)) {
      error(`given に知らないキー ${key}`);
      ok = false;
    }
  }
  const obj = (key: string): JsonObject => {
    if (!Object.hasOwn(value, key)) return {};
    const v = value[key];
    if (isObject(v)) return v;
    error(`given.${key} はオブジェクトで書く`);
    ok = false;
    return {};
  };
  const state = obj("state");
  const data = obj("data");
  const env = obj("env");
  const actions = obj("actions");
  let fetch: Json[] = [];
  if (Object.hasOwn(value, "fetch")) {
    if (Array.isArray(value.fetch)) fetch = value.fetch;
    else {
      error("given.fetch は配列で書く");
      ok = false;
    }
  }
  return ok ? { state, data, env, actions, fetch } : null;
}

/** テスト（`{name?, given?, steps}`）を 1 つ実行する。 */
export async function runScreenTest(doc: ScreenDocument, test: Json, options: ScreenTestOptions = {}): Promise<ScreenTestResult> {
  if (!isObject(test)) return { name: null, failures: [{ step: -1, check: "step", target: "", message: "テストはオブジェクトで書く" }] };
  const name = typeof test.name === "string" ? test.name : null;
  const failures: ScreenTestFailure[] = [];
  const givenError = (message: string) => failures.push({ step: -1, check: "step", target: "", message });
  const given = readGiven(Object.hasOwn(test, "given") ? (test.given as Json) : undefined, givenError);
  const steps = Array.isArray(test.steps) ? test.steps : null;
  if (steps === null) givenError("steps が無い（配列で書く）");
  for (const key of sortedKeys(test)) if (!TEST_KEYS.has(key)) givenError(`知らないキー ${key}`);
  if (failures.length > 0 || given === null || steps === null) return { name, failures };

  const run = new ScreenTestRun(doc, given, options);
  const expect = new ScreenTestExpect(run);
  for (const [index, step] of steps.entries()) {
    const fail: Fail = (check, target, message) => failures.push({ step: index, check, target, message });
    const kinds = isObject(step) ? Object.keys(step).filter((k) => STEP_KINDS.includes(k)) : [];
    if (!isObject(step) || Object.keys(step).length !== 1 || kinds.length !== 1) {
      fail("step", "", `手順は ${STEP_KINDS.join("・")} のどれか 1 つのキーのオブジェクトで書く`);
      continue;
    }
    const kind = kinds[0] as string;
    const value = step[kind] as Json;
    if (kind !== "expect") await run.perform(kind, value, fail);
    else if (isObject(value)) expect.check(value, fail);
    else fail("step", "", "expect はオブジェクトで書く");
    await run.deliverResults(fail);
  }
  return { name, failures };
}

/**
 * データの契約（schema/data-contract.schema.json）の見本の応答を given.data の既定にしたテスト（sdui-test.jar --data と同じ）。
 * 画面の data のうち、request が契約の match に当たり、given.data に書いていないものを `{status: success, value: 見本}` で始める。
 */
export function withContractDefaults(doc: ScreenDocument, test: Json, responses: ReadonlyArray<{ match: Readonly<Record<string, Json>>; sample: Json }>): Json {
  if (doc.data.length === 0 || !isObject(test)) return test;
  const given = test.given;
  if (given !== undefined && !isObject(given)) return test;
  const written = isObject(given) ? given.data : undefined;
  if (written !== undefined && !isObject(written)) return test;
  const data: JsonObject = { ...written };
  // 画面とテストは別のファイルなので、正規等価な名前は同じ名前とみなす。
  const names = new Set(Object.keys(data).map((k) => k.normalize("NFC")));
  let added = false;
  for (const [name, declared] of doc.data) {
    if (names.has(name.normalize("NFC")) || !isObject(declared.request)) continue;
    const request = declared.request;
    const hit = responses.find((r) => Object.entries(r.match).every(([k, v]) => Object.hasOwn(request, k) && strictlyEqual(request[k] as Json, v)));
    if (hit === undefined) continue;
    put(data, name, { status: "success", value: hit.sample });
    added = true;
  }
  if (!added) return test;
  return { ...test, given: { ...objectOf(given), data } };
}
