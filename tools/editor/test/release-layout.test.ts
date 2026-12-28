import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { Json } from "../src/json.ts";
import { checkLayout } from "../src/release-layout.ts";

const found = (document: unknown) => checkLayout(document as Json).map((i) => i.path);
const screen = (body: unknown) => ({ version: 1, body });
const text = { type: "text", props: { text: "新着" } };
const hscroll = { type: "scroll", props: { axis: "horizontal" }, children: [{ type: "row", props: { spacing: 8 }, children: [text] }] };

test("高さの無い row の子が横の scroll だけなら見つける（#1336 の形）", () => {
  assert.deepEqual(found(screen({ type: "column", children: [{ type: "row", props: { width: "fill" }, children: [hscroll] }] })), ["/body/children/0"]);
});

test("合わせる子だけ（pager・list・height: fill）なら見つけ、panel は数えない", () => {
  const pager = { type: "pager", children: [text] };
  const list = { type: "list", props: { items: "${data.items}" }, template: text };
  const fill = { type: "column", props: { height: "fill" }, children: [text] };
  const panel = { type: "panel", children: [text] };
  assert.deepEqual(found(screen({ type: "row", children: [pager, list, fill, panel] })), ["/body"]);
});

test("高さを決める子が 1 つでもあれば、row か子に大きさがあれば、見つけない", () => {
  assert.deepEqual(found(screen({ type: "row", children: [hscroll, text] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { height: 44 }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { height: "fill" }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { aspectRatio: 3 }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { style: "chips" }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ ...hscroll, props: { axis: "horizontal", height: 44 } }] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ ...hscroll, props: { axis: "horizontal", style: "chips" } }] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ type: "pager", props: { aspectRatio: 1.5 }, children: [text] }] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ type: "panel", children: [text] }] })), []);
  assert.deepEqual(found(screen({ type: "column", children: [hscroll] })), []);
});

test("null の height・aspectRatio・style は書かないのと同じ", () => {
  assert.deepEqual(found(screen({ type: "row", props: { height: null, aspectRatio: null, style: null }, children: [{ ...hscroll, props: { axis: "horizontal", height: null } }] })), ["/body"]);
});

test("spacer は高さを足さないので数えず、折り返す row の子はほかの子に合わせないので見ない", () => {
  assert.deepEqual(found(screen({ type: "row", children: [hscroll, { type: "spacer" }] })), ["/body"]);
  assert.deepEqual(found(screen({ type: "row", children: [hscroll, { type: "spacer", props: { minLength: 8 } }] })), ["/body"]);
  assert.deepEqual(found(screen({ type: "row", children: [hscroll, { type: "spacer", props: { height: 44 } }] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [{ type: "spacer" }] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { wrap: true }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { wrap: "${state.many}" }, children: [hscroll] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { wrap: false }, children: [hscroll] })), ["/body"]);
});

test("row の中の width の無い column の子が、どれも幅をほかの子に合わせるなら見つける", () => {
  const wide = { type: "text", props: { text: "新着", width: "fill" } };
  const cell = (props: unknown, ...children: unknown[]) => ({ type: "column", ...(props === undefined ? {} : { props }), children });
  assert.deepEqual(found(screen({ type: "row", children: [cell(undefined, wide), text] })), ["/body/children/0"]);
  assert.deepEqual(found(screen({ type: "row", children: [cell({ minWidth: 88, maxHeight: 200 }, wide, wide)] })), ["/body/children/0"]);
  assert.deepEqual(found(screen({ type: "row", props: { items: "${state.rows}" }, template: cell(undefined, wide) })), ["/body/template"]);
  assert.deepEqual(found(screen({ type: "row", children: [{ type: "column", props: { items: "${state.rows}" }, template: wide }] })), ["/body/children/0"]);
  for (const props of [{ width: 100 }, { width: "fill" }, { maxWidth: 200 }, { aspectRatio: 1 }, { style: "card" }]) {
    assert.deepEqual(found(screen({ type: "row", children: [cell(props, wide)] })), [], JSON.stringify(props));
  }
  assert.deepEqual(found(screen({ type: "row", children: [cell(undefined, wide, text)] })), []);
  assert.deepEqual(found(screen({ type: "row", children: [cell(undefined, { type: "text", props: { text: "新着", width: "fill", maxWidth: 200 } })] })), []);
  assert.deepEqual(found(screen({ type: "row", props: { wrap: true }, children: [cell(undefined, wide)] })), []);
  assert.deepEqual(found(screen({ type: "column", children: [cell(undefined, wide)] })), []);
  // 折り返す row は、width: fill を書いてもほかの子に合わせない。
  assert.deepEqual(found(screen({ type: "row", children: [cell(undefined, { type: "row", props: { wrap: true, width: "fill" }, children: [text] })] })), []);
});

