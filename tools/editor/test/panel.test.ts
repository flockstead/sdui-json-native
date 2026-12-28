import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { isColor, keepAlpha, swatchOf, typedColor, colorProblem } from "../src/panel-color.ts";
import { contentFields, fromShown, isOn, shownFields, toShown } from "../src/panel-content.ts";
import { returnToFrame, switchFrame, type Frame, type LeftFrames, withMinColumn, withWrap } from "../src/panel-frame.ts";
import { canMergeSides, isLength, isWeight, paddingFrom, paddingParts, sizeModeOf, sizeValue } from "../src/panel-size.ts";
import { sectionsFor, weightName, withoutLineLimit, withProp } from "../src/panel.ts";

test("見出しは部品の種類ごとに、使うものだけ", () => {
  assert.deepEqual(sectionsFor("text"), ["content", "size", "text", "fill", "corner", "border", "shadow"]);
  assert.deepEqual(sectionsFor("row"), ["layout", "size", "fill", "corner", "border", "shadow"]);
  assert.deepEqual(sectionsFor("divider"), ["content", "size"]);
  // panel は bind・edge の欄と、中身の枠に掛かるスタイルの見出しを出す。
  assert.deepEqual(contentFields("panel").map((field) => [field.key, field.required === true]), [["bind", true], ["edge", false]]);
  assert.equal(sectionsFor("panel")[0], "content");
  // カスタムコンポーネントは内容の欄なし（詳細の JSON で書く）。
  assert.deepEqual(sectionsFor("myCard"), ["size", "fill", "corner", "border", "shadow"]);
  assert.deepEqual(contentFields("constructor"), []);
  assert.equal(contentFields("button")[0]?.key, "title");
});

test("数で書いた太さは、同じ太さの名前で見せる", () => {
  const read: ReadonlyArray<readonly [Json | undefined, Json | undefined]> = [[100, "ultraLight"], [400, "regular"], [700, "bold"], [900, "black"], ["bold", "bold"], [undefined, undefined], [0, 0], [1000, 1000], [650, 650], ["${state.w}", "${state.w}"]];
  for (const [value, name] of read) assert.equal(weightName(value), name, String(value));
});

test("残りを分ける割合の欄は、0.001〜1000 の数か式だけ", () => {
  for (const ok of [0.001, 1, 2.5, 1000, "${state.w}"]) assert.equal(isWeight(ok), true, String(ok));
  for (const bad of [0, 0.0009, 1000.1, -1, "2", "fill", undefined, null]) assert.equal(isWeight(bad), false, String(bad));
});

test("props の 1 キーを差し替える（順を保ち、新しいキーは後ろ、undefined は消す）", () => {
  const props: JsonObject = { text: "見出し ❤️", fontSize: 24 };
  assert.deepEqual(Object.keys(withProp(props, "text", "が")), ["text", "fontSize"]);
  assert.deepEqual(withProp(props, "color", "#000"), { text: "見出し ❤️", fontSize: 24, color: "#000" });
  assert.deepEqual(withProp(props, "fontSize", undefined), { text: "見出し ❤️" });
  assert.deepEqual(withProp({}, "x", undefined), {});
  assert.deepEqual(props, { text: "見出し ❤️", fontSize: 24 });
});

test("幅・高さの決め方", () => {
  assert.equal(sizeModeOf(undefined), "hug");
  assert.equal(sizeModeOf(null), "hug");
  assert.equal(sizeModeOf("hug"), "hug");
  assert.equal(sizeModeOf("fill"), "fill");
  assert.equal(sizeModeOf(0), "fixed");
  assert.equal(sizeModeOf("@space/m"), "other");
  assert.equal(sizeValue("hug", 40, 120), undefined);
  assert.equal(sizeValue("fill", 40, 120), "fill");
  assert.equal(sizeValue("fixed", 40, 120), 40);
  assert.equal(sizeValue("fixed", "fill", 120.4), 120);
  assert.equal(sizeValue("other", "${w}", 120), "${w}");
});

