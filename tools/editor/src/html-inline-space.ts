// HTML の取り込み：1 行に並ぶインラインの文字（<span>¥2,000 </span><span>税込</span>）の、文字の端に入っている空白の書き方。
// 読み取った文字の箱の幅は端の空白を含むので、隣とくっついて見える。取り込みは文字の端の空白を落とす（横に並べた文字の端の空白は、
// 端末で描く・描かないが決まらない）ため、そのままだと「¥2,000税込」とつながる。空白の分だけ箱を縮めておき、並びの間として写す。
// 純粋な関数（DOM に触らない）。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { px } from "./html-style.ts";

/** 半角の空白のおおよその幅（em）。 */
const SPACE_EMS = 0.25;
/** 隣とくっついているとみなす間（px）。 */
const TOUCH = 1;

/** 1 行で描いたインラインの文字の箱か（空白をそのまま描く書き方は、読み取った文字のまま扱う）。 */
function inlineText(box: SnapshotBox): boolean {
  return (
    (box.kind === "#text" || (box.kind === "text" && box.style.display === "inline")) &&
    (box.textLines ?? 1) === 1 &&
    (box.text ?? "").trim() !== "" &&
    !(box.style["white-space"] ?? "").startsWith("pre")
  );
}

/** `a` の右に `b` が、同じ行でくっついているか。 */
function touching(a: SnapshotBox, b: SnapshotBox): boolean {
  return Math.abs(b.x - (a.x + a.width)) <= TOUCH && b.y < a.y + a.height && a.y < b.y + b.height;
}

/** くっついて並ぶ文字の端の空白を、箱の外の間にする。空白の無い文字・隣の無い文字は触らない。 */
export function openInlineSpaces(box: SnapshotBox): SnapshotBox {
  const kids = box.children.map(openInlineSpaces);
  let changed = kids.some((kid, i) => kid !== box.children[i]);
  for (let i = 0; i + 1 < kids.length; i += 1) {
    const a = kids[i]!;
    const b = kids[i + 1]!;
    if (!touching(a, b)) continue;
    const spaceOf = (kid: SnapshotBox): number => Math.min((px(kid.style["font-size"]) ?? 16) * SPACE_EMS + (px(kid.style["letter-spacing"]) ?? 0), kid.width / 2);
    const narrow = (kid: SnapshotBox, by: number): SnapshotBox => ({ ...kid, width: kid.width - by, ...(kid.textWidth !== undefined ? { textWidth: kid.textWidth - by } : {}) });
    if (inlineText(a) && /[ \n]$/.test(a.text ?? "")) kids[i] = narrow(a, spaceOf(a));
    else if (inlineText(b) && /^[ \n]/.test(b.text ?? "")) kids[i + 1] = { ...narrow(b, spaceOf(b)), x: b.x + spaceOf(b) };
    else continue;
    changed = true;
  }
  return changed ? { ...box, children: kids } : box;
}
