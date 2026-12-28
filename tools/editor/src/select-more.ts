// 選んでいる部品に、ほかの部品を足して選ぶ（Shift を押しながら）ときの下ごしらえ。React に触れない。

import { makeOf } from "./drop.ts";
import { childrenOf, isObject, type Json } from "./json.ts";
import { withFrame } from "./select.ts";
import { areTiles } from "./tile-rows.ts";
import { nodeAt, samePath, type Path } from "./tree.ts";
import { screenRoot, type Docs, type Selection } from "./workspace.ts";

/**
 * 段に並べたカード（かその中）[selected] を選んでいて、Shift を押しながら押した所 [clicked] が同じ並びのカードなら、そのカード（段が違うと、
 * 今いる深さでは段ごと選ばれる）。違えば null。
 */
export function cardToAdd(root: Json, clicked: Path, selected: Path | null): Path | null {
  if (selected === null) return null;
  const card = clicked.map((_, i) => clicked.slice(0, i + 1)).find((path) => areTiles(root, [selected.slice(0, path.length), path]));
  // 選んでいるカードの中どうしは、中の部品を足す。
  return card === undefined || (selected.length > card.length && samePath(selected.slice(0, card.length), card)) ? null : card;
}

/** 枠 [frame] の中が、部品 [path] だけか（区切り線は数えない）。 */
const holdsOnly = (root: Json, frame: Path, path: Path): boolean =>
  path.slice(frame.length).every((_, i) => childrenOf(nodeAt(root, path.slice(0, frame.length + i)) ?? {}).filter((child) => !isObject(child) || child.type !== "divider").length === 1);

/** メニューの行・並んだカードの中の文字を選んでいて、隣の行・カード [next] を足すなら、選んでいるほうも行・カードごとにする（文字と行では、まとめる・写すがそろわない）。 */
export function besideFrame(docs: Docs, current: Selection, next: Selection): Selection {
  if (current?.kind !== "part" || next?.kind !== "part" || current.screen !== next.screen || current.others?.length) return current;
  const root = screenRoot(docs, current.screen)?.node ?? null;
  const row = withFrame(root, current.path);
  if (samePath(row.slice(0, -1), next.path.slice(0, -1))) return { ...current, path: row };
  // 部品を 1 つだけ入れた枠の中（質問と答えが別の枠に入っているとき）。
  const frame = current.path.slice(0, next.path.length);
  if (samePath(frame.slice(0, -1), next.path.slice(0, -1)) && holdsOnly(root, frame, current.path)) return { ...current, path: frame };
  // 同じ深さの、同じ作りのカード（段が別でもよい）。
  const card = current.path.slice(0, next.path.length);
  const make = makeOf(nodeAt(root, next.path));
  return make !== "" && !samePath(card, next.path) && makeOf(nodeAt(root, card)) === make ? { ...current, path: card } : current;
}
