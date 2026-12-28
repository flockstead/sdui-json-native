// 窓の端まで張り出した横に送る列を、張り出したまま取り込む前処理。純粋な関数（DOM に触らない）。
// 左右に余白（か margin）のある入れ物の中で、横に送る列だけを負の margin や「left: 50%; transform: translateX(-50%)」で窓の端まで出す書き方がある。
// 札は余白の中で切れず、窓の左の端から見える。取り込みは子を親の中身の幅に置くので、列が余白の分だけ右へずれ、最初の札の左が空いていた。
// 札は自分で地を描くので、負の margin の行と余白の列（html-margins.ts）のように下の余白で打ち消せない。
// そこで、張り出した分を上へ持ち上げる：縦に積む親の余白を、張り出していない兄弟の余白へ移し（兄弟の中身の位置は変わらない）、
// 余白で足りなければ親そのものを張り出す側へ広げ、さらにその親で同じことをする。CSS の見た目は変わらず、列が親の中身の幅いっぱいになる。
// 地・枠線・影を描く箱は広げると見た目が変わるので、そこで止める（今までどおり余白の内側に置く）。
import type { SnapshotBox, SnapshotStyle } from "./html-snapshot-types.ts";
import { border, inFlow, paintsGround, px } from "./html-style.ts";
import { MAX_DEPTH, mapChildren } from "./html-walk.ts";

type Side = "left" | "right";

/** 描いた位置の比べの許し（px）。 */
const SLACK = 1.5;
const CORNERS = ["border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius"] as const;
/** 横に送る列を探して、ただ 1 つの子へ降りる深さの上限。 */
const MAX_WRAP = 8;

const left = (box: SnapshotBox): number => box.x;
const right = (box: SnapshotBox): number => box.x + box.width;
const edgeOf = (box: SnapshotBox, side: Side): number => (side === "left" ? left(box) : right(box));
/** `a` が `b` より `side` の外側にある量（内側なら負）。 */
const beyond = (a: number, b: number, side: Side): number => (side === "left" ? b - a : a - b);

/** 横に送る枠か（overflow-x が auto・scroll）。 */
const scrollsX = (box: SnapshotBox): boolean => box.style["overflow-x"] === "auto" || box.style["overflow-x"] === "scroll";

/** 地・背景の画像・影・枠線を描く箱か（広げると見た目が変わる）。 */
export function paints(box: SnapshotBox): boolean {
  return paintsGround(box.style) || (["top", "right", "bottom", "left"] as const).some((side) => border(box.style, side) > 0);
}

/** 横に送る列か、それを（同じ左右の端で）ただ 1 つ包むだけの入れ物か。 */
export function scrollRow(box: SnapshotBox, depth = 0): boolean {
  if (box.kind === "text" || box.kind === "#text" || box.width <= 0) return false;
  if (scrollsX(box)) return true;
  if (depth >= MAX_WRAP) return false;
  const kids = box.children.filter((c) => inFlow(c) && c.width > 0);
  const only = kids[0];
  if (kids.length !== 1 || only === undefined) return false;
  return Math.abs(only.x - box.x) <= SLACK && Math.abs(only.width - box.width) <= SLACK && scrollRow(only, depth + 1);
}

/** 流れに乗った子が縦に 1 つずつ積まれているか（横に並ぶ子があれば、張り出しを兄弟の余白へ移せない）。 */
function stacked(kids: readonly SnapshotBox[]): boolean {
  const sorted = [...kids].sort((a, b) => a.y - b.y);
  return sorted.every((kid, i) => {
    const prev = sorted[i - 1];
    return prev === undefined || kid.y >= prev.y + prev.height - SLACK;
  });
}

/** `box` を `side` の側で外へ `amount` 広げ、その分を余白にした箱（中身の位置は変わらない）。 */
function widened(box: SnapshotBox, side: Side, amount: number): SnapshotBox {
  const padding = px(box.style[`padding-${side}`]) ?? 0;
  const margin = px(box.style[`margin-${side}`]);
  const style = { ...box.style, [`padding-${side}`]: `${padding + amount}px` };
  if (margin !== undefined) style[`margin-${side}`] = `${margin - amount}px`;
  return { ...box, style, x: side === "left" ? box.x - amount : box.x, width: box.width + amount };
}

