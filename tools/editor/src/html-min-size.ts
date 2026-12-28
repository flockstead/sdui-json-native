// 最小の大きさ（min-width・min-height）で決まった箱を見分ける。純粋な関数（DOM に触らない）。
// 丸いお気に入りのボタン・数字の札のように、中身（アイコンの字・短い数字）より大きい最小の大きさで描いた箱は、
// 中身なりにすると端末・プレビューで字の大きさまで縮む（26px の丸いボタンが 12×18 の字の形になる）。
// 描いた大きさが最小の大きさちょうどなら、中身は最小より小さい（大きければ箱も大きく描く）ので、描いた大きさに決めてよい。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import type { FigmaNode } from "./layout-tree.ts";
import { mainAlign } from "./html-align.ts";
import { drawnInOneLine, rowsOf } from "./html-text-fit.ts";
import { border, innerHeight, innerWidth, lineOf, px } from "./html-style.ts";

/** 最小の大きさと描いた大きさの差がこれ以内なら、最小の大きさで決まったとみなす（px。小数の丸め）。 */
const SLACK = 0.5;
/** 書ける長さの上限（スキーマの minHeight）。 */
const MAX_HEIGHT = 10000;

/** 箱の幅・高さが、それぞれ min-width・min-height で決まっているか。 */
export function heldByMin(box: Pick<SnapshotBox, "width" | "height" | "style">): { width: boolean; height: boolean } {
  const held = (min: string | undefined, size: number): boolean => {
    const value = px(min);
    return value !== undefined && value > 0 && size > 0 && Math.abs(size - value) <= SLACK;
  };
  return { width: held(box.style["min-width"], box.width), height: held(box.style["min-height"], box.height) };
}

/**
 * 箱の幅が max-width で決まっているか（描いた幅が上限ちょうど）。上限より親が広いだけ中身の左右が空くが、その空きは親の幅で変わる。
 * content-box の箱の上限は余白・枠線を含まないので、除いた幅でも比べる。割合の上限（max-width: 80%）は px でないので数えない。
 */
export function heldByMax(box: Pick<SnapshotBox, "width" | "style">): boolean {
  const limit = px(box.style["max-width"]);
  if (limit === undefined || limit <= 0) return false;
  const edges = (px(box.style["padding-left"]) ?? 0) + (px(box.style["padding-right"]) ?? 0) + border(box.style, "left") + border(box.style, "right");
  return Math.abs(box.width - limit) <= SLACK || (edges > 0 && Math.abs(box.width - edges - limit) <= SLACK);
}

/** 幅の上限で決まり、左右の同じ空き（margin: 0 auto）で、中身の幅 `room` の親の真ん中に置いた箱か。 */
export function centeredByMargins(box: Pick<SnapshotBox, "width" | "style">, room: number): boolean {
  const left = px(box.style["margin-left"]) ?? 0;
  const right = px(box.style["margin-right"]) ?? 0;
  return heldByMax(box) && left >= 1 && Math.abs(left - right) <= 1.5 && Math.abs(box.width + left + right - room) <= 1.5;
}

/** px で決めた幅を持ち、左右の同じ空き（margin: 0 auto）で、中身の幅 `room` の親の真ん中に置いた箱か（CSS に書いた幅を読み取った snapshot だけ）。 */
export function centeredFixed(box: Pick<SnapshotBox, "width" | "style" | "written">, room: number): boolean {
  const left = px(box.style["margin-left"]) ?? 0;
  const right = px(box.style["margin-right"]) ?? 0;
  return box.written?.centered === true && left >= 1 && Math.abs(left - right) <= 1.5 && Math.abs(box.width + left + right - room) <= 1.5;
}

/** 1 つだけの子を、主軸の揃え（justify-content）で置いた位置。間に空きを配る揃えは、子が 1 つなら真ん中か先頭。 */
function single(justify: string | undefined, reverse: boolean): "MIN" | "CENTER" | "MAX" {
  const align = mainAlign(justify, reverse);
  if (align === "SPACE_AROUND" || align === "SPACE_EVENLY") return "CENTER";
  if (align === "SPACE_BETWEEN") return reverse ? "MAX" : "MIN";
  return align;
}

/** 交差軸の揃え（align-items）。伸ばす・既定は先頭。 */
function cross(value: string | undefined): "MIN" | "CENTER" | "MAX" {
  const align = mainAlign(value);
  return align === "CENTER" || align === "MAX" ? align : "MIN";
}

