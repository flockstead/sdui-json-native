// キャンバスの描画で、部品の木を下へ伝える値（選んでいる部品・式の範囲・使える部品・文字の倍率など）。

import { createContext, useContext } from "react";
import type { DropHint } from "./dnd.ts";
import type { Json, JsonObject } from "./json.ts";
import type { Unbounded } from "./preview-layout.tsx";
import type { Platform } from "./preview-look.ts";
import type { Scope } from "./evaluate.ts";
import { samePath, type Path } from "./tree.ts";

/** 今の場所の文字の倍率（外側の textScaling を重ねたもの）と、スマホの設定のとおりの倍率（viewer-phone.ts）。 */
export const TextScaleContext = createContext<{ scale: number; full: number }>({ scale: 1, full: 1 });

/** 大きさを数で決めて描く文字（目盛り・曜日など）に掛ける倍率。 */
export const useTextScale = (): number => useContext(TextScaleContext).scale;

/** 入れ替わりで出る子のうち、今は描かないもの（take-turns.ts）。parent は並べている部品の場所。エディタのキャンバスだけ。 */
export interface Turns {
  parent: Path;
  hidden: ReadonlySet<number>;
}
export const TurnsContext = createContext<Turns | null>(null);
export const NO_TURNS: ReadonlySet<number> = new Set();

/** [path] の部品が、同じ枠の別の部品に番を譲って、今は出ないか。 */
export function waitsTurn(turns: Turns | null, path: Path): boolean {
  const step = path[path.length - 1];
  return turns !== null && step?.slot === "children" && path.length === turns.parent.length + 1 && turns.hidden.has(step.index ?? -1) && samePath(path.slice(0, -1), turns.parent);
}

/** テーマ（色の名前と、ライト・ダークのどちらを使うか）。無ければ null。右の欄が色の見え方を見るのに使う。 */
export const ThemeDocumentContext = createContext<Json | null>(null);

/** 部品を押して選べるときの、選んでいる部品と選ぶ関数。 */
export interface Selection {
  selected: Path | null;
  /** 一緒に選んでいる部品（Shift を押しながら押したもの）。 */
  others: readonly Path[];
  onSelect(path: Path, additive: boolean): void;
  hint: DropHint | null;
  /** 部品をつかんだときに載せる画面の名前（null ならつかめない）。 */
  dragScreen: string | null;
  /** 画面の木（タップしたときに画面いっぱいの包みを飛ばすのに使う）。 */
  root: Json | null;
  /** 渡すと、部品をダブルクリックしたときに呼ぶ（文字をその場で直す。hit は押した要素、reached はもうその部品の深さまで入っているか）。true を返したら選び直さない。 */
  onEditText?: (path: Path, element: HTMLElement, hit: HTMLElement, reached: boolean) => boolean;
}

export const SelectionContext = createContext<Selection | null>(null);

/** どちらのプラットフォームの見た目で描くか。 */
export const PlatformContext = createContext<Platform>("ios");

/** 式から引く名前（画面の state の初めの値と、list の中の item・index）。式を見本の値で描くのに使う。 */
export const ScopeContext = createContext<Scope>({});

/**
 * 画面の `components`（仕様 1.6 節）と部品の束の部品、外側で展開している部品の名前（循環と深さを見る）。
 * 束の部品の中で使う部品は束の中だけから探す（table も束になる）。
 */
interface Components {
  table: JsonObject;
  library: JsonObject;
  stack: readonly string[];
}

export const ComponentsContext = createContext<Components>({ table: {}, library: {}, stack: [] });

/**
 * 見本で描く部品の束の部品（名前 → 定義）。画面の `components` に無い `@component/名前` をここから探す（配信の部品の束）。
 * エディタが配信から読んで渡す。
 */
export const ComponentLibraryContext = createContext<JsonObject>({});

/**
 * 1 枚の絵に撮る描画（MCP サーバの render_sdui_screen、preview-page.tsx）か。絵では、async の取得の札・点線の枠のような
 * 編集のための印を描かない（中身に重なって絵の確かめを邪魔する）。
 */
export const PictureContext = createContext(false);

/**
 * list などの 2 つ目からの項目（押せない写し）の何段の中か（0 は写しの外）。写しの中の list・grid も項目を全部描き（外の 2 つ目からの項目の中の
 * list が 1 行に縮まないように）、写しの 2 段目からの中の list・grid だけ 1 項目にする（入れ子の list で、描く数が 20 の段数乗に増えないように）。
 */
export const GhostContext = createContext(0);

/** 大きさの上限が無い向き（中に置いた fill は、中身の大きさになる）。 */
export const UnboundedContext = createContext<Unbounded>({ vertical: false, horizontal: false });
