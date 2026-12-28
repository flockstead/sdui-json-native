import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkDrafts, checkRelease } from "../src/release-check.ts";
import { checkComponentColors, checkContrast, contrastRatio, distinguishable } from "../src/release-contrast.ts";

const theme = {
  appearance: "system",
  colors: {
    background: { light: "#FAF7F2", dark: "#1C1814" },
    separator: { light: "#EDE6DC", dark: "#3A332C" },
    text: { light: "#3A3A3A", dark: "#EDE6DC" },
    brand: { light: "#6B4A2F", dark: "#D9B08C" },
    // 暗いテーマでだけ地に溶ける色。
    nightOnly: { light: "#3A3A3A", dark: "#201C18" },
  },
} as Json;

const screen = (body: unknown) => ({ version: 1, body }) as Json;
const column = (children: unknown[], background = "@color/background") => ({ type: "column", props: { background }, children });
const icon = (color: string) => ({ type: "icon", props: { name: "checkCircle", color } });
const text = (color: string, extra: Record<string, unknown> = {}) => ({ type: "text", props: { text: "あ😀", color, ...extra } });

test("明るさの比と色の差はスクショのテストと同じ決まりで見る（#1603）", () => {
  const rgb = (r: number, g: number, b: number) => ({ r: r / 255, g: g / 255, b: b / 255, a: 1 });
  assert.equal(contrastRatio(rgb(0, 0, 0), rgb(255, 255, 255)).toFixed(0), "21");
  // 比が 1.5 未満でも、どれかの色の差が 48 を超えれば見分けられる（同じ明るさの赤と緑など）。
  assert.equal(distinguishable(rgb(220, 220, 220), rgb(255, 255, 255)), false);
  assert.equal(distinguishable(rgb(206, 255, 255), rgb(255, 255, 255)), true);
  assert.equal(distinguishable(rgb(207, 255, 255), rgb(255, 255, 255)), false);
});

test("地とほとんど同じ色の文字・アイコンを、テーマの明るい・暗い色ごとに知らせる", () => {
  const issues = checkContrast(screen(column([icon("@color/separator"), icon("@color/text"), text("@color/nightOnly"), text("#FAF7F2")])), theme);
  assert.deepEqual(
    issues.map((i) => i.path),
    ["/body/children/0/props/color", "/body/children/2/props/color", "/body/children/3/props/color"],
  );
  assert.match(issues[0]?.message ?? "", /@color\/separator が後ろの地とほとんど同じで見えない（明るさの比/, "両方で見えない色は、どちらの見た目かを言わない");
  assert.match(issues[1]?.message ?? "", /暗いテーマ/);
  // appearance が light なら暗い色では比べない。
  assert.deepEqual(checkContrast(screen(column([text("@color/nightOnly")])), { ...(theme as object), appearance: "light" } as Json), []);
});

test("式の色は分かれ道の文字の定数を 1 つずつ比べる。自分の地・いちばん近い祖先の地で比べる", () => {
  const issues = checkContrast(
    screen(
      column([
        icon("${state.on ? '@color/brand' : '@color/separator'}"),
        // 自分の地（チップ）の上なら、祖先の地とは比べない。
        text("@color/background", { background: "@color/brand" }),
        column([text("@color/brand")], "@color/brand"),
      ]),
    ),
    theme,
  );
  assert.deepEqual(issues.map((i) => i.path), ["/body/children/0/props/color", "/body/children/2/children/0/props/color"]);
});

test("地が決まらない所は見ない：後ろの分からない中身・式の地・見分けられる色のあるグラデーション・stack の 2 つ目からの子・知らない色", () => {
  const faint = icon("@color/separator");
  assert.deepEqual(checkContrast(screen({ type: "column", children: [faint] }), theme, undefined, false), []);
  assert.deepEqual(checkContrast(screen(column([faint], "${state.bg}")), theme), []);
  const gradient = { type: "column", props: { background: { linear: { colors: ["#FFFFFF", "#000000"] } } }, children: [faint] };
  assert.deepEqual(checkContrast(screen(gradient), theme), []);
  const stack = { type: "stack", props: { background: "@color/background" }, children: [{ type: "image", props: { url: "x" } }, faint] };
  assert.deepEqual(checkContrast(screen(stack), theme), []);
  assert.deepEqual(checkContrast(screen(column([icon("@color/missing"), icon("red"), icon("${state.c}")])), theme), []);
  // stack の最初の子は stack の地の上。
  assert.equal(checkContrast(screen({ ...stack, children: [faint] }), theme).length, 1);
});

test("一覧の行・async の差し込み口・部品の束の中も見る", () => {
  const list = { type: "list", props: { items: [] }, template: faint() };
  const asyncNode = { type: "async", source: "d", content: faint(), loading: faint() };
  assert.equal(checkContrast(screen(column([list, asyncNode])), theme).length, 3);
  const library = { components: { badge: { body: column([faint()]) } } } as Json;
  assert.deepEqual(checkContrast(library, theme).map((i) => i.path), ["/components/badge/body/children/0/props/color"]);
  function faint() {
    return icon("@color/separator");
  }
});