/** 負の margin で、`side` の中身の端の外へ出した箱か（端まで出したカルーセルの枠・画像・色の帯）。文字は動かさない。 */
function pulledOut(box: SnapshotBox, side: Side, content: number): boolean {
  if (box.kind === "text" || box.kind === "#text") return false;
  return (px(box.style[`margin-${side}`]) ?? 0) < -SLACK && beyond(edgeOf(box, side), content, side) > SLACK;
}

/**
 * 広げて余白を足しても見た目の変わらない箱か：文字と、子を並べるだけの入れ物。画像・動画などの葉は余白を読まずに引き伸ばされ、
 * 横を切り取る枠（カルーセルの窓）と角丸の枠は、切り取る所・角の位置が動く。
 */
function roomy(box: SnapshotBox): boolean {
  if (paints(box)) return false;
  if (box.kind === "text" || box.kind === "#text") return true;
  if (box.children.length === 0 || box.src !== undefined || box.svg !== undefined) return false;
  if ((box.style["overflow-x"] ?? "visible") !== "visible") return false;
  return !CORNERS.some((key) => (px(box.style[key]) ?? 0) > 0);
}

/**
 * 箱を、親の中身の幅（`from`〜`to`）と `side` の側の `amount` の余白を持つ、何も描かない枠で包む（描く所を変えずに、余白だけを足す）。
 * 右・真ん中に寄せて置いた箱は、枠の中でも同じ所に寄せる。
 */
function wrapped(box: SnapshotBox, side: Side, amount: number, [from, to]: readonly [number, number]): SnapshotBox {
  const [start, end] = [Math.min(from, box.x), Math.max(to, right(box))];
  const [before, after] = [box.x - start, end - right(box)];
  const align = before <= SLACK ? null : Math.abs(before - after) <= SLACK ? "center" : after <= SLACK ? "flex-end" : null;
  const style: SnapshotStyle = align === null ? { display: "block" } : { display: "flex", "flex-direction": "column", "align-items": align };
  style[`padding-${side}`] = `${amount}px`;
  // 寄せ方で書けない空きは、左の余白に足す。
  if (align === null && before > SLACK) style["padding-left"] = `${before + (side === "left" ? amount : 0)}px`;
  for (const key of ["margin-top", "margin-bottom"] as const) if (box.style[key] !== undefined) style[key] = box.style[key];
  const inner = { ...box, style: { ...box.style, "margin-top": "0px", "margin-bottom": "0px", "margin-left": "0px", "margin-right": "0px" } };
  return { tag: "div", name: box.name, kind: "element", x: side === "left" ? start - amount : start, y: box.y, width: end - start + amount, height: box.height, style, children: [inner] };
}

/**
 * `box` の流れに乗った子のうち、張り出した列（`bleeds` に入った子）が `side` の中身の端の外へ出ていれば、
 * 余白を張り出していない兄弟へ移し、足りなければ `box` を広げた箱を返す（できなければ同じ箱）。広げたら `bleeds` に足す。
 */
