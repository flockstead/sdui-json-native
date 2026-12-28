// 公開の前の検査のうち、並べ方の決まりで必ず見えなくなる置き方を見つける純粋な関数（release-check.ts から呼ぶ）。
//
// 仕様 13 節の「交わる向きをほかの子に合わせる子」は、`height` の無い `row` の高さを決めない。そういう子（`scroll`（どちらの向きでも）・
// `list`・`grid`・`pager`・`swipeCards`、`height` が `fill` の子。どれも `height` と `aspectRatio` の無いもの）だけの row は、
// 高さが 0 になって何も見えない。スキーマには合うので、両 OS で黙って消える（並べ替えの札の横の scroll を row で包んだ、など）。
// `spacer` は高さを足さないので、並べても 0 のまま。折り返す row（`wrap`）はほかの子に合わせないので見ない。
// 縦横を入れ替えた形（row の直接の子の、`width` の無い column の子が、どれも幅をほかの子に合わせる）も、幅が 0 になって見えない。
// 名前付きのスタイル（`style`）で大きさが決まりうるものは見ない（見落とす側に倒す）。
//
// `firstFit` は、見る向きに大きさの上限が無い所（同じ向きの scroll・list・grid・marquee の中）ではいつも最初の候補を描く（13 節）。
// 2 つ目からの候補は出ないので知らせる。
//
// `row` の子は、残りを分け合う子（`fill`・`spacer` など）でなければ書いた順に大きさを決める。`width` の無い `row`・`stack`・`firstFit` の子が
// 中に `width: fill` や `spacer` を持つと、その子が残りの幅を全部取り、後ろの子は row の右へ押し出されて見えない（見出しの行を row で
// もう 1 段包んだ `row > [row > [text(fill)], icon]` など）。外側の子に `width: fill` を書けば、残りを分けて並ぶ。
//
// 固定の長い文字が残りの幅を全部使い、後ろの子が押し出されるものも知らせる（見積もりは long-text-row.ts）。
// 高さを数で決めた column に、中の部品が入りきらないものも知らせる（見積もりは crowded-column.ts）。
//
// `weight`（残りを分ける比。12 節）は、`column`・折り返さない `row` のすぐ中の、残りを分け合う子でだけ効く。ほかの所に書いたものは知らせる。
// `stackAlignment`（重ねた子の置き場所。12 節）は、`stack` のすぐ中の子でだけ効く。ほかの所に書いたものは知らせる。
//
// `width: hug`（中身の幅。13.1 節）は、横に広がる `toggle`・`picker`・`datePicker` でだけ効く。ほかの部品に書いたものは知らせる。
//
// `stack` の角・端に寄せて `offset` でずらした子（写真に重ねた番号の札・バッジなど）も見る。
// - 角（`topStart` など）に寄せた子の `offset` が、片方の向きは親の外へ、もう片方は内へずれている（`bottomStart` で `{x: -6, y: -6}`）。
//   角からのずれが揃わず、片側だけ親の枠からはみ出して浮いて見える（写真に地があると目立つ）。両方内側か両方外側にそろえる。
// - 角丸（`cornerRadius`）・ぼかし（`blur`）のある `stack` の子を、寄せた端から外へずらしている。`stack` が中身を自分の枠で切り抜くので
//   （仕様 12 節の描く順番）、はみ出した分は切れて見えない。
// `rotation` で縦に立てた子（±90・±270 度。端に付ける縦の札）は、立てた後の絵の端で見る。幅・高さが数でなければ見ない。
// `offset`・`alignment`・`rotation` を式・名前付きのスタイルで決めるものは見ない。

