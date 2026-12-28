// HTML 取り込み：CSS にしか無い見た目の知らせ（変換の側は Figma のノードしか見ないので、ここで拾う）。html-import.ts から分けた。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, matrixOf, present } from "./html-style.ts";

/**
 * 描いた位置・大きさと角度（rotation）で写せない変形か。移動・同じ比の拡大・回転だけなら写せる（回転は html-snapshot-tilt.ts が外して読む）。
 */
function distorts(transform: string | undefined): boolean {
  const m = matrixOf(transform);
  if (m === null) return true;
  const [a, b, c, d] = m;
  const size = Math.hypot(a, b);
  return Math.abs(a - d) > 0.01 * size || Math.abs(b + c) > 0.01 * size;
}

/** 読み取りで外せずに残った回転で、向きの分かる中身（文字・写真）のあるもの。SVG は中身を回し（html-turn.ts）、単色の棒は囲む箱がそのまま絵になる。 */
function leftTurned(box: SnapshotBox): boolean {
  const m = matrixOf(box.style.transform);
  if (box.rotation !== undefined || m === null || Math.abs(Math.atan2(m[1], m[0])) < 0.01) return false;
  const faces = (at: SnapshotBox, depth: number): boolean => (at.text ?? "").trim() !== "" || (at.tag === "img" && at.svg === undefined && !/^data:image\/svg|\.svg(?:[?#]|$)/i.test(at.src ?? "")) || (depth < 64 && at.children.some((child) => faces(child, depth + 1)));
  return faces(box, 0);
}

/** 要素の取り込めない見た目の知らせと、transition を持つか（transition は数が多いので、呼ぶ側が 1 件にまとめる）。 */
export function unsupportedOf(box: SnapshotBox): { messages: string[]; transition: boolean } {
  const messages: string[] = [];
  let transition = false;
  const style = box.style;
  if (style.position === "sticky") messages.push("sticky の位置決めは取り込めないので、流れの中に置いた（貼り付く見出しは scroll の子の sticky で書く）");
  if (present(style["text-shadow"])) messages.push("文字の影は取り込めないので飛ばした");
  if (present(style.filter)) messages.push("filter は取り込めないので飛ばした");
  if (present(style["backdrop-filter"])) messages.push("backdrop-filter は取り込めないので飛ばした（すりガラスは material で書く）");
  if (present(style.transform) && box.svg === undefined && distorts(style.transform)) messages.push("裏返し・ゆがみ・立体の transform は取り込めないので、変形せずに置いた");
  else if (box.svg === undefined && leftTurned(box)) messages.push("この要素の回転は取り込めないので、回さずに置いた");
  if (present(style["animation-name"])) messages.push("CSS の animation は取り込めないので飛ばした");
  if (style["transition-duration"] !== undefined && !/^0s(?:,\s*0s)*$/.test(style["transition-duration"])) transition = true;
  if (box.kind !== "element" || box.tag === "img") {
    // 枠の影・枠線は frameOf が写す（変換が知らせる）。文字と画像には付けられないので、ここで知らせる。
    if (present(style["box-shadow"])) messages.push("影は取り込めないので飛ばした");
    if (box.tag === "img" && (["top", "right", "bottom", "left"] as const).some((side) => border(style, side) > 0)) {
      messages.push("画像の枠線は取り込めないので飛ばした（枠で包んで border を書く）");
    }
  }
  if (box.runs !== undefined) {
    // spans で写す（text が知らせる）。
  } else if (box.inlineLinks !== undefined && box.inlineLinks > 0) {
    messages.push("文の中のリンクは取り込めないので、押せない文字にした（spans の link と onLink で書く）");
  } else if (box.mixed === true) {
    messages.push("文の一部だけの太字・色などは取り込めないので、文全体の見た目にした（spans で書く）");
  }
  return { messages, transition };
}