test("余白は左右・上下か 4 辺の欄に分け、戻すときは短い形にする", () => {
  assert.deepEqual(paddingParts(undefined), { mode: "axes", horizontal: undefined, vertical: undefined });
  assert.deepEqual(paddingParts(8), { mode: "axes", horizontal: 8, vertical: 8 });
  assert.deepEqual(paddingParts({ horizontal: 16, vertical: 10 }), { mode: "axes", horizontal: 16, vertical: 10 });
  // 辺の指定が勝ち、書いていない辺は軸の指定から埋める（仕様の 12 節。無ければ 0 = 書かない）。
  assert.deepEqual(paddingParts({ horizontal: 16, start: 4, top: 2 }), { mode: "sides", top: 2, bottom: undefined, start: 4, end: 16 });
  assert.deepEqual(paddingParts("${pad}"), { mode: "other" });
  assert.deepEqual(paddingParts({ left: 3 }), { mode: "other" });
  assert.equal(paddingFrom({ mode: "axes", horizontal: 8, vertical: 8 }, undefined), 8);
  assert.deepEqual(paddingFrom({ mode: "axes", horizontal: 16, vertical: undefined }, undefined), { horizontal: 16 });
  assert.equal(paddingFrom({ mode: "axes", horizontal: undefined, vertical: undefined }, 8), undefined);
  assert.deepEqual(paddingFrom({ mode: "sides", top: 2, bottom: 2, start: 4, end: 4 }, undefined), { horizontal: 4, vertical: 2 });
  assert.deepEqual(paddingFrom({ mode: "sides", top: 2, bottom: undefined, start: 4, end: 16 }, undefined), { top: 2, start: 4, end: 16 });
  assert.equal(paddingFrom({ mode: "other" }, "${pad}"), "${pad}");
  // 往復で値が変わらない。
  const values: Json[] = [8, { horizontal: 16, vertical: 10 }, { top: 1, bottom: 2, start: 3, end: 4 }];
  for (const value of values) assert.deepEqual(paddingFrom(paddingParts(value), value), value);
});

test("枠の種類を変える: 縦 ⇄ 横は揃え・間隔を残し、重ねるとの間は、間隔を外して揃えを読み替える", () => {
  const row = { type: "row", id: "r", props: { spacing: 8, alignment: "end", padding: 4 }, children: [] };
  assert.deepEqual(switchFrame(row, "column"), { type: "column", id: "r", props: { spacing: 8, alignment: "end", padding: 4 }, children: [] });
  assert.deepEqual(switchFrame(row, "stack"), { type: "stack", id: "r", props: { alignment: "bottomStart", padding: 4 }, children: [] });
  const turned = (from: Frame, to: Frame, alignment: string): Json | undefined => (switchFrame({ type: from, props: { alignment } }, to).props as JsonObject).alignment;
  assert.deepEqual((["start", "center", "end"] as const).map((at) => turned("column", "stack", at)), [undefined, "top", "topEnd"]);
  assert.deepEqual((["start", "center", "end"] as const).map((at) => turned("row", "stack", at)), [undefined, "start", "bottomStart"]);
  // 横の既定は中央・縦の既定は先頭なので、同じになるものは書かない。
  const places = ["topStart", "top", "topEnd", "start", "center", "end", "bottomStart", "bottom", "bottomEnd"];
  assert.deepEqual(places.map((at) => turned("stack", "column", at)), [undefined, "center", "end", undefined, "center", "end", undefined, "center", "end"]);
  assert.deepEqual(places.map((at) => turned("stack", "row", at)), ["start", "start", "start", undefined, undefined, undefined, "end", "end", "end"]);
  assert.equal(turned("column", "stack", "知らない名前"), undefined);
});

test("枠の種類を変える: 折り返し（wrap と、そのときだけ効くキー）は横に並べるときだけ残す", () => {
  const row = { type: "row", props: { spacing: 8, wrap: true, lineSpacing: 6, minColumnWidth: 160, lineAlignment: "end", padding: 4 }, children: [] };
  assert.deepEqual(switchFrame(row, "column"), { type: "column", props: { spacing: 8, padding: 4 }, children: [] });
  assert.deepEqual(switchFrame(row, "stack"), { type: "stack", props: { padding: 4 }, children: [] });
  assert.deepEqual(switchFrame(row, "row"), row);
});

test("色の見本は 16 進だけ（3・4 桁は伸ばし、8 桁は透明度を落とす）", () => {
  assert.equal(swatchOf("#fff"), "#FFFFFF");
  assert.equal(swatchOf("#f00a"), "#FF0000");
  assert.equal(swatchOf("#007aff80"), "#007AFF");
  for (const bad of ["@color/primary", "red", "#12345", "#ＦＦＦ", undefined, null, 1]) assert.equal(swatchOf(bad as never), null);
});