function lift(box: SnapshotBox, side: Side, bleeds: WeakSet<SnapshotBox>, root: boolean, window: readonly [number, number]): SnapshotBox {
  if (box.kind === "text" || box.kind === "#text" || scrollsX(box) || (box.style["overflow-x"] ?? "visible") !== "visible") return box;
  const kids = box.children.filter((c) => inFlow(c) && c.width > 0 && c.height > 0);
  const padding = px(box.style[`padding-${side}`]) ?? 0;
  const content = side === "left" ? box.x + border(box.style, side) + padding : right(box) - border(box.style, side) - padding;
  const out = kids.filter((c) => bleeds.has(c) || scrollRow(c) || pulledOut(c, side, content));
  if (out.length === 0 || !stacked(kids)) return box;
  // 張り出した列の外側の端（いちばん外へ出た列）。
  // 窓の外へ出た分は持ち上げない（いちばん外の箱は広げられないので、途中だけ広げると兄弟の中身がその分ずれる）。
  const far = out.map((c) => edgeOf(c, side)).reduce((a, b) => (beyond(a, b, side) > 0 ? a : b));
  const edge = side === "left" ? Math.max(far, window[0]) : Math.min(far, window[1]);
  const reach = beyond(edge, content, side);
  if (reach <= SLACK) return box;
  // 張り出していない兄弟は、張り出した端まで広げて余白で中身を元の位置に保つ。描く兄弟・端より外の兄弟があれば止める。
  const rest = kids.filter((c) => !out.includes(c));
  if (rest.some((c) => beyond(edgeOf(c, side), edge, side) > SLACK)) return box;
  // 描く兄弟は広げると描く所が変わるので、何も描かない枠で包んで離す。中身の端から離れて置かれたもの（寄せ方で置いた細い棒など）は、そのままの位置に残す。
  const opposite = side === "left" ? right(box) - border(box.style, "right") - (px(box.style["padding-right"]) ?? 0) : box.x + border(box.style, "left") + (px(box.style["padding-left"]) ?? 0);
  const inset = (c: SnapshotBox): boolean => beyond(content, edgeOf(c, side), side) > SLACK;
  // 張り出した列と同じ真ん中に置いた兄弟（align-items: center の中の短い文字）は、広げずに寄せ方に任せる（余白で離すと、字幅の広い書体で折れる）。
  const middle = (c: SnapshotBox): number => c.x + c.width / 2;
  const centered = box.style.display === "flex" && box.style["align-items"] === "center" && (box.style["flex-direction"] ?? "row").startsWith("column");
  const stays = (c: SnapshotBox): boolean => inset(c) && (centered ? out.every((o) => Math.abs(middle(o) - middle(c)) <= SLACK) : paints(c));
  const moved = new Map(
    rest.map((c) => {
      const amount = beyond(edge, edgeOf(c, side), side);
      if (stays(c)) return [c, c];
      // 真ん中寄せの列では、片側だけ広げると真ん中がずれるので、元の中身の幅の枠の中で寄せる。
      return [c, roomy(c) && !centered ? widened(c, side, amount) : wrapped(c, side, beyond(edge, content, side), side === "left" ? [content, opposite] : [opposite, content])];
    }),
  );
  const children = box.children.map((c) => moved.get(c) ?? c);
  // 自分の余白で足りる分は余白を減らし、足りない分は自分を広げる（窓の外までは広げない。描く箱は広げない）。
  const grow = Math.max(0, reach - padding);
  if (grow > SLACK && (root || paints(box) || border(box.style, side) > 0)) return box;
  const style = { ...box.style, [`padding-${side}`]: `${Math.max(0, padding - reach)}px` };
  if (grow <= SLACK) return { ...box, style, children };
  const margin = px(box.style[`margin-${side}`]);
  if (margin !== undefined) style[`margin-${side}`] = `${margin - grow}px`;
  const next = { ...box, style, children, x: side === "left" ? box.x - grow : box.x, width: box.width + grow };
  bleeds.add(next);
  return next;
}

/** `box` の横に、重ならずに並ぶ兄弟があるか（親が張り出しを吸えないので、広げると隣と重なるか、中身がずれる）。 */
function beside(box: SnapshotBox, siblings: readonly SnapshotBox[]): boolean {
  return siblings.some((s) => {
    if (s === box || !inFlow(s) || s.width <= 0 || s.y >= box.y + box.height - SLACK || s.y + s.height <= box.y + SLACK) return false;
    return s.x >= right(box) - SLACK || right(s) <= box.x + SLACK;
  });
}

function visit(box: SnapshotBox, side: Side, bleeds: WeakSet<SnapshotBox>, depth: number, window: readonly [number, number]): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  const self = mapChildren(box, (child) => {
    const next = visit(child, side, bleeds, depth + 1, window);
    return next.width - child.width > SLACK && beside(child, box.children) ? child : next;
  });
  return lift(self, side, bleeds, depth === 0, window);
}

/**
 * 親の余白の外へ（窓の端まで）張り出した横に送る列を、張り出したまま置けるように、親の余白を張り出していない兄弟へ移す（足りなければ親を広げる）。
 * 入力は変えず、変わった所だけ作り直した木を返す。窓（いちばん外の箱）の外へ出た分は持ち上げない。
 * 前の処理（html-margins.ts）が中身の幅に収めた列は、ここでは張り出した列に見えないので扱わない（余白の無い入れ物を挟んだ形で、片側だけ収まることがある）。
 */
export function liftBleedingScrolls(root: SnapshotBox): SnapshotBox {
  const window = [root.x, root.x + root.width] as const;
  return visit(visit(root, "left", new WeakSet(), 0, window), "right", new WeakSet(), 0, window);
}
