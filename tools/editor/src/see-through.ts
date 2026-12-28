// 重ねた層のうち、空いた所を押しても後ろの部品を選べるようにする部品か。stack の手前の層は枠いっぱいに広がるので、見えない所を
// 押せたままにすると、後ろの写真・文字に届かない。キャンバスではこの部品の空いた所を押せなくする（中の部品は押せる。
// ScreenPreview の data-clear と screen-frames.css の data-see-through）。React に触れない。
import { isObject, type Json, propsOf } from "./json.ts";

const FRAMES: ReadonlySet<string> = new Set(["stack", "column", "row"]);

/** 部品のキーのうち、押したときの動きを持たないもの。 */
const STILL: ReadonlySet<string> = new Set(["type", "id", "props", "children", "visible"]);

/** 位置と大きさだけを決める props（見た目を持たない。角丸は、地も枠線も無ければ見えない）。 */
const PLACING: ReadonlySet<string> = new Set(["padding", "width", "height", "alignment", "spacing", "lineSpacing", "wrap", "minColumnWidth", "minWidth", "minHeight", "maxWidth", "maxHeight", "weight", "offset", "cornerRadius", "opacity"]);

/** 透けて後ろが見える色か（`#RRGGBBAA` の濃さが FF でないもの。グラデーションは、どれかの色が透けていれば）。 */
function sheer(color: Json | undefined): boolean {
  if (typeof color === "string") return /^#[0-9a-f]{8}$/i.test(color) && !/ff$/i.test(color);
  if (Array.isArray(color)) return color.some(sheer);
  return isObject(color) && Object.values(color).some((value) => (isObject(value) || Array.isArray(value)) && sheer(value));
}

/** 透けきっていて、どこも見えない部品か。重ねた層の中では、中の部品ごと押せなくする（後ろに見えている部品を選べるように。data-invisible）。 */
export const invisible = (node: Json | undefined): boolean => isObject(node) && propsOf(node).opacity === 0;

/**
 * 空いた所を押すと、後ろの部品に届く部品か。中の部品を並べるだけの枠と、写真を暗くする幕のように幅いっぱいの透ける層。
 * 透ける部品は、レイヤーの一覧から選ぶ。小さな透ける点・札は、押して選べるままにする。
 * 中が空で高さも無い枠は、置いたばかりの枠なので、押して選べるままにする。
 */
export function seeThrough(node: Json | undefined): boolean {
  if (!isObject(node) || !Object.keys(node).every((key) => STILL.has(key))) return false;
  if (node.type === "spacer") return true;
  if (!FRAMES.has(String(node.type))) return false;
  const { background, ...props } = propsOf(node);
  if (!Object.keys(props).every((key) => PLACING.has(key))) return false;
  if (Array.isArray(node.children) && node.children.length > 0) return background === undefined;
  return props.height !== undefined && (background === undefined || (props.width === "fill" && (sheer(background) || (typeof props.opacity === "number" && props.opacity < 1))));
}
