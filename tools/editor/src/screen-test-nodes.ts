// 画面のテスト（screen-test.ts）が id で指す先を引く。本文のノードと、ナビゲーションのバー（ボタンの id・検索欄の navigation.search）。両実装の ScreenTestNodes と同じ。

import type { Json } from "./json.ts";
import type { ActionList } from "./action-parse.ts";
import type { ScreenDocument, ScreenNode } from "./screen-doc.ts";
import type { Result } from "./result.ts";

const SEARCH = "navigation.search";
/** 部品の使う側の `id` と中の `id` をつなぐ文字。 */
const SCOPE = "/";
const MAX_DEPTH = 512;
/**
 * 無い id [target] に近い id を 3 つまで、辞書の順に返す。近いのは、`/` の前の頭（部品を使う側の id）と同じもの、最後の区切りが同じもの、
 * 大文字小文字を問わずコードポイントで 2 つ以内の書き換えで同じになるもの。Kotlin・Swift の実行器と同じ。
 */
export function nearIds(target: string, ids: readonly string[]): string[] {
  const parts = target.split(SCOPE);
  const head = parts[0] ?? target;
  const last = parts[parts.length - 1] ?? target;
  const lower = [...target.toLowerCase()];
  return [...new Set(ids)]
    .filter((id) => id !== target && (id === head || id.split(SCOPE).pop() === last || editDistance([...id.toLowerCase()], lower) <= 2))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, 3);
}

/** コードポイントの並びの編集の距離（3 以上は 3 で打ち切る）。 */
function editDistance(a: readonly string[], b: readonly string[]): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length] ?? 3;
}

const INDEXED = /^(.*?)((?:\[(?:0|[1-9][0-9]*)\])+)$/s;
export const MAX_INT = 2_147_483_647;

/** viaSlot は path の各ノードを親のどのスロットから辿ったか（子・ルートは null）。 */
type Found = { node: ScreenNode; location: string; path: ScreenNode[]; viaSlot: Array<string | null>; viaTemplate: boolean[]; templateDepth: number };
type BarTarget = { kind: "bar"; location: string; events: Record<string, ActionList>; bind: string[] | null; label: Json | undefined; shown: boolean };
export type NodeTarget = { kind: "node"; found: Found; indices: number[] };
export type Target = NodeTarget | BarTarget;
type Hit = Result<Target>;

export class ScreenTestNodeIndex {
  private readonly byId = new Map<string, Found | BarTarget | "duplicate">();

  constructor(doc: ScreenDocument) {
    this.visit(doc.body, "body", [], [null], [], 0);
    const nav = doc.navigation;
    if (nav !== null) {
      const shown = !nav.barHidden;
      for (const a of nav.actions) this.add(a.id, { kind: "bar", location: a.place, events: { onTap: a.onTap }, bind: null, label: a.label, shown });
      if (nav.search !== null) {
        const s = nav.search;
        this.add(SEARCH, { kind: "bar", location: SEARCH, events: { onChange: s.onChange, onSubmit: s.onSubmit, onCancel: s.onCancel }, bind: s.bind, label: undefined, shown });
      }
    }
  }

  private add(id: string, value: Found | BarTarget): void {
    this.byId.set(id, this.byId.has(id) ? "duplicate" : value);
  }

  /**
   * `uses` は自分を囲む部品の使う側（`componentArgs` を持つノード）の `id` を外側から順に（`id` の無い使う側は飛ばす）。
   * 部品の中のノードは、そのままの `id` と、`uses` と自分の `id` を `/` でつないだ名前の両方で引ける（同じ部品を 2 回使う画面のため）。
   */
  private visit(node: ScreenNode, location: string, ancestors: ScreenNode[], via: Array<string | null>, uses: string[], depth: number): void {
    if (depth > MAX_DEPTH) return;
    const path = [...ancestors, node];
    if (node.id !== null) {
      const viaTemplate = via.map((key) => key === "template");
      const found = { node, location, path, viaSlot: via, viaTemplate, templateDepth: viaTemplate.filter(Boolean).length };
      this.add(node.id, found);
      if (uses.length > 0) this.add([...uses, node.id].join(SCOPE), found);
    }
    const inner = node.componentArgs !== null && node.id !== null ? [...uses, node.id] : uses;
    node.children.forEach((child, i) => this.visit(child, `${location}.children.${i}`, path, [...via, null], inner, depth + 1));
    for (const [key, slot] of node.slots) this.visit(slot, `${location}.${key}`, path, [...via, key], inner, depth + 1);
  }

  /** 無い id の報告。近い id（部品を使う側の id・最後の区切りが同じ・綴りが 2 文字以内で違う）を 3 つまで添える。 */
  private missing(target: string, base: string = target): string {
    const near = nearIds(base, [...this.byId.keys()]);
    return `id が ${target} のものが無い${near.length > 0 ? `（近い id: ${near.join("・")}）` : ""}`;
  }

  find(target: string): Hit {
    const entry = this.byId.get(target);
    if (entry === "duplicate") return { ok: false, error: `id が ${target} のものが 2 つ以上ある` };
    if (entry !== undefined) {
      if ("kind" in entry) return { ok: true, value: entry };
      if (entry.templateDepth === 0) return { ok: true, value: { kind: "node", found: entry, indices: [] } };
      return { ok: false, error: `${target} は項目（template）の中にある。${target}${"[0]".repeat(entry.templateDepth)} のように項目の番号を付けて指す` };
    }
    const match = INDEXED.exec(target);
    if (match === null) return { ok: false, error: this.missing(target) };
    const base = match[1] as string;
    // 32 ビットの整数に収まらない番号は、どの items にも無い項目（出ていない）とみなす。
    const indices = [...(match[2] as string).matchAll(/\[([0-9]+)\]/g)].map((m) => {
      const n = Number(m[1]);
      return n > MAX_INT ? MAX_INT : n;
    });
    const hit = this.byId.get(base);
    if (hit === undefined) return { ok: false, error: this.missing(target, base) };
    if (hit === "duplicate") return { ok: false, error: `id が ${base} のものが 2 つ以上ある` };
    if ("kind" in hit || hit.templateDepth !== indices.length) {
      return { ok: false, error: `${base} を囲む項目は ${"kind" in hit ? 0 : hit.templateDepth} 段で、番号の数 ${indices.length} と合わない` };
    }
    return { ok: true, value: { kind: "node", found: hit, indices } };
  }
}