test("見る向きに大きさの上限が無い所の firstFit（2 つ目からの候補が出ない）を見つける", () => {
  const fit = (props?: unknown) => ({ type: "firstFit", ...(props === undefined ? {} : { props }), children: [text, text] });
  const box = (type: string, props: unknown, child: unknown) => screen({ type, props, children: [child] });
  assert.deepEqual(found(box("scroll", { axis: "horizontal" }, fit())), ["/body/children/0"]);
  assert.deepEqual(found(box("scroll", { axis: "horizontal", width: 300 }, { type: "column", children: [fit()] })), ["/body/children/0/children/0"]);
  assert.deepEqual(found(box("marquee", {}, fit())), ["/body/children/0"]);
  assert.deepEqual(found(screen({ type: "list", props: { axis: "horizontal", items: [1] }, template: fit() })), ["/body/template"]);
  assert.deepEqual(found(box("scroll", {}, fit({ axis: "vertical" }))), ["/body/children/0"]);
  assert.deepEqual(found(screen({ type: "grid", props: { items: [1], columns: 2 }, template: fit({ axis: "vertical" }) })), ["/body/template"]);
  // 上限のある所・向きの違う所・決められない所・候補が 1 つのもの
  assert.deepEqual(found(screen(fit())), []);
  assert.deepEqual(found(box("scroll", {}, fit())), []);
  assert.deepEqual(found(box("scroll", { axis: "${state.axis}" }, fit())), []);
  assert.deepEqual(found(box("scroll", { axis: "horizontal" }, fit({ width: 200 }))), []);
  assert.deepEqual(found(box("scroll", { axis: "horizontal" }, fit({ maxWidth: 200 }))), []);
  assert.deepEqual(found(box("scroll", { axis: "horizontal" }, { type: "column", props: { width: 200 }, children: [fit()] })), []);
  assert.deepEqual(found(box("scroll", { axis: "horizontal" }, { type: "pager", props: { width: 200 }, children: [fit()] })), []);
  assert.deepEqual(found(box("scroll", { axis: "horizontal" }, { type: "firstFit", children: [text] })), []);
  assert.deepEqual(found({ version: 1, body: text, components: { "a/b": { body: { type: "marquee", children: [fit()] } } } }), ["/components/a~1b/body/children/0"]);
});

test("list の template・async の中の row も見る", () => {
  const row = { type: "row", children: [hscroll] };
  assert.deepEqual(found(screen({ type: "list", props: { items: "${data.items}" }, template: row })), ["/body/template"]);
  assert.deepEqual(found(screen({ type: "async", props: { source: "items" }, content: row })), ["/body/content"]);
});

test("見本の画面には、この置き方が無い", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const at = join(dir, name);
      if (statSync(at).isDirectory()) walk(at);
      else if (name.endsWith(".json")) files.push(at);
    }
  };
  walk(new URL("../samples", import.meta.url).pathname);
  const hits = files.flatMap((file) => found(JSON.parse(readFileSync(file, "utf8"))).map((path) => `${file}${path}`));
  assert.deepEqual(hits, []);
});