import { childrenOf, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { spillingChild } from "./crowded-column.ts";
import { arrangedIn, MAX_DEPTH, sidePadding, unset } from "./layout-nodes.ts";
import { crowdingChild, PHONE_WIDTH } from "./long-text-row.ts";
import { BUILTIN_COMPONENTS, NODE_SLOTS, walkDocument } from "./release-types.ts";
import { repeatsTemplate } from "./tree.ts";
import { componentName } from "./component-type.ts";

export interface LayoutIssue {
  path: string;
  message: string;
}

/** 項目・ページがあれば、高さをほかの子に合わせる部品。 */
const FOLLOWER_TYPES = new Set(["scroll", "list", "grid", "pager", "swipeCards"]);

/** row（height）・column（width）の子が、その向きをほかの子に合わせる子か（決まっていなければ false）。 */
function follows(child: Json, key: "height" | "width"): boolean {
  if (!isObject(child) || typeof child.type !== "string") return false;
  const props = propsOf(child);
  if (props.style != null || props.aspectRatio != null || props[key === "height" ? "maxHeight" : "maxWidth"] != null) return false;
  // 折り返す row の幅は、ほかの子に合わせず親が使わせてよい幅を取る。
  if (key === "width" && child.type === "row" && props.wrap === true) return false;
  if (props[key] === "fill") return true;
  if (props[key] != null) return false;
  return FOLLOWER_TYPES.has(child.type);
}

/**
 * row・column の子が、どれも交わる向き（key）をほかの子に合わせて、その向きが 0 になるなら、合わせる子の部品の名前を返す（ならなければ null）。
 * panel は場所を取らず、大きさの無い spacer は交わる向きが 0 なので、大きさを決める子に数えない。
 */
export function collapsed(node: JsonObject, key: "height" | "width"): string | null {
  const props = propsOf(node);
  const limit = key === "height" ? "maxHeight" : "maxWidth";
  // props の null は書かないのと同じ（== null で見る）。
  if (props[key] != null || props.aspectRatio != null || props.style != null) return null;
  const placed = arrangedIn(node).filter((child) => {
    if (!isObject(child)) return true;
    if (child.type === "panel") return false;
    return child.type !== "spacer" || Object.keys(propsOf(child)).some((name) => name !== "minLength");
  });
  // 上限のある column は親の取り分を使うので、合わせる子も幅を持つ。
  if (key === "width" && props[limit] != null) return null;
  if (placed.length === 0 || !placed.every((child) => follows(child, key))) return null;
  return [...new Set(placed.map((child) => (child as JsonObject).type as string))].join("・");
}

/** 数の offset の 1 つの向き（書いていなければ 0、式・数でなければ null）。 */
function offsetAxis(offset: JsonObject, key: "x" | "y"): number | null {
  const value = offset[key];
  if (value == null) return 0;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * stack の alignment から、横と縦がどちらの端に寄るか（1: 終わり側・下、-1: 始め側・上、0: 中央）。式・知らない値なら null。
 * 書いていなければ topStart（仕様 13 節の stack の既定）。
 */
function edges(alignment: Json | undefined): [number, number] | null {
  const value = alignment == null ? "topStart" : alignment;
  if (typeof value !== "string") return null;
  const table: Record<string, [number, number]> = {
    topStart: [-1, -1], top: [0, -1], topEnd: [1, -1],
    start: [-1, 0], center: [0, 0], end: [1, 0],
    bottomStart: [-1, 1], bottom: [0, 1], bottomEnd: [1, 1],
  };
  return table[value] ?? null;
}

/** stack の子の offset のうち、寄せた端と同じ向き（外）に何 pt ずれるか・逆向き（内）か。中央に寄せた向きは 0。 */
function outward(edge: number, shift: number): number {
  return edge === 0 ? 0 : edge * shift;
}

/**
 * 縦に立てた子（`rotation` が ±90・±270 度）の絵が、傾ける前の枠の横・縦の端から何 pt 内に入るか（外へ出れば負）。幅・高さが数で
 * なければ（絵の端が分からない）null。ほかの角度は 0（少し傾けた札の角がはみ出すのはふつうの見た目なので、offset だけで見る）。
 */
function turnedInsets(props: JsonObject): [number, number] | null {
  const { rotation, width, height } = props;
  if (rotation == null) return [0, 0];
  if (typeof rotation !== "number") return null;
  if (Math.abs(rotation) % 180 !== 90) return [0, 0];
  if (typeof width !== "number" || typeof height !== "number") return null;
  return [(width - height) / 2, (height - width) / 2];
}

function checkOverlays(node: JsonObject, path: string, issues: LayoutIssue[]): void {
  if (node.type !== "stack" || !Array.isArray(node.children)) return;
  const props = propsOf(node);
  if (props.style != null) return;
  // 角丸 0 は、切り抜くためだけに書くもの（角に斜めに掛けたリボン）なので、わざと切っているとみなす。
  const clips = (props.cornerRadius != null && props.cornerRadius !== 0) || props.blur != null;
  node.children.forEach((child, index) => {
    if (!isObject(child) || typeof child.type !== "string" || componentName(child.type) !== null) return;
    const childProps = propsOf(child);
    if (childProps.style != null || !isObject(childProps.offset)) return;
    const alignment = childProps.stackAlignment ?? props.alignment ?? "topStart";
    const sides = edges(alignment);
    if (sides === null) return;
    const x = offsetAxis(childProps.offset, "x");
    const y = offsetAxis(childProps.offset, "y");
    const insets = turnedInsets(childProps);
    if (x === null || y === null || insets === null) return;
    const outX = sides[0] === 0 ? 0 : outward(sides[0], x) - insets[0];
    const outY = sides[1] === 0 ? 0 : outward(sides[1], y) - insets[1];
    const where = `${path}/children/${index}/props/offset`;
    const shown = `{x: ${x}, y: ${y}}`;
    if (sides[0] !== 0 && sides[1] !== 0 && ((outX > 0 && outY < 0) || (outX < 0 && outY > 0))) {
      const [outside, inside] = outX > 0 ? ["横", "縦"] : ["縦", "横"];
      issues.push({
        path: where,
        message: `stack の ${String(alignment)} に寄せた子の offset ${shown} が、${outside}は親の外へ、${inside}は内へずれている。角からのずれが揃わず、片側だけ親の枠からはみ出して浮いて見える（両方内側か両方外側にそろえる）`,
      });
    } else if (clips && (outX > 0 || outY > 0)) {
      issues.push({
        path: where,
        message: `角丸・ぼかしのある stack は中身を自分の枠で切り抜くので、${String(alignment)} に寄せた子を offset ${shown} で外へずらすと、はみ出した分が切れて見えない（stack の外に重ねるか、内側へずらす）`,
      });
    }
  });
}

/** 並べる向きの大きさを書かなければ、中身の大きさになる部品（残りを分け合わない）。ほかの部品は決めつけない。 */
const HUG_TYPES = new Set(["text", "image", "icon", "button", "stack", "column", "row", "firstFit", "video", "map", "qrCode", "barcode"]);

/**
 * 並べない部品の差し込み口（一覧の行・`async` の中身など）に書いた `weight`（効かない）。`row`・`column` のすぐ中の `async` の中身は、
 * 残りを分け合うことがあるので知らせない。`shares` は、中身が分け合えるノード（親から先にたどって入れる）。部品の中身の根は、どこに置かれるか分からないので入れる。
 */
function checkSlotWeights(node: JsonObject, path: string, shares: WeakSet<JsonObject>, issues: LayoutIssue[]): void {
  const linear = node.type === "column" || node.type === "row" || node.type === "panel";
  const passes = node.type === "async" && (shares.has(node) || /^\/components\/[^/]*\/body$/.test(path));
  if (linear || passes) for (const child of [...childrenOf(node), ...[...NODE_SLOTS].map((slot) => node[slot])]) if (isObject(child)) shares.add(child);
  if (linear || passes) return;
  for (const slot of NODE_SLOTS) {
    const child = node[slot];
    if (!isObject(child) || propsOf(child).weight == null) continue;
    issues.push({ path: `${path}/${slot}/props/weight`, message: `weight は効かない。${String(node.type)} の ${slot} は残りを分け合わない（仕様 13 節）` });
  }
}

/** 効かない所に書いた `weight`。大きさ・折り返しを式・名前付きのスタイルで決めるものは見ない。`inLinear` は `row`・`column`・`panel` のすぐ中（間に `async` を挟んでもよい）か。 */
function checkWeights(node: JsonObject, path: string, issues: LayoutIssue[]): void {
  const { wrap } = propsOf(node);
  // 開いた panel は、中身を column と同じに縦に並べる（13 節）。
  const linear = node.type === "column" || node.type === "row" || node.type === "panel";
  if (node.type === "row" && typeof wrap === "string") return;
  const main = node.type === "row" ? "width" : "height";
  const repeats = node.type !== "panel" && isObject(node.template);
  (linear && node.type !== "panel" ? arrangedIn(node) : childrenOf(node)).forEach((child, index) => {
    if (!isObject(child)) return;
    const props = propsOf(child);
    if (props.weight == null) return;
    const why =
      !linear ? `${String(node.type)} の子は残りを分け合わない`
      : node.type === "row" && wrap === true ? "折り返す row の子は残りを分け合わない"
      : typeof props[main] === "number" ? `${main} を数で決めた子は残りを分け合わない（${main} を fill にする）`
      : node.type === "row" && props.width === "hug" && HUGGABLE.has(child.type as string) && props.aspectRatio == null ? "width を hug にした子は中身の幅になり、残りを分け合わない（width を fill にする）"
      : props[main] == null && props.style == null && HUG_TYPES.has(child.type as string) ? `${main} の無い子は中身の大きさになり、残りを分け合わない（${main} を fill にする）`
      : null;
    if (why !== null) issues.push({ path: `${path}/${linear && repeats ? "template" : `children/${index}`}/props/weight`, message: `weight は効かない。${why}（仕様 13 節）` });
  });
}

/** `stack` のすぐ中でない所に書いた `stackAlignment`（効かない）。 */
function checkStackPlaces(node: JsonObject, path: string, issues: LayoutIssue[]): void {
  const misplaced = (child: Json | undefined, at: string): void => {
    if (!isObject(child) || propsOf(child).stackAlignment == null) return;
    issues.push({ path: `${path}/${at}/props/stackAlignment`, message: `stackAlignment は効かない。${String(node.type)} の子は、自分の置き場所を選べない（stack のすぐ中の子に書く。仕様 12 節）` });
  };
  if (node.type !== "stack" && Array.isArray(node.children)) node.children.forEach((child, index) => misplaced(child, `children/${index}`));
  if (!(node.type === "stack" && repeatsTemplate(node))) misplaced(node.template, "template");
  for (const slot of ["content", "loading", "error", "empty", "header", "footer"]) misplaced(node[slot], slot);
}

const HUGGABLE: ReadonlySet<string> = new Set(["toggle", "picker", "datePicker"]);
/** 書かなくても横に広がり、中身の幅を持たない部品（`hug` を書いた人は狭くしたいので、幅の決め方を案内する）。 */
const WIDE_ONLY: ReadonlySet<string> = new Set(["textField", "slider", "calendar", "divider", "markdown", "html", "table", "chart", "marquee"]);

/** 効かない `width: hug`（ほかの部品・`aspectRatio` のある部品）。 */
function checkHugs(node: JsonObject, path: string, issues: LayoutIssue[]): void {
  const props = propsOf(node);
  const type = String(node.type);
  if (props.width !== "hug" || !BUILTIN_COMPONENTS.has(type)) return;
  const why = !HUGGABLE.has(type)
    ? WIDE_ONLY.has(type)
      ? `${type} は中身の幅が決まらず、横に広がる（狭くするなら width を数にするか、maxWidth を書く）`
      : `${type} は width を書かなければ中身の幅になる（hug は toggle・picker・datePicker に書く）`
    : props.aspectRatio != null
      ? "aspectRatio があれば、幅はそちらで決まる"
      : null;
  if (why !== null) issues.push({ path: `${path}/props/width`, message: `width: hug は効かない。${why}（仕様 13.1 節）` });
}

/** 画面ドキュメント（か骨格・部品の束）の中の、高さ・幅が 0 になる並びと、stack に重ねた子のずれと、候補の替わらない firstFit と、効かない weight・stackAlignment・width: hug を返す。 */
export function checkLayout(document: Json): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const shares = new WeakSet<JsonObject>();
  walkDocument(document, {
    node: (node, path) => {
      checkOverlays(node, path, issues);
      checkWeights(node, path, issues);
      checkSlotWeights(node, path, shares, issues);
      checkStackPlaces(node, path, issues);
      checkHugs(node, path, issues);
      const spills = spillingChild(node);
      if (spills >= 0) {
        issues.push({
          path: `${path}/children/${spills}`,
          message: "高さを数で決めた column に中の部品が入りきらず、この子が枠の下へはみ出す（仕様 13 節。角丸の枠では切れて見えない）。column の height を外すか大きくする",
        });
      }
      // 折り返す row の子は、ほかの子に合わせない（式なら決められないので見ない）。
      if (node.type !== "row" || (propsOf(node).wrap != null && propsOf(node).wrap !== false)) return;
      const kinds = collapsed(node, "height");
      if (kinds !== null) {
        issues.push({
          path,
          message: `height の無い row の子が、どれも高さをほかの子に合わせる部品（${kinds}）なので、row の高さが 0 になり何も見えない（仕様 13 節）。row か子に height を書くか、row で包まずに置く`,
        });
      }
      const repeats = isObject(node.template);
      arrangedIn(node).forEach((child, index) => {
        if (!isObject(child) || child.type !== "column") return;
        const inside = collapsed(child, "width");
        if (inside === null) return;
        issues.push({
          path: repeats ? `${path}/template` : `${path}/children/${index}`,
          message: `row の中の width の無い column の子が、どれも幅をほかの子に合わせる部品（${inside}）なので、幅が 0 になり何も見えない（仕様 13 節）。column に width（残りを使うなら fill）を書くか、子の width を外す`,
        });
      });
    },
  });
  checkBounded(document, issues);
  return issues;
}

/** 横・縦のそれぞれに、大きさの上限が無いか。 */
interface Unbounded {
  width: boolean;
  height: boolean;
}

const BOUNDED: Unbounded = { width: false, height: false };

/** 長さが決まるか（数・トークン・式。fill・書いていないは親しだい）。 */
function fixesLength(value: Json | undefined): boolean {
  return typeof value === "number" || (typeof value === "string" && value !== "fill");
}

/** 並びの中の子の、大きさの上限の有無。動く向き（式なら決められないので、上限があるとみなす）だけ上限が無くなる。 */
function insideOf(node: JsonObject, own: Unbounded): Unbounded {
  if (node.type === "marquee") return { ...own, width: true };
  if (node.type === "grid") return { ...own, height: true };
  if (node.type === "scroll" || node.type === "list") {
    const axis = propsOf(node).axis ?? "vertical";
    if (axis === "horizontal") return { ...own, width: true };
    return axis === "vertical" ? { ...own, height: true } : BOUNDED;
  }
  // ページ・カードは枠の大きさ、panel は窓に重ねて描く。
  return node.type === "pager" || node.type === "swipeCards" || node.type === "panel" ? BOUNDED : own;
}

/** 折り返す `row` で、親が使わせてよい幅を全部取るものか（`width` が無くても `fill` と同じ）。 */
function wrapsWide(node: Json): boolean {
  if (!isObject(node) || node.type !== "row") return false;
  const props = propsOf(node);
  return props.wrap === true && (props.width == null || props.width === "fill") && unset(props, "maxWidth", "aspectRatio", "style");
}

/** `row` の中で、`width` を書いていないのに、中の `fill`・`spacer`・折り返す `row` のせいで残りの幅を全部取る子か。出し分けている（`visible`）ものは、後ろの子と同時に出るか決められないので数えない。 */
export function takesRest(child: Json, depth = 0): boolean {
  if (depth > MAX_DEPTH || !isObject(child) || child.visible != null) return false;
  const props = propsOf(child);
  if (!unset(props, "width", "maxWidth", "aspectRatio", "style")) return false;
  // panel は窓に重ねて描くので、場所を取らない。
  const inside = arrangedIn(child).filter((node) => isObject(node) && node.visible == null && node.type !== "panel");
  const wide = (node: Json): boolean => isObject(node) && propsOf(node).width === "fill" && unset(propsOf(node), "maxWidth", "style");
  switch (child.type) {
    case "row":
      if (props.wrap != null && props.wrap !== false) return false;
      return inside.some((node) => wide(node) || (isObject(node) && node.type === "spacer" && unset(propsOf(node), "width", "style")) || wrapsWide(node) || takesRest(node, depth + 1));
    case "stack":
    case "firstFit":
      return inside.some((node) => wide(node) || wrapsWide(node) || takesRest(node, depth + 1));
    // column の中の fill は、ほかの子の幅に合わせるだけで残りを取らない（折り返す row は合わせずに取る）。
    case "column":
      return inside.some((node) => wrapsWide(node) || takesRest(node, depth + 1));
    default:
      return false;
  }
}

/** 残りの幅を全部取る子の後ろに置いた子（row の外へ押し出されて見えない）。[room] は row を置く所の幅の上限。 */
function checkPushedOut(node: JsonObject, path: string, room: number, issues: LayoutIssue[]): void {
  const props = propsOf(node);
  if (node.type !== "row" || isObject(node.template) || !Array.isArray(node.children) || (props.wrap != null && props.wrap !== false)) return;
  const placed = node.children.map((child, index) => ({ child, index })).filter(({ child }) => !isObject(child) || (child.type !== "panel" && child.type !== "spacer" && child.visible !== false));
  const at = placed.findIndex(({ child }) => takesRest(child, 0));
  if (at < 0 || at === placed.length - 1) {
    const long = crowdingChild(node.children, room - sidePadding(props), typeof props.spacing === "number" ? props.spacing : 0, !unset(props, "height", "maxHeight", "aspectRatio", "style"));
    if (long >= 0) {
      issues.push({
        path: `${path}/children/${long}`,
        message: "row の中の width の無い長い文字か、縦横比だけを決めた部品が、携帯の幅では残りの幅を全部使い、後ろの子が row の外へ押し出されて見えない（仕様 13 節）。この子に width: fill を書く",
      });
    }
    return;
  }
  issues.push({
    path: `${path}/children/${placed[at]!.index}`,
    message: "row の中の width の無い子が、中の fill・spacer・折り返す row のために残りの幅を全部取り、後ろの子が row の外へ押し出されて見えない（仕様 13 節）。この子に width: fill を書く",
  });
}

/** 見る向きに上限の無い所に置いた firstFit（2 つ目からの候補が出ない）と、幅に上限のある row で押し出される子。部品の中身は、どこに置かれるか分からないので上限があるとみなす。 */
function checkBounded(document: Json, issues: LayoutIssue[]): void {
  const visit = (node: Json | undefined, path: string, outer: Unbounded, depth: number, around: number): void => {
    if (depth > MAX_DEPTH || !isObject(node) || typeof node.type !== "string") return;
    const props = propsOf(node);
    const sized = props.aspectRatio != null || props.style != null;
    const own: Unbounded = {
      width: outer.width && !sized && !fixesLength(props.width) && props.maxWidth == null,
      height: outer.height && !sized && !fixesLength(props.height) && props.maxHeight == null,
    };
    const children = childrenOf(node);
    if (node.type === "firstFit" && children.length > 1) {
      const axis = props.axis ?? "horizontal";
      if ((axis === "horizontal" && own.width) || (axis === "vertical" && own.height)) {
        const [side, key] = axis === "horizontal" ? ["横", "width"] : ["縦", "height"];
        issues.push({
          path,
          message: `${side}に大きさの上限が無い所（同じ向きに動く並びの中）の firstFit は、いつも最初の候補を描き、2 つ目からは出ない（仕様 13 節）。firstFit に ${key} か ${key === "width" ? "maxWidth" : "maxHeight"} を書くか、並びの外に置く`,
        });
      }
    }
    const most = typeof props.maxWidth === "number" ? props.maxWidth : Infinity;
    // 幅を数で決めたらその幅。横に動く所では、書いた上限だけが効く。
    const limit = typeof props.width === "number" ? props.width : Math.min(most, outer.width ? Infinity : around);
    if (!own.width) checkPushedOut(node, path, limit, issues);
    // firstFit は入りきらない候補を飛ばすので、中の幅は決められないとみなす。
    const room = node.type === "firstFit" ? Infinity : limit - sidePadding(props);
    const inner = insideOf(node, own);
    children.forEach((child, index) => visit(child, `${path}/children/${index}`, inner, depth + 1, room));
    // 項目が無いときの empty は、並びの枠に置く。
    for (const slot of NODE_SLOTS) visit(node[slot], `${path}/${slot}`, slot === "empty" ? BOUNDED : inner, depth + 1, room);
  };
  if (!isObject(document)) return;
  visit(document.body === undefined ? document : document.body, document.body === undefined ? "" : "/body", BOUNDED, 0, PHONE_WIDTH);
  if (!isObject(document.components)) return;
  for (const [name, definition] of Object.entries(document.components)) {
    if (isObject(definition)) visit(definition.body, `/components/${name.replace(/~/g, "~0").replace(/\//g, "~1")}/body`, BOUNDED, 0, PHONE_WIDTH);
  }
}
