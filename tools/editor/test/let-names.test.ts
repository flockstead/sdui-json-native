// ノードの let（式に付けた名前。仕様 1.1 節）を、公開の前の検査・見本の描画・コンポーネントの書き換えがどう読むか。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { detachComponent } from "../src/component-detach.ts";
import { layoutShape, makeComponent, withLetNames } from "../src/components.ts";
import type { DataContract } from "../src/data-contract.ts";
import { checkDataContract } from "../src/release-data.ts";
import { PENDING_LET, pendingValue, partsText, sampleParts } from "../src/sample-data.ts";
import { resolveReporting } from "../src/sample.ts";
import { dependsOnPendingData } from "../src/pending-visible.ts";
import { requiredLibrary } from "../src/release-library.ts";
import { checkScopes } from "../src/release-scopes.ts";
import { letPlan } from "../src/let-order.ts";
import { innerLocals, parseScreenDocument } from "../src/screen-doc.ts";

const doc = (value: unknown): Json => value as Json;
const text = (value: string, rest: object = {}) => ({ type: "text", props: { text: value }, ...rest });
const scopes = (document: unknown) => checkScopes(doc(document)).map((i) => `${i.path} ${i.message}`);

test("付けた部品の props・イベント・子孫から読む let.名前 は知らせない。付けていない名前は、近い名前を添えて知らせる", () => {
  const body = {
    type: "column",
    let: { sale: "${state.price * 2}" },
    children: [text("${let.sale}・${let.slae}"), { type: "button", props: { title: "${let.sale}" }, onTap: [{ type: "request", request: { n: "${let.sale}" }, onSuccess: [{ type: "track", name: "${let.sale}" }] }] }],
    data: { d: { request: { n: "${let.sale}" } } },
  };
  assert.deepEqual(scopes({ body }), ["/body/children/0/props/text let.slae をここで読んでも、いつも null（囲む部品の let にこの名前が無い（sale の書き間違い？））"]);
});

test("自分の visible・sticky・swipeActions からは自分の名前を読めない。外側の同じ名前なら読める", () => {
  const own = (key: string) => scopes({ body: { type: "column", children: [{ ...text("x"), let: { on: true }, [key]: "${let.on}" }] } });
  for (const key of ["visible", "sticky"]) {
    assert.equal(own(key).length, 1, key);
    assert.match(own(key)[0] ?? "", /この部品で付けた名前を読めない/, key);
  }
  assert.deepEqual(scopes({ body: { type: "column", let: { on: true }, children: [text("x", { visible: "${let.on}", let: { on: "${let.on}" } })] } }), []);
});

test("並べた名前どうしは読める。互いに読み合う名前・囲む部品に無い自分の名前・丸ごと読む値からの読み方を知らせる", () => {
  const own = (names: object, outer: object = {}) => scopes({ body: { type: "column", let: outer, children: [text("x", { let: names })] } }).map((line) => line.replace("/body/children/0/let", ""));
  assert.deepEqual(own({ v: "${state.item}", left: "${let.v.stock}", "row": { t: "${let.left}" } }), []);
  assert.deepEqual(own({ a: "${let.b}", b: "${let.a}", c: "${let.b}" }), [
    "/a let.a の値が決まらない（let.b と互いに読み合っているか、読み合う名前を読んでいる）。決まらない名前は null として計算する",
    "/b let.b の値が決まらない（let.a と互いに読み合っているか、読み合う名前を読んでいる）。決まらない名前は null として計算する",
    "/c let.c の値が決まらない（let.b と互いに読み合っているか、読み合う名前を読んでいる）。決まらない名前は null として計算する",
  ]);
  // 自分と同じ名前は、囲む部品の値に重ねるふつうの書き方。囲む部品に無ければ知らせる。
  assert.deepEqual(own({ v: "${let.v + 1}" }, { v: 1 }), []);
  assert.deepEqual(own({ a: "${let.a}" }), ["/a let.a をここで読んでも、いつも null（自分と同じ名前は、囲む部品の let の値を読む。囲む部品の let にこの名前が無い）"]);
  // 囲む部品に同じ名前があっても、並べた方を読む。書き間違いには、並べた名前も候補に出す。
  assert.deepEqual(own({ v: 2, a: "${let.v}" }, { v: 1 }), []);
  assert.deepEqual(own({ price: 2, a: "${let.prise}" }), ["/a let.prise をここで読んでも、いつも null（囲む部品の let にこの名前が無い（price の書き間違い？））"]);
  assert.deepEqual(own({ a: "${let[state.k] ?? let.b}", b: 1 }, { out: 1 }), ["/a let.b をここで読んでも、いつも null（let を丸ごと読む値・式で引く値からは、並べた名前を読めない）"]);
});