const badge = (offset: unknown) => ({ type: "text", props: { text: "1", width: 32, height: 32, offset } });
const photo = { type: "image", props: { src: "https://example.com/a.png", aspectRatio: 1 } };
const overlay = (alignment: unknown, offset: unknown, extra: Record<string, unknown> = {}) =>
  screen({ type: "stack", props: { ...(alignment === undefined ? {} : { alignment }), ...extra }, children: [photo, badge(offset)] });
const messages = (document: unknown) => checkLayout(document as Json).map((i) => i.message);
const first = (document: unknown): string => messages(document)[0] ?? "";

test("角に寄せた札の offset が片方は外・片方は内なら見つける（#1523 の番号の札の形）", () => {
  assert.deepEqual(found(overlay("bottomStart", { x: -6, y: -6 })), ["/body/children/1/props/offset"]);
  assert.match(first(overlay("bottomStart", { x: -6, y: -6 })), /横は親の外へ、縦は内へ/);
  assert.match(first(overlay("topEnd", { x: -4, y: -4 })), /縦は親の外へ、横は内へ/);
  // 書いていない alignment は topStart。
  assert.deepEqual(found(overlay(undefined, { x: -6, y: 6 })), ["/body/children/1/props/offset"]);
});

test("両方内・両方外・片方 0・中央に寄せた向きは見つけない", () => {
  assert.deepEqual(found(overlay("bottomStart", { x: 6, y: -6 })), []);
  assert.deepEqual(found(overlay("bottomStart", { x: -6, y: 6 })), []);
  assert.deepEqual(found(overlay("bottomStart", { x: -6 })), []);
  assert.deepEqual(found(overlay("bottomStart", { x: 0, y: -6 })), []);
  assert.deepEqual(found(overlay("bottom", { x: -6, y: -6 })), []);
  assert.deepEqual(found(overlay("start", { x: -6, y: 6 })), []);
  assert.deepEqual(found(overlay("center", { x: -6, y: 6 })), []);
});

test("角丸・ぼかしのある stack の子を外へずらすと切れるので見つけ、内へなら見つけない", () => {
  assert.deepEqual(found(overlay("topEnd", { x: 6, y: -6 }, { cornerRadius: 12 })), ["/body/children/1/props/offset"]);
  assert.match(first(overlay("topEnd", { x: 6 }, { blur: 4 })), /切り抜く/);
  assert.deepEqual(found(overlay("topEnd", { x: -6, y: 6 }, { cornerRadius: 12 })), []);
  assert.deepEqual(found(overlay("center", { x: 6, y: 6 }, { cornerRadius: 12 })), []);
  assert.deepEqual(found(overlay("topEnd", { x: 6, y: -6 })), []);
});

test("式・名前付きのスタイル・部品を使う子・知らない alignment は見ない", () => {
  assert.deepEqual(found(overlay("bottomStart", { x: "${state.x}", y: -6 })), []);
  assert.deepEqual(found(overlay("${state.a}", { x: -6, y: -6 })), []);
  assert.deepEqual(found(overlay("bottomStart", { x: -6, y: -6 }, { style: "card" })), []);
  assert.deepEqual(found(overlay("middle", { x: -6, y: -6 })), []);
  const usesStyle = screen({ type: "stack", props: { alignment: "bottomStart" }, children: [photo, { type: "text", props: { text: "1", style: "rank", offset: { x: -6, y: -6 } } }] });
  assert.deepEqual(found(usesStyle), []);
  const component = screen({ type: "stack", props: { alignment: "bottomStart" }, children: [photo, { type: "@component/rank", args: {} }] });
  assert.deepEqual(found(component), []);
});