test("長さの欄に書けるのは 0〜10000 の数・トークン・式だけ", () => {
  for (const ok of [0, 10000, 8.5, "@space/m", "${pad}"]) assert.equal(isLength(ok), true, String(ok));
  for (const bad of [-1, 10001, "08", "33.", "fill", true, null]) assert.equal(isLength(bad as never), false, String(bad));
});

test("色の欄に書けるのはスキーマの色・トークン・式だけ（打ちかけは書かない）", () => {
  for (const ok of ["#2E5E4E", "#abc", "#abcd", "#11223344", "@color/primary", "@color/緑", "${state.c}"]) assert.equal(isColor(ok), true, ok);
  for (const bad of ["#", "#2", "#2E", "#2E5E4", "#2E5E4E1", "#ＦＦＦ", "#ggg", "@color/", "@space/m", "red", "", 1, null, undefined]) assert.equal(isColor(bad as never), false, String(bad));
});

test("4 辺がばらばらなら左右・上下にまとめない", () => {
  assert.equal(canMergeSides(paddingParts({ top: 10, bottom: 20 })), false);
  assert.equal(canMergeSides(paddingParts({ top: 10, bottom: 10, start: 4, end: 4 })), true);
  assert.equal(canMergeSides(paddingParts(8)), true);
});

test("色の選び器は元の透明度を残す", () => {
  assert.equal(keepAlpha("#ff0000", "#007AFF80"), "#FF000080");
  assert.equal(keepAlpha("#ff0000", "#fff8"), "#FF000088");
  assert.equal(keepAlpha("#ff0000", "#fff"), "#FF0000");
  assert.equal(keepAlpha("#ff0000", "@color/primary"), "#FF0000");
});

test("重ねるとの切り替えでも、式の揃えは残す", () => {
  assert.deepEqual(switchFrame({ type: "row", props: { alignment: "${a}", spacing: 4 } }, "stack"), { type: "stack", props: { alignment: "${a}" } });
  assert.deepEqual(contentFields("list").map((f) => f.key), ["items", "key", "axis", "spacing", "endThreshold", "startThreshold", "anchor", "section", "scrollState", "scrollThreshold"]);
  assert.equal(contentFields("image")[0]?.required, true);
});

test("書いていない切り替えは、既定の様子で出す（表の見出し・グラフの凡例など）", () => {
  const on = (type: string, key: string, props: Json): boolean => {
    const field = contentFields(type).find((one) => one.key === key);
    assert.ok(field !== undefined);
    return isOn(field, props as JsonObject);
  };
  assert.deepEqual(([{}, { header: null }, { header: false }, { header: true }, { header: "${state.a}" }] as Json[]).map((props) => on("table", "header", props)), [true, true, false, true, false]);
  assert.deepEqual(([{}, { striped: true }] as Json[]).map((props) => on("table", "striped", props)), [false, true]);
  assert.deepEqual(([{ series: [{}] }, { series: [{}, {}] }, { variant: "pie" }, { variant: "pie", showsLegend: false }] as Json[]).map((props) => on("chart", "showsLegend", props)), [false, true, true, false]);
  assert.deepEqual(([{}, { autoplay: true }] as Json[]).map((props) => on("video", "muted", props)), [false, true]);
});

test("Markdown の色の欄は、Markdown として読むときか、値を書いてあるときだけ出す", () => {
  const keys = (props: JsonObject) => shownFields("text", props).map((field) => field.key);
  assert.deepEqual(keys({ text: "a" }), ["text", "format"]);
  assert.deepEqual(keys({ format: "plain", linkColor: null }), ["text", "format"]);
  assert.deepEqual(keys({ format: "markdown" }), ["text", "format", "linkColor", "codeBackground"]);
  assert.deepEqual(keys({ format: "${state.f}" }), ["text", "format", "linkColor", "codeBackground"]);
  // リンク・コードの無い文では、効かないので出さない。
  assert.deepEqual(keys({ format: "markdown", text: "**冬** のセール" }), ["text", "format"]);
  assert.deepEqual(keys({ format: "markdown", text: "[くわしく](https://example.com)" }), ["text", "format", "linkColor"]);
  assert.deepEqual(keys({ format: "markdown", text: "`A-1`" }), ["text", "format", "codeBackground"]);
  assert.deepEqual(keys({ linkColor: "#FF0000" }), ["text", "format", "linkColor"]);
  assert.deepEqual(shownFields("constructor", {}), []);
});

