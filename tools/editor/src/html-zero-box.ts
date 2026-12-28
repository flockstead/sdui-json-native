// 大きさ 0 の absolute の入れ物を、中の absolute の子の範囲に広げる前処理（純粋な関数。DOM に触らない）。
// 候補の語を縦に送る検索欄のように、ul を absolute・大きさ 0 にして中の li も absolute で並べる形では、取り込みが ul を幅 0 の層にし、
// 中の語が 1 字ずつ縦に折れていた。CSS では子は入れ物の大きさに縛られず、自分の大きさで描かれる。
// 流れの中の高さ 0 の枠（写真の上に浮かせたヘッダー：sticky で高さ 0、中身は下へはみ出す）も、中身が次の兄弟に重なって描かれるので、
// 中身の範囲の absolute の層にする（取り込みは枠を中身の高さに伸ばし、写真を下へ押していた）。
import { bounds } from "./html-geometry.ts";
import type { SnapshotBox, SnapshotStyle } from "./html-snapshot-types.ts";
import { shown } from "./html-style.ts";
import { MAX_DEPTH, mapChildren } from "./html-walk.ts";

const positioned = (box: SnapshotBox): boolean => box.style.position === "absolute" || box.style.position === "fixed";
const cuts = (value: string | undefined): boolean => value !== undefined && value !== "visible";

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  const next = mapChildren(box, (child) => visit(child, depth + 1));
  const children = next.children;
  const lifted = overlayZeroFlows(growFloatRows(children, box));
  const out = lifted === children ? next : { ...box, children: lifted };
  // 大きさ 0 で、はみ出しを切り取らない absolute の入れ物の、子がみな absolute・fixed なら、見えている子の範囲を入れ物の大きさにする。
  if (box.style.position !== "absolute" || (box.width > 0 && box.height > 0) || cuts(box.style["overflow-x"]) || cuts(box.style["overflow-y"])) return out;
  if (!children.every(positioned)) return out;
  const kids = children.filter(shown);
  if (kids.length === 0) return out;
  return { ...out, ...bounds(kids) };
}

/** 流れの中で場所を取る（absolute・fixed でない）か。 */
const inFlow = (box: SnapshotBox): boolean => !positioned(box) && box.style.display !== "none" && box.style.display !== "contents";

/**
 * float の子だけを並べた高さ 0 の枠（CSS は float を親の高さに数えない）を、子の範囲の高さにする。親か次の兄弟（clear）が float の下端まで
 * 場所を取っているときに限る。高さ 0 のままだと、取り込みは中身の高さの枠の下に、親が取った同じ高さの空きを重ねて足していた。
 */
function growFloatRows(children: SnapshotBox[], parent: SnapshotBox): SnapshotBox[] {
  let out = children;
  children.forEach((child, i) => {
    if (!inFlow(child) || child.height > 0.5 || child.width <= 0 || child.style.visibility === "hidden" || cuts(child.style["overflow-x"]) || cuts(child.style["overflow-y"])) return;
    const kids = child.children.filter((k) => shown(k) && inFlow(k));
    if (kids.length === 0 || !kids.every((k) => k.style.float === "left" || k.style.float === "right")) return;
    const bottom = Math.max(...kids.map((k) => k.y + k.height));
    const next = children.slice(i + 1).find((c) => inFlow(c) && shown(c));
    if ((next?.y ?? parent.y + parent.height) < bottom - 1) return;
    if (out === children) out = [...children];
    out[i] = { ...child, height: bottom - child.y };
  });
  return out;
}

/**
 * 流れの中の高さ 0 の枠で、中身が下へはみ出して次の兄弟（同じ高さから始まる）に重なるものを、中身の範囲の absolute の層にする。
 * 高さ 0 の枠は自分の地の色を描かないので、地の色・地の画像も外す。
 */
function overlayZeroFlows(children: SnapshotBox[]): SnapshotBox[] {
  let out = children;
  children.forEach((child, i) => {
    if (!inFlow(child) || child.height > 0.5 || child.width <= 0 || cuts(child.style["overflow-x"]) || cuts(child.style["overflow-y"])) return;
    if (child.style.visibility === "hidden") return;
    const kids = child.children.filter(shown);
    // absolute の子だけなら、今までどおりその子を重ねる（入れ物ごと層にすると、層の中の層になって位置がずれる）。
    if (kids.length === 0 || !kids.every(inFlow)) return;
    // 横に並ぶ子があれば、float で並べた枠（高さに float を数えない）かもしれないので触らない（float だけの枠は growFloatRows が扱う）。
    if (kids.some((a, j) => kids.some((b, k) => k > j && a.y < b.y + b.height && b.y < a.y + a.height))) return;
    const top = Math.min(...kids.map((k) => k.y));
    const bottom = Math.max(...kids.map((k) => k.y + k.height));
    // 中身は枠の位置から下へはみ出す（上へずらした中身や、ずっと下に置いた中身は別の形）。
    if (top < child.y - 1 || top > child.y + 1 || bottom - child.y < 8) return;
    const next = children.slice(i + 1).find((c) => inFlow(c) && shown(c));
    if (next === undefined || Math.abs(next.y - child.y) > 1 || next.y + next.height < bottom) return;
    const style = { ...child.style, position: "absolute" };
    delete style["background-color"];
    delete style["background-image"];
    if (out === children) out = [...children];
    out[i] = { ...child, height: bottom - child.y, style };
  });
  return out;
}

