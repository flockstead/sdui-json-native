// 打った文字と、画面に書いてある文字の「同じとみなす違い」。React に触れない。
// 「3点」と打って「3 点」を、「30％」と打って「30%」を見つけ、見つけた所をそのまま置き換えられるように、元の文字の何文字目から何文字目かで答える。

import { foldForSearch } from "./part-words.ts";

/** どこまで同じとみなすか。width: 全角・半角と空白の有無。search: それに加えて、大文字・小文字とひらがな・カタカナ。 */
export type Looseness = "width" | "search";

/** 1 文字（濁点・異体字セレクタなど、前の字に付くものは一緒に）。半角カナの濁点（ﾞ ﾟ）も前の字に付ける。 */
const CLUSTER = /[^\p{M}\uFF9E\uFF9F][\p{M}\uFF9E\uFF9F]*|[\p{M}\uFF9E\uFF9F]+/gu;

interface Piece {
  /** そろえた形。 */
  text: string;
  start: number;
  end: number;
}

const isWord = (piece: Piece | undefined): boolean => piece !== undefined && /[\p{Script=Latin}\p{Nd}]/u.test(piece.text);

/** 1 文字ずつそろえた形にする。空白は、英数字どうしの間（「WINTER SALE」「1 2」）だけ 1 つ残し、ほかは無いものとする。 */
function pieces(text: string, looseness: Looseness): Piece[] {
  const all = [...text.matchAll(CLUSTER)].map((found): Piece => {
    const [cluster] = found;
    return { text: looseness === "search" ? foldForSearch(cluster) : cluster.normalize("NFKC"), start: found.index, end: found.index + cluster.length };
  });
  const out: Piece[] = [];
  for (let i = 0; i < all.length; i += 1) {
    const piece = all[i] as Piece;
    if (piece.text.trim() !== "") {
      out.push(piece);
      continue;
    }
    let next = i + 1;
    while (next < all.length && (all[next] as Piece).text.trim() === "") next += 1;
    if (isWord(out.at(-1)) && isWord(all[next])) out.push({ text: " ", start: piece.start, end: (all[next] as Piece).start });
    i = next - 1;
  }
  return out;
}

/** [text] の中で [query] と同じとみなす所（始めと終わり。重ならない）。何も打っていなければ空。 */
export function looseRanges(text: string, query: string, looseness: Looseness): Array<readonly [number, number]> {
  const wanted = pieces(query, looseness).map((piece) => piece.text).join("");
  if (wanted === "") return [];
  const target = pieces(text, looseness);
  const found: Array<readonly [number, number]> = [];
  for (let i = 0; i < target.length; i += 1) {
    let [joined, last] = ["", i];
    while (last < target.length && joined.length < wanted.length) joined += (target[last++] as Piece).text;
    if (joined !== wanted) continue;
    found.push([(target[i] as Piece).start, (target[last - 1] as Piece).end]);
    i = last - 1;
  }
  return found;
}

/** [text] の中の、[from] と同じとみなす所を [to] にしたもの。 */
export function looseReplace(text: string, from: string, to: string, looseness: Looseness): string {
  let [out, at] = ["", 0];
  for (const [start, end] of looseRanges(text, from, looseness)) {
    out += text.slice(at, start) + to;
    at = end;
  }
  return out + text.slice(at);
}