test("rotation で傾けた子は、傾けた後の絵の端で見る（端に付ける縦の札）", () => {
  const tag = (props: Record<string, unknown>) => ({ type: "text", props: { text: "縦の札", width: 128, height: 32, rotation: 90, ...props } });
  const on = (alignment: string, child: unknown) => found(screen({ type: "stack", props: { alignment, cornerRadius: 12 }, children: [child] }));
  const hit = ["/body/children/0/props/offset"];
  // 絵の幅は 32。48 で端にぴったり、49 で 1 はみ出す。-90 度・始めの側も同じ。
  assert.deepEqual(on("end", tag({ offset: { x: 48 } })), []);
  assert.deepEqual(on("end", tag({ offset: { x: 49 } })), hit);
  assert.deepEqual(on("start", tag({ rotation: -90, offset: { x: -48 } })), []);
  assert.deepEqual(on("start", tag({ rotation: -90, offset: { x: -49 } })), hit);
  // 角では縦に 48 はみ出すので、下へ 48 ずらしてそろう。
  assert.deepEqual(on("topEnd", tag({ offset: { x: 48, y: 48 } })), []);
  assert.deepEqual(on("topEnd", tag({ offset: { x: 48, y: 47 } })), hit);
  // 少し傾けた札の角がはみ出すのは数えない（offset だけで見る）。
  assert.deepEqual(on("topStart", tag({ rotation: -8, offset: { x: 4, y: 4 } })), []);
  assert.deepEqual(on("topStart", tag({ rotation: -8, offset: { x: 0, y: 0 } })), []);
  assert.deepEqual(on("topStart", tag({ rotation: -8, offset: { x: -4, y: -4 } })), hit);
  // 斜めの札を切り抜くためだけの角丸 0（角に掛けたリボン）は、わざと切っている。
  assert.deepEqual(found(screen({ type: "stack", props: { alignment: "topEnd", cornerRadius: 0 }, children: [tag({ rotation: 45, offset: { x: 60 } })] })), []);
  // 大きさ・角度が分からなければ見ない。傾けない 0・null は、これまでどおり見る。
  assert.deepEqual(on("end", tag({ width: null, offset: { x: 60 } })), []);
  assert.deepEqual(on("end", tag({ rotation: "${state.turn}", offset: { x: 60 } })), []);
  assert.deepEqual(on("end", tag({ rotation: 0, offset: { x: 1 } })), hit);
  assert.deepEqual(on("end", tag({ rotation: null, offset: { x: 1 } })), hit);
});

test("width の無い row・stack・firstFit の子が中の fill・spacer で残りを全部取ると、後ろの子が押し出されるので知らせる", () => {
  const icon = { type: "icon", props: { name: "chevron.right" } };
  const wide = { type: "text", props: { text: "見出し", width: "fill" } };
  const row = (child: unknown, ...after: unknown[]) => screen({ type: "row", children: [child, ...after] });
  for (const child of [
    { type: "row", children: [wide] },
    { type: "row", children: [text, { type: "spacer" }] },
    { type: "row", props: { items: "${state.a}" }, template: wide },
    { type: "stack", children: [wide] },
    { type: "firstFit", children: [wide, text] },
    { type: "column", children: [{ type: "row", children: [wide] }] },
    // 折り返す row は、column の中でもほかの子に合わせずに残りを取る。
    { type: "row", children: [{ type: "row", props: { wrap: true }, children: [text] }] },
    { type: "column", children: [text, { type: "row", props: { wrap: true }, children: [text] }] },
    { type: "stack", children: [{ type: "row", props: { wrap: true, width: "fill" }, children: [text] }] },
  ]) assert.deepEqual(found(row(child, icon)), ["/body/children/0"], JSON.stringify(child));
  // 後ろに見えるものが無い・幅か上限を書いた・折り返す・column の中の fill・幅に上限の無い所は知らせない。
  const inner = { type: "row", children: [wide] };
  assert.deepEqual(found(row(icon, inner)), []);
  assert.deepEqual(found(row(inner, { type: "spacer" }, { type: "panel", children: [text] })), []);
  assert.deepEqual(found(row({ ...inner, props: { width: "fill" } }, icon)), []);
  assert.deepEqual(found(row({ ...inner, props: { maxWidth: 80 } }, icon)), []);
  assert.deepEqual(found(row({ ...inner, props: { wrap: true } }, icon)), []);
  assert.deepEqual(found(row({ type: "column", children: [wide, text] }, icon)), []);
  const wrapping = (props: object) => ({ type: "column", children: [{ type: "row", props: { wrap: true, ...props }, children: [text] }] });
  assert.deepEqual(found(row(wrapping({}))), []);
  for (const props of [{ width: 80 }, { maxWidth: 80 }, { wrap: false }]) assert.deepEqual(found(row(wrapping(props), icon)), [], JSON.stringify(props));
  assert.deepEqual(found(screen({ type: "scroll", props: { axis: "horizontal" }, children: [{ type: "row", children: [inner, icon] }] })), []);
  // 出し分け（同時に出るか決められない）・場所を取らない panel も知らせない。
  assert.deepEqual(found(row({ ...inner, visible: "${state.a}" }, { ...inner, visible: "${!state.a}" })), []);
  assert.deepEqual(found(row({ type: "row", children: [{ ...wide, visible: false }] }, icon)), []);
  assert.deepEqual(found(row({ type: "stack", children: [icon, { type: "panel", props: { width: "fill" }, children: [text] }] }, icon)), []);
  assert.deepEqual(found(row(inner, { ...icon, visible: false })), []);
});

