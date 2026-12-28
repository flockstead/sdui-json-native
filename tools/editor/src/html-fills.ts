// HTML の取り込みの、並びの中で残りの幅を取る子の決め方（純粋な関数）。

import type { FigmaNode } from "./layout-tree.ts";
import { fillsInside, GEOMETRY_EPSILON, type Rect, type RowLayout, spread } from "./html-geometry.ts";
import { centeredText, hasText, hugSingleLineTexts, leftAligned, pill, sameWidthPills, snugText } from "./html-text-fit.ts";

/**
 * 横に並べる枠の中の、中身に合わせる幅（HUG）の子に、幅いっぱい（FILL）の孫があれば直す。仕様では、横並びの中の HUG の枠の
 * 幅いっぱいの孫は、ほかの子に合わせる側になるか（column）、主軸の残りを全部取る（row）。どちらも端末（iOS・Android）では、ロゴの画像が
 * 幅 0 で消えたり、隣の部品が細い列に押し込まれて 1 字ずつ縦に並んだりする（Web のプレビューは CSS の 100% で描くので崩れない）。
 * - 幅いっぱいの孫の中に文字があるなら、子を幅いっぱいにする（文字の列は残りの幅に広がって折り返すのが元の形）。ただし描いたときに
 *   横並びの残りの幅を取っていなかったなら、子を描いた幅に決める（`takesRest`）。
 * - ほか（ロゴの画像を包む枠など）は、孫を描いた幅に決める（孫の `width` は描いた幅のまま持っている）。
 * 縦に積む枠の中の HUG の枠は、端末でも親の幅いっぱいに広がるだけで崩れないので、そのままにする（端末の幅に合わせて伸びる形を残す）。
 */
export function settleFills(frame: FigmaNode, layout?: RowLayout): void {
  if (frame.layoutMode !== "HORIZONTAL" && frame.layoutMode !== "VERTICAL") return;
  const vertical = frame.layoutMode === "VERTICAL";
  /** この直しの前から残りを取る子（伸びる・縮められた・枠いっぱいの子）。 */
  const filled0 = (frame.children ?? []).some((k) => k.layoutSizingHorizontal === "FILL");
  /** 横並びで、中に文字の「幅いっぱい」を持つ中身なりの子のうち、残りを取る子。 */
  const rest = vertical ? new Set<FigmaNode>() : restTakers(frame, layout, filled0);
  for (const child of frame.children ?? []) {
    // 横並びの中で描いた幅に決めた札でも、中身なりに縮んだ 1 行の文字の札なら中身なりにする（折り返す横並びのフッターのリンク）。
    if (!vertical && child.layoutSizingHorizontal === "FIXED" && layout?.grows?.(child) !== true && snugText(child)) continue;
    if (child.layoutSizingHorizontal !== "HUG") continue;
    const filled = fillsInside(child);
    if (filled.length === 0) continue;
    // 中身なりに縮んだ 1 行の文字の札（文字を描いた幅と枠の中身の幅が同じ）は、どの並びの中でも中身なりにする（snugText）。
    if (layout?.grows?.(child) !== true && snugText(child)) continue;
    // 1 行の短い文字だけのタグ・札（行の中身の半分まで）は、文字を中身なりにする。描いた幅に決めると、端末・プレビューの字が
    // ブラウザより少し広いだけで、札の中で 1 字ずつ折れる（「Pytho / n」）。長い文字は今までどおり（1 行に伸びて隣を押し出す）。
    const drawn = layout?.boxOf(child);
    if (layout !== undefined && drawn !== undefined && drawn.width <= layout.inner / 2 && hugSingleLineTexts(child, false, layout.distribute !== undefined && !layout.distribute.grows)) continue;
    // 横並び（子が 1 つで縦に積む枠にした CSS の横並びも）にただ 1 つの、伸びない子が中身の幅より狭い（右に空きがある）なら、CSS でも中身なりの幅で、
    // 位置は揃えが決める。隣を押し出す心配が無いので、1 行の文字だけの子は中身なりにする（写真のカードの下の「→ 一覧へ」のリンク）。
    // 左・右に寄せる縦並びの中の、地の色・枠線の無い、左揃えの 1 行の文字だけの子も同じ（中身なりにしても文字の位置は変わらない）。
    // どちらも描いた幅に決めると、端末・プレビューの字がブラウザより少し広いだけで 2 行に折れる。真ん中に寄せる列・札は下の判定と #821 のまま。
    const lone = (!vertical || layout?.row === true) && (frame.children ?? []).length === 1 && layout?.grows?.(child) !== true;
    const plain = vertical && layout?.row !== true && frame.counterAxisAlignItems !== "CENTER" && !pill(child) && leftAligned(child);
    // 中身なりの幅の横並び（inline-flex の「女性向け・男性向け」のリンクの組）は、伸びない子がみな中身なりの幅。1 行の文字だけの子は中身なりにする
    // （描いた幅の行に残りを取る子を置くと、端末・プレビューの字が少し広いだけで 2 行に折れる）。子の箱も中身なりなので、文字の揃えは問わない
    // （真ん中に寄せた札と同じ扱い。中の枠をみな inline の箱とみなす）。
    if (!vertical && layout?.wraps === true && layout.distribute === undefined && layout.grows?.(child) !== true && hugSingleLineTexts(child, true, true, () => true)) continue;
    if ((lone || plain) && layout !== undefined && drawn !== undefined && drawn.width < layout.inner - GEOMETRY_EPSILON && hugSingleLineTexts(child, false, true)) continue;
    if (vertical && frame.counterAxisAlignItems === "CENTER" && !sameWidthPills(frame, child, layout) && hugSingleLineTexts(child, true, false, layout?.inline)) continue;
    if (vertical) {
      // 中央に寄せる列の中の、中央揃えの文字だけの包み（地の色・枠線・画像の無い枠）は、枠いっぱいに伸びても見た目は同じ（文字は真ん中のまま）。
      // 描いた幅に決めると、端末・プレビューの字がブラウザより少し広いだけで 1 行の文字が折れる（「ブラックフライ / デー」）。
      if (frame.counterAxisAlignItems === "CENTER" && centeredText(child)) continue;
      // 縦に積む枠の中で枠より狭く描いた子（align-items: center で中身なりに縮んだカード、inline-block のボタン、width を決めた箱）は、
      // 描いた幅に決める。中身なりのままだと、中の「幅いっぱい」の子が端末で使える幅まで広がり、子が枠いっぱいに伸びる。
      // 一括変換の 30 ページでは、こうした子のほとんどは左右の margin でなく、子・祖先の幅の決め方で狭かった。
      child.layoutSizingHorizontal = "FIXED";
      continue;
    }
    if (filled.some(hasText)) {
      // この子を包む枠が横並びの中の HUG なら、その枠も文字を含むので、1 つ上の段で同じく幅いっぱいになる。
      // 描いたときに残りの幅を取っていなかった子（星の評価・幅の決まったカード）は、子を描いた幅に決め、中の幅いっぱいは残す
      // （中身なりにすると、端末では文字が 1 行に伸びて隣の子を押し出す）。
      child.layoutSizingHorizontal = rest.has(child) ? "FILL" : "FIXED";
    } else {
      for (const k of filled) k.layoutSizingHorizontal = "FIXED";
    }
  }
}