/**
 * flex・grid の箱の中の 1 つの文字を置く位置（横・縦）。行の向きは justify-content が横・align-items が縦、縦の向きはその逆。
 * grid は列（justify-content）と升の中（justify-items）のどちらで寄せても同じ所に描く。flex・grid でなければ無し。
 * text-align が左でも、flex の箱は中身（1 行の文字）を真ん中・右に寄せて描く。箱を描いた大きさに決めると、この寄せが無いと文字が左上に寄る。
 */
export function flexTextAlign(style: SnapshotBox["style"]): { x: "MIN" | "CENTER" | "MAX"; y: "MIN" | "CENTER" | "MAX" } | undefined {
  if (style.display === "grid" || style.display === "inline-grid") {
    const either = (content: string | undefined, items: string | undefined): "MIN" | "CENTER" | "MAX" => {
      const track = single(content, false);
      return track === "MIN" ? cross(items) : track;
    };
    return { x: either(style["justify-content"], style["justify-items"]), y: either(style["align-content"], style["align-items"]) };
  }
  if (style.display !== "flex" && style.display !== "inline-flex") return undefined;
  const direction = style["flex-direction"] ?? "row";
  const reverse = direction.endsWith("-reverse");
  return direction.startsWith("column")
    ? { x: cross(style["align-items"]), y: single(style["justify-content"], reverse) }
    : { x: single(style["justify-content"], reverse), y: cross(style["align-items"]) };
}

/**
 * 文字だけの箱の min-height（1 行の商品名も 2 行分の高さを取る指定など）が描いた高さを決めていれば、その高さ。文字が埋めていれば無し。
 * 縦に積む `parent` の中で、決めた高さ（height: 72px に 2 行）が文字より 1 行の半分より高いものも同じ（横並び・表の子は、隣に合わせて伸びた高さかもしれない）。
 */
export function textMinHeight(box: SnapshotBox, parent?: SnapshotBox): number | undefined {
  if (/flex|grid/.test(box.style.display ?? "")) return undefined; // 中の文字を寄せる箱は、枠の側で高さを持つ
  const line = lineOf(box.style);
  const stacked = parent !== undefined && [box, parent].every((b) => /^(block|list-item|flow-root)$/.test(b.style.display ?? "block"));
  if (stacked && box.kind === "text" && (box.textLines ?? 0) > 0 && px(box.style["line-height"]) !== undefined && box.height >= (box.textLines! + 0.5) * line) return Math.min(MAX_HEIGHT, box.height);
  const least = px(box.style["min-height"]);
  if (least === undefined || least <= 0 || Math.abs(box.height - least) > SLACK || box.textLines === undefined) return undefined;
  return box.textLines * line < least - SLACK ? Math.min(MAX_HEIGHT, least) : undefined;
}

/** flex の横並びの箱が、中の 1 行の文字を先頭に置いているか（文字は中身なりの幅なので、受け継いだ text-align は効かない）。 */
export function packedLeft(box: SnapshotBox): boolean {
  if (!(box.style.display ?? "").endsWith("flex") || box.textLines !== 1) return false;
  return box.style["flex-direction"] !== "row-reverse" && !(box.style["flex-direction"] ?? "row").startsWith("column") && flexTextAlign(box.style)?.x === "MIN";
}

/** 端末・プレビューの字がブラウザより広くても 1 行に収まる見込みに取る余裕（字の幅の見積もりに掛ける）。 */
const ROOM = 1.25;

/**
 * 1 行の文字 `characters` が、幅 `width` に余裕をもって 1 行で収まるか。字の幅は全角（CJK・かな）を 1em、ほかを 0.6em と見積もる（字の幅は読み取りに無い）。
 * 最小の高さで決めた札の高さを決めてよいかに使う。折れると決めた高さからはみ出す。
 */
export function fitsOneLine(characters: string, style: SnapshotBox["style"], width: number): boolean {
  if (characters.includes("\n")) return false;
  const size = px(style["font-size"]) ?? 16;
  const spacing = px(style["letter-spacing"]) ?? 0;
  let total = 0;
  for (const ch of characters.trim()) total += (/[ᄀ-ᇿ⺀-꓏가-힯豈-﫿︰-﹏＀-｠￠-￦]|[\u{20000}-\u{3fffd}]/u.test(ch) ? size : size * 0.6) + spacing;
  return total * ROOM <= width;
}