/** 大きさ 0 の absolute の入れ物を、中の absolute の子の範囲に広げた木を返す（変わらなければ同じ箱）。 */
export function growZeroBoxes(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}

const DECORATED = ["background-color", "background-image", "border-top-style", "border-bottom-style", "border-left-style", "border-right-style", "padding-top", "padding-bottom", "padding-left", "padding-right"] as const;

/**
 * 文字でない物（塊・写真）だけを入れたインラインの要素（カード全体を包む `<a>`・写真を包む `<picture>`）を、中身の範囲にする。
 * ブラウザはこういう要素の範囲を、行の文字の高さ（写真の下の端の 18px）や、塊の前後の空の行の切れ端（大きさ 0、親の右端）で答えるので、
 * そのまま使うと、写真の前に写真と同じ高さの空きができたり、カードが幅 0 の枠に入って画面の外へ押し出されたりしていた。
 * 地の色・枠線・余白を持つ要素は、描かれている自分の範囲も含める。
 */
export function growInlineBoxes(root: SnapshotBox): SnapshotBox {
  const grow = (box: SnapshotBox, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH || box.children.length === 0) return box;
    const out = mapChildren(box, (child) => grow(child, depth + 1));
    const { children } = out;
    if (box.style.display !== "inline" || (box.text ?? "").trim() !== "") return out;
    const kids = children.filter((k) => shown(k) && inFlow(k));
    if (kids.length === 0 || kids.some((k) => k.kind === "#text")) return out;
    const decorated = box.width > 0 && box.height > 0 && DECORATED.some((name) => box.style[name] !== undefined);
    const { x, y, width, height } = bounds(decorated ? [...kids, box] : kids);
    if (x === box.x && y === box.y && width === box.width && height === box.height) return out;
    return { ...out, x, y, width, height };
  };
  return grow(root, 0);
}

/** 中の絵より小さい箱に付いていたら広げない見た目（地・枠線・余白は箱の大きさで描かれる）。 */
const ICON_BOX_PLAIN = [...DECORATED, "border-top-left-radius"] as const;

/**
 * 中の絵より小さく、絵を真ん中からはみ出させて見せている箱（指の届く余白を外に付けた SNS のアイコンのリンク：幅 8 の a に幅 24 の絵）を、
 * 絵の範囲に広げる。はみ出した分は親の余白から引く。取り込みは子を親より大きく描けないので、絵が箱の幅につぶれていた。
 * 親の子がその箱だけで、絵が親の中に収まるときに限る（兄弟を押さない）。
 */
export function growIconBoxes(root: SnapshotBox): SnapshotBox {
  const visit = (parent: SnapshotBox, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH || parent.children.length === 0) return parent;
    const out = mapChildren(parent, (child) => visit(child, depth + 1));
    const { children } = out;
    const box = children.length === 1 ? children[0] : undefined;
    const icon = box?.children.length === 1 ? box.children[0] : undefined;
    if (box === undefined || icon === undefined || (icon.tag !== "img" && icon.tag !== "svg") || !shown(box) || !shown(icon) || !inFlow(box) || !inFlow(icon)) return out;
    if (cuts(box.style["overflow-x"]) || cuts(box.style["overflow-y"]) || ICON_BOX_PLAIN.some((name) => box.style[name] !== undefined)) return out;
    const left = box.x - icon.x;
    const right = icon.x + icon.width - box.x - box.width;
    if (left < 1 || Math.abs(left - right) > 1 || icon.x < parent.x || icon.x + icon.width > parent.x + parent.width) return out;
    const top = box.y - icon.y;
    const bottom = icon.y + icon.height - box.y - box.height;
    const tall = top > 0 && bottom > 0 && icon.y >= parent.y && icon.y + icon.height <= parent.y + parent.height;
    const trim = (name: "padding-left" | "padding-right" | "padding-top" | "padding-bottom", by: number): SnapshotStyle => {
      const now = Number.parseFloat(parent.style[name] ?? "");
      return now > 0 && by > 0 ? { [name]: `${Math.max(0, now - by)}px` } : {};
    };
    const style: SnapshotStyle = { ...parent.style, ...trim("padding-left", left), ...trim("padding-right", right), ...(tall ? { ...trim("padding-top", top), ...trim("padding-bottom", bottom) } : {}) };
    const grown: SnapshotBox = { ...box, x: icon.x, width: icon.width, ...(tall ? { y: icon.y, height: icon.height } : {}) };
    return { ...parent, style, children: [grown] };
  };
  return visit(root, 0);
}