test("共有の表 schema/samples/scopes/let.json：並べた名前を、読まれる方から先に評価する", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../../schema/samples/scopes/let.json", import.meta.url), "utf8")) as { cases: Array<{ name: string; let: JsonObject; outer?: JsonObject; state?: JsonObject; expect: JsonObject; reports: string[]; issues: string[] }> };
  assert.ok(cases.length > 20);
  for (const c of cases) {
    const node = parseScreenDocument(doc({ body: { type: "text", let: c.let } })).body;
    assert.ok(node, c.name);
    const issues: string[] = [];
    const locals: Record<string, Json> = c.outer === undefined ? {} : { let: c.outer };
    const evaluate = (value: Json, scope: Readonly<Record<string, Json>>): Json => resolveReporting(value, { state: c.state ?? {}, data: {}, env: {}, ...scope }, { strings: () => null }, "", () => {});
    const inner = innerLocals(node, locals, evaluate, {}, (name) => issues.push(`evaluationStepLimit@body.let.${name}`));
    assert.deepEqual(letPlan(c.let).stuck.map((name) => `invalidNode@body.let.${name}`), c.reports, c.name);
    assert.deepEqual(inner.let, c.expect, c.name);
    assert.deepEqual(issues, c.issues, c.name);
    // 見本の描画も同じ値。
    assert.deepEqual(withLetNames({ state: c.state ?? {}, data: {}, env: {}, ...locals }, c.let).let, c.expect, `${c.name}: 見本`);
  }
});

test("契約の検査と待ちの目印も、並べた名前を通して見る。部品にまとめられる", () => {
  const contract: DataContract = { responses: [{ match: { path: "/item" }, sample: { product: { name: "かばん" } } }] };
  const found = checkDataContract(doc({ data: { item: { request: { path: "/item" } } }, body: { type: "column", let: { name: "${let.p.nmae}", p: "${data.item.value.product}" }, children: [text("${let.p.name}")] } }), contract);
  assert.deepEqual(found.map((i) => i.path), ["/body/let/name"]);
  const scope = withLetNames({ state: {}, data: {}, env: {} }, { b: "${let.a.name}", a: "${data.item.value}" });
  assert.deepEqual(Object.keys(scope[PENDING_LET] as JsonObject).sort(), ["a", "b"]);
  const screen = (names: object) => doc({ version: 1, body: { type: "column", children: [text("${let.b}", { let: names })] } });
  const path = [{ slot: "children", index: 0 }] as unknown as Parameters<typeof makeComponent>[1];
  assert.ok(makeComponent(screen({ a: 1, b: "${let.a}" }), path, "x"));
  assert.equal(makeComponent(screen({ a: 1, b: "${let.c}" }), path, "x"), null);
});

test("部品の中・名前付きのアクション・onResult の中からは、使う所の名前が見えない", () => {
  const found = scopes({
    components: { card: { args: { p: 0 }, body: { type: "column", let: { tax: "${args.p}" }, children: [text("${let.tax}・${let.out}")] } } },
    actions: { save: [{ type: "track", name: "${let.out}" }] },
    body: { type: "column", let: { out: 1 }, children: [{ type: "@component/card", args: { p: "${let.out}" } }, { type: "button", onTap: [{ type: "navigate", route: "a", onResult: [{ type: "track", name: "${let.out}" }] }] }] },
  });
  assert.deepEqual(found.map((line) => line.split(" ")[0]), ["/components/card/body/children/0/props/text", "/actions/save/0/name", "/body/children/1/onTap/0/onResult/0/name"]);
});

