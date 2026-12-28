// HTML の取り込み：float の子と、その横に流れ込む 1 行の文字の前処理（純粋な関数。DOM に触らない）。
// CSS では、float の後ろの段落の箱は枠の幅いっぱいのままで、中の文字だけが float をよける。箱どうしは重なって見えるので、取り込みは
// 2 つを上下に積み、見出しの右に置いた「もっと見る」（float: right）が見出しの上の行の左に出ていた。
// 文字が float の横に収まっている段落は、箱を float の横の空きまで縮め、float と 2 つで横並び（文字が残りを取る flex）にする。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, innerWidth, px } from "./html-style.ts";
import { MAX_DEPTH } from "./html-walk.ts";

/** 位置の比べの許し（px）。 */
const EPSILON = 1.5;

/** float `floated` の横に収まった 1 行の文字 `box` を、横の空きまで縮める。収まっていなければ同じ箱。 */
function beside(box: SnapshotBox, floated: SnapshotBox): SnapshotBox {
  if ((box.kind !== "text" && box.kind !== "#text") || box.textWidth === undefined || (box.textLines ?? 1) !== 1) return box;
  const side = floated.style.float;
  const margin = Math.max(0, px(floated.style[side === "right" ? "margin-left" : "margin-right"]) ?? 0);
  const overlapY = Math.min(box.y + box.height, floated.y + floated.height) - Math.max(box.y, floated.y);
  const overlapX = Math.min(box.x + box.width, floated.x + floated.width) - Math.max(box.x, floated.x);
  if (overlapY <= EPSILON || overlapX <= EPSILON) return box;
  const x = side === "left" ? floated.x + floated.width + margin : box.x;
  const width = (side === "left" ? box.x + box.width : floated.x - margin) - x;
  return width >= box.textWidth - EPSILON ? { ...box, x, width } : box;
}

const inFlow = (box: SnapshotBox): boolean => (box.style.float ?? "none") === "none" && box.style.position !== "absolute" && box.style.position !== "fixed";
const crosses = (a: SnapshotBox, b: SnapshotBox): boolean => Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > EPSILON;

/** float `floated` と、縮めた文字 `text`（もとの箱は `full`）を並べた flex の横並び。 */
function pair(floated: SnapshotBox, text: SnapshotBox, full: SnapshotBox): SnapshotBox {
  const y = Math.min(floated.y, text.y);
  const { float: side, ...style } = floated.style;
  const held: SnapshotBox = { ...floated, style };
  // 段落の地の色は float の後ろまで続くので、並びの側に塗る。
  const { "background-color": fill, ...plain } = text.style;
  const grown: SnapshotBox = { ...text, style: { ...plain, "flex-grow": "1", "margin-top": "0px", "margin-bottom": "0px" } };
  return {
    tag: "div", name: `${full.name} と ${floated.name}`, kind: "element", x: full.x, y, width: full.width,
    height: Math.max(floated.y + floated.height, text.y + text.height) - y,
    style: { display: "flex", "flex-direction": "row", "align-items": "flex-start", ...(fill === undefined ? {} : { "background-color": fill }) }, children: side === "left" ? [held, grown] : [grown, held],
  };
}

const isInline = (box: SnapshotBox): boolean => box.kind === "#text" || (inFlow(box) && (box.style.display ?? "block").startsWith("inline"));

/**
 * 「見出し <span style="float: right">もっと見る</span>」のように、段落の中に直に書いた 1 行の文字・文字の中の要素と、右の float `floated` だけの行。
 * その行の中身を float の手前までの空き（`room` は枠の中身）に広げた箱と、行の子を返す。書けなければ null。
 */
function lineBeforeRight(children: readonly SnapshotBox[], floated: SnapshotBox, room: { x: number; width: number }): { line: SnapshotBox; members: SnapshotBox[] } | null {
  if (floated.style.float !== "right") return null;
  const members = children.filter((other) => other !== floated && crosses(other, floated)).sort((a, b) => a.x - b.x);
  const first = members[0];
  if (first === undefined || Math.abs(first.x - room.x) > EPSILON || !members.every((m) => isInline(m) && (m.textLines ?? 1) === 1)) return null;
  if (children.some((other) => other !== floated && !members.includes(other) && members.some((m) => crosses(other, m)))) return null;
  const width = floated.x - Math.max(0, px(floated.style["margin-left"]) ?? 0) - room.x;
  const last = members[members.length - 1]!;
  if (last.x + last.width > room.x + width + EPSILON) return null;
  if (members.length === 1 && first.kind === "#text") return { line: { ...first, x: room.x, width }, members };
  const y = Math.min(...members.map((m) => m.y));
  const line: SnapshotBox = {
    tag: "div", name: `${first.name} の行`, kind: "element", x: room.x, y, width, height: Math.max(...members.map((m) => m.y + m.height)) - y, style: { display: "block" }, children: members,
  };
  return { line, members };
}

/** float の横に収まった 1 行の文字を、float との横並びにした木を返す（変わらなければ同じ箱）。 */
export function flowBesideFloats(root: SnapshotBox): SnapshotBox {
  const visit = (box: SnapshotBox, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH || box.children.length === 0) return box;
    const children = box.children.map((child) => visit(child, depth + 1));
    // flex・grid の子には float が効かない。
    if (!/flex|grid/.test(box.style.display ?? "block")) {
      const room = { x: box.x + border(box.style, "left") + (px(box.style["padding-left"]) ?? 0), width: innerWidth(box) };
      for (const right of [...children]) {
        const found = lineBeforeRight(children, right, room);
        if (found === null) continue;
        const rest = children.filter((child) => child !== right && !found.members.includes(child));
        rest.splice(Math.min(children.indexOf(right), ...found.members.map((m) => children.indexOf(m))), 0, pair(right, found.line, { ...found.line, width: room.width }));
        children.splice(0, children.length, ...rest);
      }
      for (let i = 0; i + 1 < children.length; i++) {
        const [floated, next] = [children[i]!, children[i + 1]!];
        if ((floated.style.float !== "left" && floated.style.float !== "right") || !inFlow(next)) continue;
        const text = beside(next, floated);
        // 高い float の横に続く次の子や、もう 1 つの float とも重なるなら、2 つだけの横並びでは書けない。
        if (text === next || children.some((other, j) => j !== i && j !== i + 1 && crosses(other, floated))) continue;
        children.splice(i, 2, pair(floated, text, next));
      }
    }
    return children.length === box.children.length && children.every((child, i) => child === box.children[i]) ? box : { ...box, children };
  };
  return visit(root, 0);
}
