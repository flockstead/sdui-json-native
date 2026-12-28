// 公開の前の検査のうち、アクションと async が名前で指す先（データソース・ノードの id）が画面に無いものを見つける純粋な関数
// （release-check.ts から呼ぶ）。React・D1 に触れない。
//
// 名前で指す先が無いと、両 OS で黙って何もしない（報告は実行のときに流れるだけ）:
// - `reload`・`loadMore`・`setData` の `source`、`async` の `source` が、画面のどの `data`（画面の `data` とノードに書いた `data`）にも無い。
//   `loadMore` の先のデータソースに `paging` が無い（続きを読まない。11.2 節）。
// - `focus` の `id` に当たる `textField` が無い。`scrollTo` の `target` に当たる `scroll`・`list`・`grid` が無い。
//   `focus` は、部品の中の欄を「使う側の id/中の id」でも指せる（1.6 節）。部品を 2 回以上使って、いつも 2 つ以上描かれる id も移せない。
//   `swipeCard` の `target` に当たる `swipeCards` が無い（id はあるが部品が違うときもそう知らせる）。
// 決めきれないもの（式で書いた名前・id、式で書いた id のノード、束を渡さずに束の部品を使う画面の id）は見ない。
// ノードの data は子孫からしか見えない（11.1 節）が、ここでは画面のどこかにその名前があれば通す（誤検出を避ける）。

import { collect } from "./explore-nodes.ts";
import { childrenOf, isObject, type Json, type JsonObject } from "./json.ts";
import { walkDocument } from "./release-types.ts";
import { parseScreenDocument, ScreenDocumentError } from "./screen-doc.ts";
import { componentName } from "./component-type.ts";

export interface TargetIssue {
  path: string;
  message: string;
}


/** 画面（と使う束の部品）にある、データソースの名前と、id → 部品の type。 */
interface Found {
  sources: Map<string, Json>;
  ids: Map<string, Set<string>>;
  /** scroll の id → すぐ中の子の id。同じ id の list・grid がある（項目の値で引く）なら null。 */
  places: Map<string, Set<string> | null>;
  /** 式で書いた id のノードがある（どの id か決めきれない）。 */
  dynamicIds: boolean;
  /** 中身の分からない部品（束を渡さずに使う束の部品）がある。 */
  unknownParts: boolean;
}

function addSources(data: Json | undefined, out: Found): void {
  if (!isObject(data)) return;
  for (const [name, source] of Object.entries(data)) if (!out.sources.has(name)) out.sources.set(name, source as Json);
}

/**
 * 部品を使うノードが描くもの（中身のルート）。使う側の id は中身のルートの id になる（仕様 1.6 節）ので、使う側の id で中のスクロールを
 * 指せる。中身が分からなければ元のまま。
 */
function drawnNode(node: JsonObject, tables: readonly Json[]): JsonObject {
  let current = node;
  for (let depth = 0; depth < 32; depth++) {
    const name = componentName(current.type);
    const table = name === null ? undefined : tables.find((t) => isObject(t) && Object.hasOwn(t, name));
    const definition = name === null || !isObject(table) ? undefined : table[name];
    if (!isObject(definition) || !isObject(definition.body)) return current;
    const id = typeof current.id === "string" ? current.id : definition.body.id;
    current = { ...definition.body, ...(id === undefined ? {} : { id }) };
  }
  return node;
}

function scan(document: Json, own: Json | undefined, library: Json | null, out: Found): void {
  if (isObject(document)) addSources(document.data, out);
  const tables = [own ?? null, isObject(library) ? (library.components ?? null) : null];
  walkDocument(document, {
    node: (written) => {
      const node = typeof written.id === "string" ? drawnNode(written, tables) : written;
      addSources(node.data, out);
      if (typeof node.id === "string") {
        if (node.id.includes("${")) out.dynamicIds = true;
        else if (typeof node.type === "string") {
          let types = out.ids.get(node.id);
          if (types === undefined) out.ids.set(node.id, (types = new Set()));
          types.add(node.type);
          if (node.type === "list" || node.type === "grid") out.places.set(node.id, null);
          else if (node.type === "scroll" && out.places.get(node.id) !== null) {
            const children = childrenOf(node);
            out.places.set(node.id, new Set([...(out.places.get(node.id) ?? []), ...children.flatMap((child) => {
              const id = isObject(child) ? drawnNode(child, tables).id : undefined;
              return typeof id === "string" ? [id] : [];
            })]));
          }
        }
      }
      const name = componentName(written.type);
      if (name !== null) {
        const inOwn = isObject(own) && Object.hasOwn(own, name);
        if (!inOwn && !(isObject(library) && isObject(library.components) && Object.hasOwn(library.components, name))) out.unknownParts = true;
      }
    },
  });
}