test("1 列の最小の幅を入れると行の寄せ方を外し、折り返しを切るとそのときだけ効くキーを全部外す", () => {
  const props = { wrap: true, spacing: 8, lineSpacing: 4, lineAlignment: "center" };
  assert.deepEqual(withMinColumn(props, 160), { wrap: true, spacing: 8, lineSpacing: 4, minColumnWidth: 160 });
  assert.deepEqual(withMinColumn({ ...props, minColumnWidth: 160 }, undefined), props);
  assert.deepEqual(withWrap({ ...props, minColumnWidth: 160 }, false), { spacing: 8 });
  assert.deepEqual(withWrap({ spacing: 8 }, true), { spacing: 8, wrap: true });
});

test("縦・横・重ねるを見比べて元に戻すと、間隔・揃え・折り返しも戻る", () => {
  const turn = (node: JsonObject, ...types: Frame[]): JsonObject => {
    let left: LeftFrames = {};
    for (const type of types) {
      const turned = returnToFrame(node as JsonObject & { type: Frame }, type, left);
      node = turned.node;
      left = turned.left;
    }
    return node;
  };
  const row: JsonObject = { type: "row", id: "r", props: { padding: 4, spacing: 8, alignment: "end", wrap: true, lineSpacing: 6 }, children: [] };
  const stack: JsonObject = { type: "stack", props: { alignment: "bottomEnd" }, children: [] };
  assert.deepEqual(turn(row, "stack", "row"), row);
  assert.deepEqual(turn(row, "column", "stack", "column", "row"), row);
  assert.deepEqual(turn(row, "stack", "column"), { type: "column", id: "r", props: { padding: 4, spacing: 8, alignment: "end" }, children: [] });
  assert.deepEqual(turn(stack, "row", "column", "stack"), stack);
  // 前に選んでいた寄せ方が無かったことも覚えている（読み替えた値で上書きしない）。
  assert.deepEqual(turn({ type: "stack", props: {}, children: [] }, "column", "stack"), { type: "stack", props: {}, children: [] });
  // 初めて重ねるときは、揃えを読み替える。props の無い枠には書かない。
  assert.deepEqual(turn(row, "stack"), { type: "stack", id: "r", props: { padding: 4, alignment: "bottomStart" }, children: [] });
  assert.deepEqual(turn({ type: "column", children: [] }, "stack", "row"), { type: "row", children: [] });
  // 途中で消した間隔は、消したまま。
  const kept = returnToFrame(row as JsonObject & { type: Frame }, "column", {});
  const cleared = { type: "column" as const, props: { padding: 4 }, children: [] };
  const away = returnToFrame(cleared, "stack", kept.left);
  assert.equal("spacing" in (returnToFrame(away.node as JsonObject & { type: Frame }, "column", away.left).node.props as JsonObject), false);
});

test("表・グラフ・一覧で、今の選び方では効かない欄は出さない（値を書いてあれば、消せるように出す）", () => {
  const has = (type: string, props: JsonObject, key: string) => shownFields(type, props).some((field) => field.key === key);
  assert.equal(has("table", {}, "stripeColor"), false);
  assert.equal(has("table", { striped: true }, "stripeColor"), true);
  assert.equal(has("table", { stripeColor: "#EEE" }, "stripeColor"), true);
  assert.equal(has("table", { frozenColumns: 0 }, "frozenBackground"), false);
  assert.equal(has("table", { frozenColumns: "${state.n}" }, "frozenBackground"), true);
  // 縦のスクロールと一緒に動くだけの一覧は、並べ始める端を選んでも変わらない。
  const inScroll = (props: JsonObject) => shownFields("list", props, true).some((field) => field.key === "anchor");
  assert.deepEqual([has("list", {}, "anchor"), inScroll({}), inScroll({ anchor: "bottom" })], [true, false, true]);
  assert.equal(has("table", { header: false }, "headerColor"), false);
  assert.equal(has("chart", {}, "curve"), false);
  assert.equal(has("chart", {}, "gradient"), true);
  assert.equal(has("chart", { variant: "line" }, "curve"), true);
  assert.equal(has("chart", { variant: "line" }, "gradient"), false);
  assert.equal(has("chart", { series: [{ name: "a" }, { name: "b", variant: "line" }] }, "curve"), true);
  assert.equal(has("chart", { variant: "${state.v}" }, "curve"), true);
  for (const key of ["curve", "gradient", "stacked", "showsGrid"]) assert.equal(has("chart", { variant: "pie" }, key), false, key);
  assert.equal(has("chart", { series: [{ name: "a" }] }, "stacked"), false);
  assert.equal(has("list", { axis: "horizontal" }, "anchor"), false);
  assert.equal(has("list", {}, "anchor"), true);
});

