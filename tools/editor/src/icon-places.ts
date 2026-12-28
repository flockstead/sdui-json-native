// 画面・骨格の中で、アイコンの名前を書く所をたどる純粋な関数（名前の検査 release-icons.ts と、要る版 release-library.ts が使う）。
//
// icon のノードの props.name、button・icon の menu の項目と、一覧の行の swipeActions の項目の icon、画面のバーの
// navigation.actions・leadingActions の icon、骨格のタブの icon・selectedIcon、table のセル（配列の行・オブジェクトの行の、見た目付きのセルの icon）。

import { escapeToken, isObject, type Json } from "./json.ts";
import { walkDocument } from "./release-types.ts";
import { BAR_BUTTON_KEYS } from "./screen-bar.ts";

/** アイコンの名前の値（文字でないこと・書いていないこともある）と、その場所を受け取る。 */
export type IconVisitor = (name: Json | undefined, path: string) => void;

/** 式の分かれ道が返す文字の定数（`?`・`:`・`??` のすぐ後ろで、分かれ道の終わりまで）。 */
const BRANCH_LITERAL = /(?:\?\??|:)\s*(['"])([^'"]*)\1(?=\s*(?:[:)}]|$))/g;

/**
 * 式の分かれ道が返す文字の定数。`${on ? 'star.fill' : 'star'}` の 2 つを、アイコンの名前などの値として調べる。
 * 比べる相手の文字（`item.id == 'x'`）は値ではないので拾わない。文字のすぐ後ろが分かれ道の終わり（`:`・`)`・`}`・式の終わり）の
 * ときだけ値とみなす。`on ? ' / ' + state.x : ''` の ` / ` はつなぐ式の頭で、値ではない。
 */
export const branchLiterals = (text: string): string[] => [...text.matchAll(BRANCH_LITERAL)].map((m) => m[2] ?? "");

/** menu・swipeActions の項目の icon。 */
function visitItems(items: Json | undefined, path: string, visit: IconVisitor): void {
  if (!Array.isArray(items)) return;
  items.forEach((item, i) => {
    if (isObject(item)) visit(item.icon, `${path}/${i}/icon`);
  });
}

/** table の行のセルの icon。配列の行は位置で、オブジェクトの行は列の key のパスで引いたセルだけを見る（端末と同じ読み方）。式の行は見ない。 */
function visitTableRows(props: Record<string, Json>, path: string, visit: IconVisitor): void {
  const rows = props.rows;
  if (!Array.isArray(rows)) return;
  const keys = (Array.isArray(props.columns) ? props.columns : []).map((c) =>
    isObject(c) && typeof c.key === "string" && c.key !== "" ? c.key.split(".") : undefined,
  );
  rows.forEach((row, i) => {
    if (Array.isArray(row)) {
      row.forEach((cell, j) => {
        if (isObject(cell)) visit(cell.icon, `${path}/${i}/${j}/icon`);
      });
      return;
    }
    if (!isObject(row)) return;
    for (const key of keys) {
      if (key === undefined) continue;
      let cell: Json | undefined = row;
      for (const segment of key) cell = Array.isArray(cell) ? cell[Number(segment)] : isObject(cell) ? cell[segment] : undefined;
      if (isObject(cell)) visit(cell.icon, `${path}/${i}/${key.map(escapeToken).join("/")}/icon`);
    }
  });
}

/** 画面ドキュメント（か部品の束）の中の、アイコンの名前を書く所を順にたどる。 */
export function visitIcons(document: Json, visit: IconVisitor): void {
  walkDocument(document, {
    node: (node, path) => {
      if (node.type === "icon" && isObject(node.props)) visit(node.props.name, `${path}/props/name`);
      if (node.type === "table" && isObject(node.props)) visitTableRows(node.props, `${path}/props/rows`, visit);
      visitItems(node.menu, `${path}/menu`, visit);
      if (isObject(node.swipeActions)) {
        visitItems(node.swipeActions.leading, `${path}/swipeActions/leading`, visit);
        visitItems(node.swipeActions.trailing, `${path}/swipeActions/trailing`, visit);
      }
    },
  });
  if (isObject(document) && isObject(document.navigation)) {
    for (const key of BAR_BUTTON_KEYS) visitItems(document.navigation[key], `/navigation/${key}`, visit);
  }
}

/** 骨格（app）のタブの icon・selectedIcon をたどる。 */
export function visitTabIcons(app: Json, visit: IconVisitor): void {
  if (!isObject(app) || !Array.isArray(app.tabs)) return;
  app.tabs.forEach((tab, i) => {
    if (isObject(tab)) for (const key of ["icon", "selectedIcon"]) visit(tab[key], `/tabs/${i}/${key}`);
  });
}