test("公開前の検査に kind theme で出る。公開の窓はテーマが 1 つのときだけ比べる", () => {
  const doc = screen(column([icon("@color/separator")]));
  const found = checkRelease([{ name: "s", document: doc }], null, { checkRoutes: false, theme }).filter((i) => i.message.includes("ほとんど同じ"));
  assert.deepEqual(found.map((i) => [i.kind, i.path]), [["theme", "/body/children/0/props/color"]]);
  assert.deepEqual(checkRelease([{ name: "s", document: doc }], null, { checkRoutes: false }).filter((i) => i.message.includes("ほとんど同じ")), []);
  const drafts = (themes: Array<{ name: string; draft: Json | null }>) =>
    checkDrafts([{ name: "s", draft: doc }], [], themes).filter((i) => i.message.includes("ほとんど同じ")).length;
  assert.equal(drafts([{ name: "t", draft: theme }]), 1);
  assert.equal(drafts([{ name: "t", draft: theme }, { name: "u", draft: theme }]), 0);
});

test("地の無い画面は、端末の画面の地（ライトで白・ダークで黒）で比べる", () => {
  const found = (node: unknown, look: Json = {}) => checkContrast(screen({ type: "column", children: [node] }), look).map(({ mode }) => mode);
  assert.deepEqual(found(text("#111111")), ["dark"]);
  assert.deepEqual(found(text("#FFFFFF")), ["light"]);
  assert.deepEqual(found(text("#D64545")), []);
  assert.deepEqual(found({ type: "text", props: { text: "既定" } }), []);
  assert.deepEqual(found(text("#111111"), { appearance: "light" }), []);
  // コンポーネントの中は、置く所の地が分からない。
  assert.deepEqual(checkContrast({ components: { a: { body: text("#FFFFFF") } } }, {}), []);
});

test("透けた地は後ろの地に重ねてから比べる", () => {
  const paths = (body: unknown) => checkContrast(screen(body), theme).map((i) => i.path);
  // 同じ赤を薄く敷いた札の赤い文字は見える。ほとんど透けない地なら溶ける。
  assert.deepEqual(paths(column([text("#D64545", { background: "#D6454526" })])), []);
  assert.deepEqual(paths(column([text("#D64545", { background: "#D64545F0" })])), ["/body/children/0/props/color"]);
  // 透けた地に祖先の地の色で書けば溶ける。完全に透けた地は祖先の地そのもの。
  assert.deepEqual(paths(column([text("#FAF7F2", { background: "#D6454500" })])), ["/body/children/0/props/color"]);
  assert.deepEqual(paths({ type: "column", props: { background: "#D6454526" }, children: [text("#D64545"), text("#D64545", { background: "#D64545" })] }), ["/body/children/1/props/color"]);
  // 後ろの地が分からなければ、後ろが黒でも白でも溶けるときだけ知らせる。
  const alone = (color: string, background: string) => checkContrast(screen({ type: "column", children: [text(color, { background })] }), theme, undefined, false).length;
  assert.equal(alone("#FFFFFF", "#FFFFFFFE"), 1);
  assert.equal(alone("#FFFFFF", "#FFFFFFF0"), 1);
  assert.equal(alone("#FFFFFF", "#FFFFFF80"), 0);
  assert.equal(alone("#FFFFFF", "#FFFFFF00"), 0);
  assert.equal(alone("#D64545", "#D6454526"), 0);
});

test("濃い紺の上の黒のように、色の差はあっても読めない濃い色どうしは知らせる", () => {
  const count = (color: string, background: string) => checkContrast(screen(column([text(color)], background)), { appearance: "light" }).length;
  assert.equal(count("#000000", "#0C1E33"), 1);
  assert.equal(count("#0C1E33", "#000000"), 1);
  assert.equal(count("#8E8E93", "#0C1E33"), 0);
  // 明るい地の上の黄色の星などは、目立たせるための色。
  assert.equal(count("#FFD23F", "#FFFFFF"), 0);
});

test("グラデーションの地は、使う色のどの上でも見えない文字だけを知らせる", () => {
  const count = (color: string, background: Json) => checkContrast(screen(column([text(color)], background as string)), { appearance: "light" }).length;
  assert.equal(count("#FFFFFF", { linear: { colors: ["#FFE9A8", "#FFD6E0"] } }), 1);
  assert.equal(count("#FFFFFF", { linear: { colors: ["#FFE9A8", "#0C1E33"] } }), 0);
  assert.equal(count("#0C1E33", { radial: { colors: ["#0C1E33", "#07121F"] } }), 1);
  // 決まらない色がある・色が無いなら見ない。
  assert.equal(count("#FFFFFF", { linear: { colors: ["#FFFFFF", "${state.c}"] } }), 0);
  assert.equal(count("#FFFFFF", { linear: { colors: [] } }), 0);
});

test("部品に渡した地の色のせいで中の文字が溶けたら知らせる。色を渡していない所・見分けられる色は知らせない", () => {
  const library = { components: { banner: { args: { title: "", from: "#0F2A44", to: "#2F6F9F" }, body: { type: "row", props: { background: { linear: { colors: ["${args.from}", "${args.to}"] } } }, children: [{ type: "text", props: { text: "${args.title}", color: "#FFFFFF" } }] } } } } as Json;
  const found = (args: Json) => checkComponentColors(screen({ type: "column", children: [{ type: "@component/banner", args }] }), theme, library).map((issue) => issue.path);
  assert.deepEqual(found({ title: "年明けセール😀", from: "#FFE9A8", to: "#FFD6E0" }), ["/body/children/0/args/from"]);
  // 片方の端では読める。
  assert.deepEqual(found({ title: "年明けセール", from: "#FFE9A8" }), []);
  assert.deepEqual(found({ title: "年明けセール", from: "#C0392B", to: "#0C1E33" }), []);
  assert.deepEqual(found({ title: "#FFFFFF の話" }), []);
});
