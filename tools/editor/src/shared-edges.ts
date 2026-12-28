// 店の共通のコンポーネント（商品のカードなど）の中に書いた遷移を、使っている画面から出る矢印にする。React に触れない。
// 画面の JSON には行き先が無いので、画面だけを見る buildGraph は拾わない。拾わないと「商品一覧 → 商品」のような一番通る道が図から抜ける。
// 直すのは画面でなくコンポーネントなので、画面を消すときの付け替えや公開前の知らせ（buildGraph の結果）には混ぜず、見せる図にだけ足す。

import { scanNavigations, type BoardEdge, type BoardGraph, type BoardScreen, type Navigation } from "./screen-links.ts";
import { viewedComponent } from "./component-edit.ts";
import type { JsonObject } from "./json.ts";
import { parsePointer } from "./navigation.ts";
import { usedLibrary } from "./release-entrances.ts";

/** 画面が使っている共通のコンポーネントの中の、行き先の決まった遷移と、そのコンポーネントの名前。 */
export function sharedNavigations(screen: Pick<BoardScreen, "document">, library: JsonObject | null): Array<Navigation & { component: string }> {
  // 中身を直している間の写しは、画面の中身ではない。
  if (library === null || screen.document === null || viewedComponent(screen.document) !== null) return [];
  return scanNavigations(usedLibrary([screen.document], library)).navigations.flatMap((navigation) => {
    const component = parsePointer(navigation.path)?.[1];
    return component === undefined ? [] : [{ ...navigation, component }];
  });
}

/** 共通のコンポーネントから出る矢印を足した図。画面に直に書いた同じ矢印（同じ行き先・同じ出し方）があれば、そちらを残す。 */
export function withSharedEdges(graph: BoardGraph, screens: readonly BoardScreen[], library: JsonObject | null): BoardGraph {
  const names = new Set(screens.map((screen) => screen.name));
  const known = new Set(graph.edges.map((edge) => edge.id));
  const added = new Map<string, BoardEdge & { shared: string[] }>();
  for (const screen of screens) {
    for (const { route, presentation, component } of sharedNavigations(screen, library)) {
      const id = `${screen.name} ${route} ${presentation}`;
      if (!names.has(route) || route === screen.name || known.has(id)) continue;
      const found = added.get(id);
      if (found === undefined) added.set(id, { id, source: screen.name, target: route, presentation, count: 1, shared: [component] });
      else if (!found.shared.includes(component)) found.shared.push(component);
    }
  }
  return added.size === 0 ? graph : { ...graph, edges: [...graph.edges, ...added.values()] };
}