/**
 * 地の色・枠線の無い flex の文字の箱（`display: flex; justify-content: center; align-items: center` の a など）が、中の 1 行の文字を真ん中・右・下へ寄せて描いているか。
 * 箱が無いので枠で包まずに文字だけにすると、寄せが消えて文字が左上に寄り、箱の高さの分だけ下の中身が上へずれる。
 * 折れる文字は寄せでなく text-align で並ぶ（flex の中の文字は 1 つの塊で、折れると幅いっぱいになる）ので、1 行で描いたもの（行の数の無い読み取りでは、余裕をもって 1 行に収まるもの）だけ。
 */
export function placesText(box: Pick<SnapshotBox, "kind" | "text" | "width" | "height" | "style" | "textLines">): boolean {
  if (box.kind !== "text" || (box.text ?? "").trim() === "") return false;
  const place = flexTextAlign(box.style);
  if (place === undefined || (place.x === "MIN" && place.y === "MIN")) return false;
  return box.textLines === 1 || fitsOneLine((box.text ?? "").trim(), box.style, innerWidth(box as SnapshotBox));
}

/** 描いた高さと行の高さの差がこれ以内なら、行の高さの読み方の誤差とみなす（px）。 */
const SPARE = 4;

/**
 * 高さを決めた（height: 48px）ボタン・帯・丸い札の、1 行か自分で改行した文字の上下の空きを、枠の余白に足す。中身なりの高さだけにすると、行の高さまでつぶれる。
 * 決めた高さで書かないのは、端末の字が広くて 2 行に折れても枠からはみ出さないため。最小の高さ・中身の高さで決まった箱は当たらない。
 */
export function padToHeight(frame: FigmaNode, text: FigmaNode, box: SnapshotBox): void {
  const characters = (text.characters ?? "").trim();
  if (frame.layoutSizingVertical !== "HUG" || frame.layoutMode !== "VERTICAL" || frame.children?.[0] !== text || characters === "") return;
  // 自分で改行した文字（2 行の丸い札）は、その行の数のまま描いていれば行が増えないとみなす。
  const lines = characters.split("\n").length;
  const settled = lines > 1 ? rowsOf(box) === lines : text.maxLines === 1 || drawnInOneLine(text) || (rowsOf(box) === undefined && fitsOneLine(characters, box.style, innerWidth(box)));
  // 行の高さを決めていない文字は書体で高さが違う（和文は字の 1.5 倍ほど）ので、高めに見る。大きい字の混ざった行（値段・割引）は、大きい字で見る。
  const size = px(box.style["font-size"]) ?? 16;
  const sizes = (box.runs ?? []).map((run) => px(run.fontSize) ?? size);
  const largest = sizes.reduce((n, v) => Math.max(n, v), size);
  // 大きさの違う字の並ぶ行は、並びの線（baseline）をそろえる分だけ行が高くなるので、差を広めに許す。
  const slack = sizes.some((v) => v !== size) ? Math.max(SPARE, largest / 2) : SPARE;
  const spare = innerHeight(box) - lines * Math.max(px(box.style["line-height"]) ?? size * 1.5, largest > size ? largest * 1.5 : 0);
  if (!settled || spare < slack) return;
  // button の中身は、寄せ方を書かなくても上下の真ん中に描く。
  const y = flexTextAlign(box.style)?.y ?? (box.tag === "button" ? "CENTER" : "MIN");
  const before = y === "CENTER" ? Math.round(spare / 2) : y === "MAX" ? Math.round(spare) : 0;
  frame.paddingTop = (frame.paddingTop ?? 0) + before;
  frame.paddingBottom = (frame.paddingBottom ?? 0) + Math.round(spare) - before;
}

/**
 * CSS で幅を決めて並べた inline-block の札（幅 74 のタブを 4 つ）か。書いた幅は読み取りからは分からないので、字の幅が違うのに
 * 同じ幅で並ぶ兄弟があることで見分ける。中身なりにすると、並びが真ん中に詰まり、折れていた長い見出しは 1 行に伸びる。
 */
export function evenInline(box: SnapshotBox, parent: SnapshotBox | null | undefined): boolean {
  if (box.style.display !== "inline-block" || box.textWidth === undefined || parent === null || parent === undefined) return false;
  const drawn = box.textWidth;
  const row = parent.children.filter((k) => k.style.display === "inline-block" && k.textWidth !== undefined && Math.abs(k.width - box.width) < 0.6);
  return row.length > 1 && row.some((k) => Math.abs((k.textWidth ?? 0) - drawn) > 4);
}