test("名前で引かない let・名前の書けない名前。let だけを読むのは、名前が 1 つでも見えていればよい", () => {
  assert.equal(scopes({ body: text("${let}") }).length, 1);
  assert.deepEqual(scopes({ body: { type: "column", let: { a: 1 }, children: [text("${let}")] } }), []);
  assert.equal(scopes({ body: { type: "column", let: { が: 1 }, children: [text("${let['が']}")] } }).length, 1);
});

test("データの契約：let に付けた取得した値の、見本の応答に無いパスを知らせる。自分の visible は外側の名前で見る", () => {
  const contract: DataContract = { responses: [{ match: { path: "/item" }, sample: { product: { name: "かばん", price: 100 } } }] };
  const issues = checkDataContract(
    doc({
      data: { item: { request: { path: "/item" } } },
      body: {
        type: "column",
        let: { p: "${data.item.value.product}" },
        children: [text("${let.p.name}・${let.p.nmae}"), text("${let.p.x}", { let: { p: { x: 1 } }, visible: "${let.p.prise > 1}" })],
      },
    }),
    contract,
  );
  assert.deepEqual(issues.map((i) => i.path), ["/body/children/0/props/text", "/body/children/1/visible"]);
});

test("見本の描画の範囲：値は外側の範囲で評価し、同じ名前は内側が優先する", () => {
  const outer = withLetNames({ state: { n: 2 } }, doc({ a: "${state.n}", b: "外 👜", 名: 1 }));
  assert.deepEqual(outer.let, { a: 2, b: "外 👜" });
  assert.deepEqual(withLetNames(outer, doc({ a: "${let.a * 10}", c: "${let.a}" })).let, { a: 20, b: "外 👜", c: 20 });
  assert.equal(withLetNames(outer, undefined), outer);
  const shape = layoutShape(doc({ type: "column", let: { w: "fill" }, props: { width: "${let.w}" } }), {}, {}, {});
  assert.equal((shape as { props: { width: Json } }).props.width, "fill");
});

test("コンポーネントにするとき・解除するとき、外側の let の名前を読むなら断る", () => {
  const screen = (child: object) => doc({ version: 1, body: { type: "column", let: { a: 1 }, children: [child] } });
  const path = [{ slot: "children", index: 0 }] as unknown as Parameters<typeof makeComponent>[1];
  assert.equal(makeComponent(screen(text("${let.a}")), path, "x"), null);
  assert.ok(makeComponent(screen(text("${let.b}", { let: { b: 1 } })), path, "x"));
  const use = { type: "@component/card", args: { v: "${let.a}" } };
  const components = (body: object) => ({ card: { args: { v: 0 }, body } });
  const detach = (body: object) => detachComponent({ ...(screen(use) as JsonObject), components: components(body) as unknown as Json }, path);
  assert.equal(detach({ type: "column", let: { a: 2 }, children: [text("${args.v}")] }).ok, false);
  assert.equal(detach({ type: "column", children: [text("${args.v}")] }).ok, true);
});

test("let を書いた画面は 0.4.0 のライブラリが要る。空・null は数えない", () => {
  assert.equal(requiredLibrary(doc({ body: text("x", { let: { a: 1 } }) })).version, "0.4.0");
  assert.equal(requiredLibrary(doc({ body: text("x", { let: null }) })).version, "0.1.0");
});

