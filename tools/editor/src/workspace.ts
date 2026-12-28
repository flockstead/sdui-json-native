// 作業画面（キャンバスに並んだ全部の画面を、その場で編集する面）の判定。React に触れない（Node のテストで確かめる）。
//
// 決まり:
// - 編集の正は、画面の名前 → 画面ドキュメントの表（Docs）。取り消し・やり直しはこの表を丸ごと 1 段にする
//   （どの画面を変えても、⌘Z 1 回で 1 つ前に戻る）。

import type { DraftSaver } from "./draft-saver.ts";
import type { Json, JsonObject } from "./json.ts";
import { type DocumentForm, nodeAt, type Path, rootOf, samePath } from "./tree.ts";

/** 画面の名前 → 画面ドキュメント（下書きが無い・読めない画面は null）。 */
export type Docs = ReadonlyMap<string, Json | null>;

/** 1 つの画面を差し替えた表を返す（元の表は変えない）。同じ値なら元の表をそのまま返す。 */
export function withDoc(docs: Docs, name: string, document: Json | null): Docs {
  if (docs.has(name) && Object.is(docs.get(name), document)) return docs;
  const next = new Map(docs);
  next.set(name, document);
  return next;
}

/** `docs` から画面 `name` を除いた表（無ければ同じ表を返す）。 */
export function withoutDoc(docs: Docs, name: string): Docs {
  if (!docs.has(name)) return docs;
  const next = new Map(docs);
  next.delete(name);
  return next;
}

/** 画面を消すときにすること。サーバの札を `hash` で消す・まだサーバに無いので手元だけ消す・保存が終わるのを待つ。 */
export type Deletion = { kind: "server"; hash: string } | { kind: "local" } | { kind: "wait" };

/** 選んでいるもの。画面の枠か、画面の中の部品（path は body から数える）か、矢印。 */
export type Selection =
  | { kind: "screen"; screen: string }
  /** path は最後に押した部品。others は Shift を押しながら一緒に選んだ部品（同じ画面の中だけ）。 */
  | { kind: "part"; screen: string; path: Path; others?: readonly Path[] }
  | { kind: "edge"; id: string }
  | null;

/**
 * 部品をタップしたときの次の選択。additive（Shift を押しながら）なら、同じ画面の選んでいる部品に足す・外す。
 * 足したら押した部品が path になり、外したら残りの最後が path になる。
 */
export function nextSelection(current: Selection, next: Selection, additive: boolean): Selection {
  if (!additive || next === null || next.kind !== "part" || current === null || current.kind !== "part" || current.screen !== next.screen) {
    return next;
  }
  const chosen = [...(current.others ?? []), current.path];
  const without = chosen.filter((path) => !samePath(path, next.path));
  if (without.length < chosen.length) {
    const last = without[without.length - 1];
    return last === undefined ? { kind: "screen", screen: current.screen } : { kind: "part", screen: current.screen, path: last, others: without.slice(0, -1) };
  }
  return { kind: "part", screen: current.screen, path: next.path, others: chosen };
}

/** 選んでいる部品のパス（一緒に選んだものを先に、最後に押したもの）。 */
export function selectedPaths(selection: Selection): Path[] {
  return selection !== null && selection.kind === "part" ? [...(selection.others ?? []), selection.path] : [];
}

/** いくつかの部品を選ぶ（最後のものが主）。1 つも無ければ画面を選ぶ。 */
export function partsSelection(screen: string, paths: readonly Path[]): NonNullable<Selection> {
  const last = paths[paths.length - 1];
  if (last === undefined) return { kind: "screen", screen };
  return paths.length === 1 ? { kind: "part", screen, path: last } : { kind: "part", screen, path: last, others: paths.slice(0, -1) };
}

/**
 * 木が変わったあと（取り消し・やり直しなど）、もう無い部品を選びから外す。
 * 最後に押した部品が無くなったら、残った中の最後を主にする。1 つも残らなければ画面を選ぶ。変わらなければ同じものを返す。
 */
export function pruneSelection(selection: Selection, root: Json | null): Selection {
  if (selection === null || selection.kind !== "part") return selection;
  const paths = selectedPaths(selection);
  const alive = root === null ? [] : paths.filter((path) => nodeAt(root, path) !== null);
  if (alive.length === paths.length) return selection;
  const last = alive[alive.length - 1];
  if (last === undefined) return { kind: "screen", screen: selection.screen };
  const others = alive.slice(0, -1);
  return others.length === 0 ? { kind: "part", screen: selection.screen, path: last } : { kind: "part", screen: selection.screen, path: last, others };
}