test("選ぶ欄の既定は、その欄の選択肢のどれか", () => {
  for (const type of ["text", "image", "video", "textField", "toggle", "panel", "calendar", "progress", "skeleton", "firstFit", "marquee", "qrCode", "barcode", "table", "chart", "confetti", "scroll", "list"])
    for (const field of contentFields(type)) if (field.base !== undefined) assert.ok(typeof field.kind === "object" && field.kind.options.some(([value]) => value === field.base), `${type} ${field.key}`);
});

test("割合は %、ミリ秒は秒で見せ、打った数は JSON の数え方に戻す（端数を付けない。式はそのまま）", () => {
  assert.equal(toShown("percent", 0.07), 7);
  assert.equal(fromShown("percent", 7), 0.07);
  assert.equal(fromShown("percent", 33.3), 0.333);
  assert.equal(toShown("seconds", 2500), 2.5);
  assert.equal(fromShown("seconds", 0.3), 300);
  assert.equal(fromShown("percent", 0), 0);
  assert.equal(fromShown("percent", undefined), undefined);
  assert.equal(toShown("percent", "${state.p}"), "${state.p}");
  assert.equal(fromShown(undefined, 7), 7);
  for (let n = 0; n <= 1000; n++) assert.equal(toShown("percent", fromShown("percent", n / 10)), n / 10);
});

test("色の欄は、# の無い 6 桁・全角・rgb() も読む。打っている途中と読めない文字は打ったまま", () => {
  const read: ReadonlyArray<readonly [string, string]> = [
    ["#D32F2F", "#D32F2F"], ["D32F2F", "#D32F2F"], [" #d32f2f ", "#d32f2f"], ["＃Ｄ３２Ｆ２Ｆ", "#D32F2F"], ["D32F2F80", "#D32F2F80"],
    ["rgb(211, 47, 47)", "#D32F2F"], ["rgba(211,47,47,0.5)", "#D32F2F80"], ["rgb(211 47 47 / 50%)", "#D32F2F80"], ["RGBA(0,0,0,1)", "#000000"],
    ["@color/accent", "@color/accent"], ["${a ? '#fff' : '#000'}", "${a ? '#fff' : '#000'}"],
    ["D32", "D32"], ["#D3", "#D3"], ["", ""], ["赤", "赤"], ["❤️", "❤️"], ["rgb(300,0,0)", "rgb(300,0,0)"], ["rgb(1,2)", "rgb(1,2)"],
  ];
  for (const [text, color] of read) assert.equal(typedColor(text), color, text);
});

test("色の欄の知らせは、読めない文字にだけ出す（打っている途中・読める書き方には出さない）", () => {
  for (const text of ["", "#", "#D3", "D3", "D32F2F", "#D32F2F", "@col", "@color/a", "rgb(1,2,3)", "＃ＦＦＦ"]) assert.equal(colorProblem(text), null, text);
  // 書きかけのまま欄を離れたら、変わっていないことを知らせる。
  for (const text of ["D32", "#D3", "@col"]) assert.match(colorProblem(text, false) ?? "", /まだ変わっていません/, text);
  for (const text of ["", "#D32", "D32F2F"]) assert.equal(colorProblem(text, false), null, text);
  for (const text of ["赤", "red!", "rgb(1,2", "#GG0000", "#D32F2F123", "❤️"]) assert.match(colorProblem(text) ?? "", /使えません/, text);
});

test("行の数の決まりを外すと、縮め方・切り方も一緒に外れ、字は縮めて描いていた大きさになる。決めていない文字・データで決まる文字には出さない", () => {
  const props = { text: "最大 50%OFF のスペシャルセール", maxLines: 1, minimumScaleFactor: 0.7, textOverflow: "clip", fontSize: 40, lineHeight: 50 };
  assert.deepEqual(withoutLineLimit({ type: "text", props }), { text: props.text, fontSize: 28, lineHeight: 35 });
  assert.deepEqual(withoutLineLimit({ type: "button", props: { title: "買う", maxLines: 1 } }), { title: "買う" });
  assert.equal(withoutLineLimit({ type: "text", props: { text: "あ" } }), null);
  assert.equal(withoutLineLimit({ type: "text", props: { text: "${item.name}", maxLines: 2 } }), null);
  assert.equal(withoutLineLimit({ type: "image", props: { maxLines: 1 } }), null);
});