test("見本の描画：まだ無い取得したデータに付けた名前も、データをじかに読むときと同じに目印・分からない条件にする", () => {
  const entry = (value: Json): Json => ({ status: "success", value, error: null });
  const base = { state: { n: 2 }, data: { item: entry(null), known: entry({ name: "かばん 👜" }) } };
  const scope = withLetNames(base, doc({ p: "${data.item.value.product}", many: "${length(data.item.value.rows) > 2}", n: "${state.n}", k: "${data.known.value}" }));
  const words = (value: string) => partsText(sampleParts(value, scope));
  assert.equal(words("${let.p.name}円"), "‹item.product.name›円");
  assert.equal(pendingValue("${let.p.images}", scope), "item.product.images");
  assert.equal(words("${let.n}・${let.k.name}"), "2・かばん 👜");
  assert.equal(pendingValue("${let.k.none}", scope), null);
  for (const visible of ["${let.many}", "${let.p.stock > 0}", "${!let.many && let.n == 2}"]) assert.equal(dependsOnPendingData(visible, scope), true, visible);
  for (const visible of ["${let.n > 1}", "${let.many && let.n == 3}", "${'let.many' == 'x'}"]) assert.equal(dependsOnPendingData(visible, scope), false, visible);
  // 内側で付け直した名前は内側の値で決まり、並べた名前もその値を読む。外側の名前に付けた名前は、外側と同じに扱う。
  const inner = withLetNames(scope, doc({ p: { name: "が" }, q: "${let.p.name}", r: "${let.many}" }));
  assert.equal(partsText(sampleParts("${let.p.name}・${let.q}", inner)), "が・が");
  assert.equal(dependsOnPendingData("${let.r}", inner), true);
});

test("並べた名前を読む値は、値の数・深さ・合計の上限を超えたら null にして知らせる（倍々に増えても止まる）", () => {
  const evaluated = (names: JsonObject, state: JsonObject): [JsonObject, string[]] => {
    const node = parseScreenDocument(doc({ body: { type: "text", let: names } })).body;
    assert.ok(node);
    const over: string[] = [];
    const evaluate = (value: Json, scope: Readonly<Record<string, Json>>): Json => resolveReporting(value, { state, data: {}, env: {}, ...scope }, { strings: () => null }, "", () => {});
    const inner = innerLocals(node, {}, evaluate, {}, (name) => over.push(name)).let as JsonObject;
    assert.deepEqual(withLetNames({ state, data: {}, env: {} }, names).let, inner);
    return [inner, over];
  };
  const wrap = { a: "${state.v}", b: ["${let.a}"] };
  for (const [count, over] of [[99_997, []], [99_998, []], [99_999, ["b"]]] as const) assert.deepEqual(evaluated(wrap, { v: Array(count).fill(null) })[1], over, `${count}`);
  const both = { a: "${state.v}", b: "${let.a}", c: "${let.a}" };
  for (const [count, over] of [[49_999, []], [50_000, ["c"]]] as const) assert.deepEqual(evaluated(both, { v: Array(count).fill(null) })[1], over, `${count}`);
  for (const [length, over] of [[500_000, []], [500_001, ["c"]]] as const) assert.deepEqual(evaluated(both, { v: "が".repeat(length) })[1], over, `${length}`);
  let deep: Json = 1;
  for (let i = 0; i < 511; i++) deep = [deep];
  const [found, over] = evaluated({ base: "${state.v}", ok: ["${let.base}"], over: ["${let.ok}"], after: ["${let.over}"] }, { v: deep });
  assert.deepEqual([over, found.over, found.after], [["over"], null, [null]]);
  const doubling: JsonObject = { n0: 0 };
  for (let i = 1; i < 60; i++) doubling[`n${i}`] = [`\${let.n${i - 1}}`, `\${let.n${i - 1}}`];
  assert.ok(evaluated(doubling, {})[1].length > 0);
});

test("外側の同じ名前を包み直す let を入れ子にしても、上限で止まる", () => {
  let scope: Parameters<typeof withLetNames>[0] = { state: {}, data: {}, env: {} };
  const seen: Json[] = [];
  for (let i = 0; i < 40; i++) {
    scope = withLetNames(scope, { v: ["${let.v}", "${let.v}"] });
    seen.push((scope.let as JsonObject).v ?? null);
  }
  assert.ok(seen.includes(null));
});

test("見本の描画：まだ無いデータの名前を決まっている値で隠したら、並べた名前もその値で描く", () => {
  const outer = withLetNames({ state: {}, data: { item: { status: "idle", value: null, error: null } }, env: {} }, { v: "${data.item.value.name}" });
  const inner = withLetNames(outer, { v: "固定", a: "${let.v}", on: "${let.v == '固定'}" });
  assert.equal(partsText(sampleParts("${let.a}", inner)), "固定");
  assert.equal(dependsOnPendingData("${let.on}", inner), false);
});