test("残りを分け合わない所の weight は効かないので知らせる（#1943）", () => {
  const weighted = (type: string, props = {}) => ({ type, props: { ...props, weight: 2 } });
  const at = (type: string, child: unknown, props = {}) => found(screen({ type, props, children: [child, text] })).filter((path) => path.endsWith("/weight"));
  const hit = ["/body/children/0/props/weight"];
  // 効くもの。
  assert.deepEqual(at("row", weighted("column", { width: "fill" })), []);
  assert.deepEqual(at("column", weighted("text", { height: "fill" })), []);
  for (const type of ["spacer", "divider", "textField"]) assert.deepEqual(at("row", weighted(type)), []);
  assert.deepEqual(at("column", weighted("list")), []);
  assert.deepEqual(at("panel", weighted("column", { height: "fill" })), []);
  // 効かないもの。
  assert.deepEqual(at("panel", weighted("text", { width: "fill" })), hit);
  assert.deepEqual(at("row", weighted("text")), hit);
  assert.deepEqual(at("row", weighted("text", { width: 80 })), hit);
  assert.deepEqual(at("column", weighted("text", { width: "fill" })), hit);
  assert.deepEqual(at("row", weighted("text", { width: "fill" }), { wrap: true }), hit);
  for (const type of ["stack", "scroll", "firstFit"]) assert.deepEqual(at(type, weighted("text", { width: "fill" })), hit);
  // 中身の幅にした入力。
  assert.deepEqual(at("row", weighted("picker", { width: "hug" })), ["/body/children/0/props/weight"]);
  assert.deepEqual(at("row", weighted("picker")), []);
  // 決められないものは知らせない。
  assert.deepEqual(at("row", weighted("text", { width: "${state.w}" })), []);
  assert.deepEqual(at("row", weighted("text", { style: "@style/half" })), []);
  assert.deepEqual(at("row", weighted("text", { width: "fill" }), { wrap: "${state.many}" }), []);
  assert.deepEqual(at("row", { type: "text", props: { text: "a", weight: null } }), []);
  // くり返す row の template。
  assert.deepEqual(found(screen({ type: "row", props: { items: [1, 2] }, template: weighted("text") })), ["/body/template/props/weight"]);
});

