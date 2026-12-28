// 公開する画面に残っている、置いたままの文字（はじめの題・複製したときの「〇〇のコピー」・文字の無い選択肢・まだ書いていない写真の説明・写した元の画面の名前）を知らせる文にする。React に触れない。

import { screenTitleAt } from "./component-labels.ts";
import type { Fix } from "./fix-field.ts";
import { escapeToken, type Json } from "./json.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { COPY_SUFFIX } from "./copy-suffix.ts";
import { unnamedPhotos } from "./repeat-items.ts";
import { barOf } from "./screen-bar.ts";
import { shownTexts } from "./text-search.ts";
import { NEW_SCREEN_TITLE } from "./workspace.ts";

export interface Leftover {
  screen: string;
  text: string;
  /** 直す部品の場所（JSON Pointer）。 */
  at: string;
  /** 部品を選んだあと、右の欄のどの欄へカーソルを運ぶか（決まらなければ省く）。 */
  fix?: Fix;
  /** 公開しても動くが、見ておくとよいだけのもの（公開の窓で、動かない所と分けて後ろに出す）。 */
  light?: true;
  /** 1 行にまとめた 1 つずつの印（unfinished-parts.ts の findingKey。出ている版と比べる）。省けば文で比べる。 */
  keys?: readonly string[];
  /** 店の共通のコンポーネントの中のことなら、その名前と、中だけを言う文（inside-shared.ts）。 */
  inside?: { name: string; text: string };
}

/** 画面の順に、1 つの画面で題・写真の説明の順に並べる。 */
export function leftovers(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name, draft }) => {
    const label = labelOf(name);
    const title = screenTitleAt(draft);
    const photos = unnamedPhotos(draft);
    const found: Leftover[] = [];
    if (title?.title === NEW_SCREEN_TITLE) found.push({ screen: name, at: title.path.map((step) => `/${escapeToken(String(step))}`).join(""), text: `画面「${label}」の見出しが、作ったときのままです。お客さんにも「${NEW_SCREEN_TITLE}」と見えます`, fix: "words" });
    if (title?.title.endsWith(COPY_SUFFIX) === true) {
      const at = title.path.map((step) => `/${escapeToken(String(step))}`).join("");
      // 上の帯を隠した画面の題は、その画面には出ない（次に開いた画面の戻るボタンにだけ出ることがある）。
      const unseen = title.path[0] === "navigation" && barOf(draft)?.bar === "hidden";
      found.push({ screen: name, at, text: `画面「${label}」の題が、複製したときのままです。${unseen ? "この画面には出ませんが、ここから開いた画面の「戻る」の横に出ることがあります" : `お客さんにも「${title.title}」と見えます`}`, fix: "words", ...(unseen ? { light: true } : {}) });
    }
    if (photos[0] !== undefined) found.push({ screen: name, at: photos[0], text: `画面「${label}」に、タップできるのに説明が空の写真が ${photos.length} 枚あります（画面を読み上げて使う人に、何の写真か伝わりません）`, fix: "content", light: true });
    return found;
  });
}

/**
 * 前の画面を写して作り替えたのに、文字に残った元の画面の題（「SPRING SALE」の画面の中の「WINTER SALE 2026」）。画面ごとに 1 行。
 * 入口などに残った「〇〇のコピー」も、ここで言う。写した所と言えるのは、元の画面 [docs] の同じ場所に同じ文字があるものだけ（ほかの画面を案内する文字には言わない）。
 * 写した画面なら、ほかの文字も元のまま残る。画面の文字の 4 分の 1 も同じでなければ、たまたま同じ言葉（「すべて」の画面と、別の画面の絞り込みの「すべて」）とみて言わない。
 */
export function copiedNames(screens: ReadonlyArray<{ name: string; draft: Json | null }>, docs: ReadonlyMap<string, Json | null>, labelOf: (name: string) => string): Leftover[] {
  const copies = new Set([...docs.values()].flatMap((document) => screenTitleAt(document)?.title ?? []).map((title) => title + COPY_SUFFIX));
  return screens.flatMap(({ name, draft }): Leftover[] => {
    const own = screenTitleAt(draft)?.title;
    if (draft === null || own === undefined) return [];
    // 画面の題（分析などで使う）は、お客さんには見えない。
    const texts = shownTexts(withoutHidden(draft)).filter(({ text, at }) => !text.includes("${") && at !== "/title");
    // 複製した画面への入口を足してから題を直すと、入口の文字だけが「〇〇のコピー」のまま残る。
    const entrance = texts.find(({ text }) => text !== own && copies.has(text));
    if (entrance !== undefined) return [{ screen: name, at: entrance.at, text: `画面「${labelOf(name)}」に、複製したときの名前「${entrance.text}」が残っています。お客さんにもこのまま見えます`, fix: "words" }];
    for (const [other, document] of docs) {
      const title = other === name || document === null ? undefined : screenTitleAt(document)?.title;
      if (document === null || title === undefined || own.includes(title)) continue;
      if (!texts.some(({ text }) => text.includes(title))) continue;
      const written = new Map(shownTexts(document).map(({ text, at }) => [at, text]));
      const found = texts.filter(({ text, at }) => text.includes(title) && written.get(at) === text);
      // 部品を足すと後ろの場所がずれるので、残っている文字は場所を問わずに数える。
      const original = new Set(written.values());
      if (found[0] === undefined || texts.filter(({ text }) => original.has(text)).length * 4 < texts.length) continue;
      return [{ screen: name, at: found[0].at, text: `画面「${labelOf(name)}」に、写した元の画面の名前が「${found[0].text}」${found.length > 1 ? `など ${found.length} か所` : ""}に残っています。直し忘れていないか確かめてください`, fix: "words", light: true }];
    }
    return [];
  });
}
