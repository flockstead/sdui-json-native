// 標準のボタンに色や枠線を付けたとき、文字の太さが勝手に変わらないようにする。React に触れない。
// 背景・枠線・すりガラスを書いたボタンには、組み込みの太さが重ならない（15.2 節）。色を変えただけで文字が細くなるので、太さも一緒に書く。

import { type JsonObject, unset } from "./json.ts";
import { withProp } from "./panel.ts";

const SURFACE = ["background", "border", "material"] as const;
/** これが書いてあれば、文字の見た目は書いた人が決めている。 */
const DECIDED = ["fontWeight", "typography", "style"] as const;

/** [before] から [after] に直したときに書く props。 */
export function withKeptWeight(type: string, before: JsonObject, after: JsonObject): JsonObject {
  if (type !== "button") return after;
  const bare = SURFACE.every((key) => unset(before[key])) && SURFACE.some((key) => !unset(after[key]));
  const decided = DECIDED.some((key) => !unset(before[key]) || !unset(after[key]));
  return bare && !decided ? withProp(after, "fontWeight", "semibold") : after;
}