/**
 * 横並びの中で、中に文字の「幅いっぱい」を持つ中身なりの子のうち、残りを取る子。端末では、こうした子はどれも残りを分け合うので、
 * 2 つ以上を残りを取る幅にすると、いいねの数とアイコンの組と著者名の組のように描いた幅の違う子が等分に広がり、中身がずれる。
 * - ほかの子がもとから残りを取る（伸びる・縮められた・枠いっぱい）か、描いたときに残りを取っていない（`takesRest`）なら、どれも取らない
 * - 描いた幅がそろう子か、どれも CSS で伸びる子（flex-grow）なら、等分の列なのでみな取る
 * - そろわなければ、いちばん広く描いた子だけが取る（残りを取って広がった子）
 */
function restTakers(frame: FigmaNode, layout: RowLayout | undefined, filled0: boolean): Set<FigmaNode> {
  const candidates = (frame.children ?? []).filter((child) => {
    if (child.layoutSizingHorizontal !== "HUG" || !fillsInside(child).some(hasText)) return false;
    const drawn = layout?.boxOf(child);
    return !(layout !== undefined && drawn !== undefined && drawn.width <= layout.inner / 2 && hugSingleLineTexts(child, false, layout.distribute !== undefined && !layout.distribute.grows));
  });
  if (candidates.length === 0 || filled0 || !takesRest(frame, layout)) return new Set();
  const widths = candidates.map((child) => layout?.boxOf(child)?.width ?? child.width ?? 0);
  if (widths.every((w) => Math.abs(w - widths[0]!) <= 1.5) || candidates.every((child) => layout?.grows?.(child) === true)) return new Set(candidates);
  return new Set([candidates[widths.indexOf(Math.max(...widths))]!]);
}

/**
 * 横並びの子が、描いたときに主軸の残りの幅を取っていたか。描いた位置で測る：子を並べた端から端までが枠の中身の幅に届いていなければ、
 * どの子も残りを取っていない（届いていれば、両端揃えのすき間も含めて、幅いっぱいの子が残りを取る形で書ける）。形が分からなければ、
 * 取っていたとみなす（今までどおり）。
 */
function takesRest(frame: FigmaNode, layout: RowLayout | undefined): boolean {
  if (layout === undefined) return true;
  const boxes = (frame.children ?? []).map((k) => layout.boxOf(k));
  if (boxes.some((b) => b === undefined)) return true;
  const drawn = boxes as Rect[];
  // 両端・等間隔の揃えで、どの子も伸びず、子の間が CSS の間隔より広いなら、端まで届いた形は揃えが空きを配ったもので、
  // どの子も残りを取っていない（子の間が CSS の間隔のままなら空きは無く、今までどおり残りを取っていたとみなす）。
  if (layout.distribute !== undefined && !layout.distribute.grows && spread(drawn, layout.distribute.gap)) return false;
  const span = Math.max(...drawn.map((b) => b.x + b.width)) - Math.min(...drawn.map((b) => b.x));
  return layout.inner - span <= 4;
}