/** 部品を展開した木の textField を指せる名前（id と、使う側の id をつないだ名前）→ いつも描かれている欄の数。読めない画面なら null。 */
function fieldNames(document: Json, library: Json | null): Map<string, number> | null {
  try {
    const names = new Map<string, number>();
    for (const { node, path, slotKeys, scopedId } of collect(parseScreenDocument(document, library).body, new Set())) {
      if (node.type !== "textField" || node.id === null) continue;
      // 出し分けた欄（visible・async などのスロット・候補を選ぶ firstFit・bind で開く panel）は、同時に描かれるとは限らない。
      const always = slotKeys.every((key) => key === null) && path.every((n) => n.visible === undefined && n.type !== "firstFit" && n.type !== "panel");
      for (const name of new Set([node.id, scopedId ?? node.id])) names.set(name, (names.get(name) ?? 0) + (always ? 1 : 0));
    }
    return names;
  } catch (error) {
    if (error instanceof ScreenDocumentError) return null;
    throw error;
  }
}

const literal = (value: Json | undefined): string | null => (typeof value === "string" && value !== "" && !value.includes("${") ? value : null);

/** 画面ドキュメントの中の、名前で指す先の無い reload・loadMore・setData・async・focus・scrollTo・swipeCard を返す。 */
export function checkTargets(document: Json, library: Json | null = null): TargetIssue[] {
  if (!isObject(document)) return [];
  const found: Found = { sources: new Map(), ids: new Map(), places: new Map(), dynamicIds: false, unknownParts: false };
  scan(document, document.components, library, found);
  // 束の部品の中のノード（id・data）も画面に描かれる。
  if (isObject(library)) scan({ components: library.components ?? null }, library.components, library, found);
  const issues: TargetIssue[] = [];
  let fields: Map<string, number> | null = null;
  const knowIds = !found.dynamicIds && !found.unknownParts;

  const source = (name: string, path: string, what: string): Json | undefined => {
    const declared = found.sources.get(name);
    if (declared === undefined && !found.unknownParts) issues.push({ path, message: `${what}の source ${name} という名前のデータソースが画面に無い（何もしない）` });
    return declared;
  };
  const target = (id: string, path: string, what: string, types: readonly string[]): void => {
    if (!knowIds) return;
    const have = found.ids.get(id);
    if (have !== undefined && types.some((t) => have.has(t))) return;
    const wanted = types.join("・");
    const other = have === undefined ? `id が ${id} のノードが無い` : `id が ${id} のノードは ${[...have].sort().join("・")} で ${wanted} でない`;
    issues.push({ path, message: `${what}の先の ${wanted} が無い：${other}（何もしない）` });
  };

  walkDocument(document, {
    node: (node, path) => {
      if (node.type !== "async") return;
      const name = literal(node.source);
      if (name !== null) source(name, `${path}/source`, "async ");
    },
    action: (action, path) => {
      switch (action.type) {
        case "reload":
        case "loadMore":
        case "setData": {
          const name = literal(action.source);
          if (name === null) return;
          const declared = source(name, `${path}/source`, `${action.type} `);
          if (action.type === "loadMore" && isObject(declared) && (declared.paging === undefined || declared.paging === null)) {
            issues.push({ path: `${path}/source`, message: `loadMore の先のデータソース ${name} に paging が無い（続きを読まない）` });
          }
          return;
        }
        case "focus": {
          const id = literal(action.target);
          if (id === null) return;
          fields ??= fieldNames(document, library) ?? new Map();
          const count = fields.get(id);
          if (count === undefined) target(id, `${path}/target`, "focus ", ["textField"]);
          else if (count > 1 && knowIds) issues.push({ path: `${path}/target`, message: `focus の先の id ${id} の textField が ${count} つある（何もしない）。部品の中の欄なら、部品を使うノードに id を書いて "使う側の id/${id}" で指す` });
          return;
        }
        case "scrollTo": {
          const id = literal(action.target);
          if (id === null) return;
          target(id, `${path}/target`, "scrollTo ", ["scroll", "list", "grid"]);
          const key = literal(action.key);
          const places = found.places.get(id);
          if (key !== null && knowIds && places !== undefined && places !== null && !places.has(key)) issues.push({ path: `${path}/key`, message: `scrollTo の key ${key} という id の子が、scroll ${id} のすぐ中に無い（何もしない）` });
          return;
        }
        case "swipeCard": {
          const id = literal(action.target);
          if (id !== null) target(id, `${path}/target`, "swipeCard ", ["swipeCards"]);
          return;
        }
      }
    },
  });
  return issues;
}