/**
 * 新しい画面の初めの形。アプリの画面と同じく縦にスクロールする（`scroll` の中の `column`）ので、
 * 画面の高さを超えて下に部品を足しても、端末でもキャンバスでもスクロールして見られる。
 * 題は上の帯に入れる（帯は題が無くても場所を取るので、中に見出しを置くと、空の帯と見出しで写真が下へ押される）。
 */
export function blankScreen(title: string): Json {
  // 足した部品の間が空くように、間を持つ column に並べる。左右の余白は部品が持つ（バナーや商品の棚は画面の端まで使う）。
  return {
    version: 1,
    navigation: { title },
    state: {},
    body: { type: "scroll", props: { width: "fill", height: "fill" }, children: [{ type: "column", props: { spacing: 12, padding: { bottom: 24 }, width: "fill" }, children: [] }] },
  };
}

/** 名前を打たずに作った画面の題。このまま公開しようとしたら知らせる（release-leftovers.ts）。 */
export const NEW_SCREEN_TITLE = "新しい画面";

/**
 * 新しい画面を作るときに打った名前から、画面の名前（行き先・URL に使う、英数字の名前）と見出しを決める。英数字の名前なら小文字にして使い（「Sale」と「sale」を別の画面にしない。大文字の名前を届けられない配り先もある）、
 * 日本語などなら見出しにして、名前は base から空いているものを自動で付ける（運営の人に英数字の名前を考えさせない）。
 */
export function newScreenNames(input: string, existing: Iterable<string>, base = "screen"): { name: string; title: string } {
  const text = input.trim();
  if (/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(text)) return { name: text.toLowerCase(), title: text };
  return { name: nextScreenName(existing, base), title: text === "" ? NEW_SCREEN_TITLE : text };
}

/** 自動で付けた名前を、ほかの人が先に使っていたときに試す回数。 */
const FREE_NAME_TRIES = 20;

/**
 * newScreenNames と同じに決め、自動で付けた名前がほかの人の作った画面（`used` が true）なら次の番号にする。
 * 打った名前はそのまま返す（使えないことは呼ぶ側が言う）。`used` が true を返した名前は、次の `existing` に入れておく。
 */
export async function freeScreenNames(input: string, existing: () => Iterable<string>, base: string, used: (name: string) => Promise<boolean>): Promise<{ name: string; title: string }> {
  let names = newScreenNames(input, existing(), base);
  for (let i = 0; i < FREE_NAME_TRIES && names.name !== input.trim().toLowerCase() && (await used(names.name)); i++) names = newScreenNames(input, existing(), base);
  return names;
}

/**
 * 新しい画面に付けない名前：今ある画面・消した画面・遷移の行き先。
 * 消した画面の名前を使い回すと、「元に戻す」で戻せなくなり、残っている入口が別の画面を開いてしまう。
 * アプリの 1 枚目の画面だけは例外（App.tsx の addScreen）。
 */
export function takenScreenNames(docs: Docs, saver: Pick<DraftSaver, "forgotten">, edges: Iterable<{ target: string }>): string[] {
  return [...docs.keys(), ...saver.forgotten, ...[...edges].map((edge) => edge.target)];
}

/** 新しい画面の名前の候補（`screen2` のように、まだ無い名前）。 */
export function nextScreenName(existing: Iterable<string>, base = "screen"): string {
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const name = `${base}${i}`;
    if (!taken.has(name)) return name;
  }
}

// ---- ドラッグで置く ----

/** 画面のドキュメントと、その根の部品。画面が無い・読めない（根が部品でない）なら null。 */
export function screenRoot(docs: Docs, screen: string): { document: Json; node: JsonObject & { type: string }; form: DocumentForm } | null {
  const document = docs.get(screen);
  if (document === undefined || document === null) return null;
  const found = rootOf(document);
  return found === null ? null : { document, ...found };
}

/** ドラッグで運ぶもの。部品の一覧からの新しい部品か、どこかの画面の部品。 */
export type DragPayload = { kind: "new"; type: string } | { kind: "move"; screen: string; path: Path };

// ---- 下書きの自動保存 ----