test("一覧の行・async の中の、効かない weight を知らせる（#2001）", () => {
  const row = { type: "text", props: { text: "あ", weight: 3 } };
  const at = (body: unknown, components = {}) => found({ version: 1, components, body }).filter((path) => path.endsWith("/weight"));
  for (const type of ["list", "grid", "pager"]) assert.deepEqual(at({ type, props: { items: [1], height: 100 }, template: row }), ["/body/template/props/weight"], type);
  const async = { type: "async", source: "d", content: row, loading: row, error: row, empty: row };
  const all = (base: string) => ["content", "loading", "error", "empty"].map((slot) => `${base}/${slot}/props/weight`).sort();
  assert.deepEqual(at(async).sort(), all("/body"));
  assert.deepEqual(at({ type: "stack", children: [async] }).sort(), all("/body/children/0"));
  // row・column のすぐ中（入れ子の async を挟んでも）と、部品の中身の根は、効くことがあるので知らせない。
  assert.deepEqual(at({ type: "row", children: [async] }), []);
  assert.deepEqual(at({ type: "column", children: [{ type: "async", source: "d", content: async }] }), []);
  assert.deepEqual(at({ type: "column", children: [] }, { k: { body: async } }), []);
  assert.deepEqual(at({ type: "column", children: [{ type: "stack", children: [async] }] }).length, 4);
});

test("stack のすぐ中でない所の stackAlignment は効かないので知らせる（#1982）", () => {
  const placed = { type: "text", props: { text: "a", stackAlignment: "topEnd" } };
  const at = (body: unknown) => found(screen(body)).filter((path) => path.endsWith("/stackAlignment"));
  assert.deepEqual(at({ type: "stack", children: [placed, placed] }), []);
  for (const type of ["column", "row", "scroll", "panel"]) assert.deepEqual(at({ type, children: [placed] }), ["/body/children/0/props/stackAlignment"], type);
  assert.deepEqual(at({ type: "list", props: { items: [1] }, template: placed }), ["/body/template/props/stackAlignment"]);
  // stack が繰り返す template は、stack のすぐ中の子と同じ。
  assert.deepEqual(at({ type: "stack", props: { items: [1] }, template: placed }), []);
  assert.deepEqual(at({ type: "row", props: { items: [1] }, template: placed }), ["/body/template/props/stackAlignment"]);
  assert.deepEqual(at({ type: "async", source: "a", content: placed }), ["/body/content/props/stackAlignment"]);
  assert.deepEqual(at({ type: "column", children: [{ type: "text", props: { text: "a", stackAlignment: null } }] }), []);
});

test("効かない width: hug を知らせる（#1980）", () => {
  const at = (type: string, props: Record<string, unknown> = {}) => found(screen({ type, props: { ...props, width: "hug" } })).filter((path) => path.endsWith("/width"));
  for (const type of ["toggle", "picker", "datePicker"]) {
    assert.deepEqual(at(type), [], type);
    assert.deepEqual(at(type, { aspectRatio: 2 }), ["/body/props/width"], type);
  }
  for (const type of ["textField", "slider", "text", "button", "column"]) assert.deepEqual(at(type), ["/body/props/width"], type);
  // アプリの部品は、width を自分で読むかもしれないので知らせない。
  assert.deepEqual(at("rating"), []);
});

test("offset のずれは、子が自分で決めた角から見る（#1982）", () => {
  const stack = (alignment: string, stackAlignment: string | undefined) =>
    screen({ type: "stack", props: { alignment }, children: [{ type: "text", props: { text: "a", offset: { x: 6, y: -6 }, ...(stackAlignment === undefined ? {} : { stackAlignment }) } }] });
  // 右上なら両方外側で揃う。左上なら横は内へ、縦は外へずれる。
  assert.deepEqual(found(stack("topStart", undefined)), ["/body/children/0/props/offset"]);
  assert.deepEqual(found(stack("topStart", "topEnd")), []);
  assert.deepEqual(found(stack("topEnd", "topStart")), ["/body/children/0/props/offset"]);
});
