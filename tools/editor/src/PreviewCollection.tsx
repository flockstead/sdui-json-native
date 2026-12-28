// 項目を並べる部品（list・grid・pager・swipeCards と、row・column・stack の繰り返し）の簡易表示。
import { type CSSProperties, type ReactElement, type ReactNode, useContext, useState } from "react";
import { revealItem } from "./dom-refs.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { PagerDots } from "./PagerDots.tsx";
import { gridColumns } from "./preview-columns.ts";
import { GhostContext, ScopeContext, SelectionContext, UnboundedContext } from "./preview-context.ts";
import { type Axis, childUnbounded, grow } from "./preview-layout.tsx";
import { changedItem } from "./preview-repeat.ts";
import { sectionStarts } from "./preview-sections.ts";
import { color } from "./preview-paint.ts";
import { collectionCellStyle, type PartAttributes, px } from "./preview-style.ts";
import { BottomAnchoredList, ScrollPort } from "./PreviewChrome.tsx";
import { badge } from "./PreviewLeaves.tsx";
import { friendlyDataLabel, SAMPLE_ITEM } from "./sample-data.ts";
import { type Scope } from "./evaluate.ts";
import { readStatePath, resolve } from "./sample.ts";
import { type Path, type Step, stepInto } from "./tree.ts";

/** 子を、[path] に [step] を足した場所の部品として描く。 */
export type Draw = (child: Json | undefined, step: Step, axis?: Axis) => ReactNode;

/** list などで 2 つ目からの項目に並べる写しの数の上限（見本なので多くは描かない）。 */
const MAX_SAMPLE_ITEMS = 20;

/** 写しの何段目から、中の list・grid を 1 項目だけ描くか。 */
const GHOST_DEPTH_SINGLE = 2;

/** row・column・stack に並べる 1 つ。繰り返した項目には item・index を見せ、2 つ目からは押せない写しにする（並びの箱を増やさないように、枠は display: contents）。 */
export function ArrangedChild({ locals, copy, children }: { locals: JsonObject | null; copy: boolean; children: ReactNode }): ReactElement {
  const inner = useContext(ScopeContext);
  const ghost = useContext(GhostContext);
  if (locals === null) return <>{children}</>;
  const cell = <ScopeContext.Provider value={{ ...inner, ...locals }}>{children}</ScopeContext.Provider>;
  if (!copy) return cell;
  return (
    <SelectionContext.Provider value={null}>
      <GhostContext.Provider value={ghost + 1}>
        <div style={{ display: "contents", pointerEvents: "none" }}>{cell}</div>
      </GhostContext.Provider>
    </SelectionContext.Provider>
  );
}

/**
 * items が配列の list・grid・pager。項目ごとに template を item・index で描く（14.1・14.3 節）。
 * 1 つ目の項目だけが選べる・置ける本物の template で、2 つ目からは押せない写し（パスが同じなので選ぶ印が重ならないように）。
 * 項目が無ければ empty を描く。pager は今のページ（点を押したらそのページ、無ければ bind の値、それも無ければ 0）だけを描き、点を重ねる。
 */
export function Collection({ node, path, props, items: all, pending = null, draw, axis, style, scope, ...rest }: { node: JsonObject; path: Path; props: JsonObject; items: Json[]; pending?: string | null; draw: Draw; axis: Axis; style: CSSProperties; scope: Scope } & PartAttributes): ReactElement {
  const unboundedWidth = childUnbounded(node, useContext(UnboundedContext), axis).horizontal;
  const ghost = useContext(GhostContext);
  const selection = useContext(SelectionContext);
  const editing = selection !== null;
  // 0 件のときに出すものの中を選んでいる間は、0 件の見た目を描く（隠れたままでは直せない）。
  const items = stepInto(selection?.selected ?? null, path)?.slot === "empty" ? [] : all;
  // 見せる件（JSON には書かない）。ページ送りの点を押したページか、右の欄で直した件。
  const [turned, setTurned] = useState<number | null>(null);
  // 右の欄で写真・文字を直した・足した件が、隠れたページや一覧の端の外なら見せる。
  const [seen, setSeen] = useState(all);
  if (seen !== all) {
    setSeen(all);
    const changed = editing ? changedItem(seen, all) : null;
    if (changed !== null) setTurned(changed);
  }
  // 項目の中は、このノードの data も見える範囲（Node が ScopeContext で渡す）。items・bind は外側の範囲（scope）で読む。
  const inner = useContext(ScopeContext);
  const gap = px(props.spacing) ?? 0;
  // 取得したデータの項目を、見本の項目で並べているときの札（写しの中では、同じ札をくり返さない）。1 件ずつ見せるものは、左上の文字を隠さないように右上。
  const corner = node.type === "pager" || node.type === "swipeCards" ? { ...badge, left: undefined, right: 6 } : badge;
  const mark = pending !== null && ghost === 0 && <span style={corner} title={`アプリで表示するときに「${friendlyDataLabel(pending)}」を並べる`}>{`${friendlyDataLabel(pending)}（見本）`}</span>;
  const horizontal = node.type === "list" && props.axis === "horizontal";
  const frame: CSSProperties = { overflow: "hidden", position: "relative", ...grow(axis, props), ...style };
  // 横の list の項目は縮めない（はみ出した分は枠で切り、横に送る）。
  const cellStyle = collectionCellStyle(String(node.type), horizontal);
  const item = (index: number, copy: boolean, label: ReactNode = null) => {
    const cell = (
      <ScopeContext.Provider value={{ ...inner, item: items[index] ?? null, index, [SAMPLE_ITEM]: pending !== null }}>
        {draw(node.template, { slot: "template" })}
      </ScopeContext.Provider>
    );
    return copy ? (
      <SelectionContext.Provider key={index} value={null}>
        <GhostContext.Provider value={ghost + 1}>
          <div ref={index === turned ? revealItem : undefined} data-item-index={index} data-item-copy="" style={{ pointerEvents: "none", position: "relative", ...cellStyle }}>{cell}{label}</div>
        </GhostContext.Provider>
      </SelectionContext.Provider>
    ) : (
      <div key={index} ref={index === turned ? revealItem : undefined} data-item-index={index} style={{ position: "relative", ...cellStyle }}>
        {cell}
        {label}
      </div>
    );
  };
  // 頭と末尾（14.1 節）。項目の一時スコープは持たず、並びの外と同じスコープで描く。grid では全部の列にまたがる。
  const edge = (slot: "header" | "footer") =>
    node[slot] === undefined ? null : (
      <div key={slot} style={node.type === "grid" ? { gridColumn: "1 / -1" } : cellStyle}>
        {draw(node[slot], { slot })}
      </div>
    );
  if (items.length === 0) {
    // 項目が無いときは empty の上に header、下に footer（14.1 節）。
    return (
      <ScrollPort horizontal={false} {...rest} style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap, ...frame }}>
        {edge("header")}
        {draw(node.empty, { slot: "empty" })}
        {edge("footer")}
      </ScrollPort>
    );
  }
  if (node.type === "swipeCards") {
    // いちばん上のカード（bind の値。無ければ 0）と、その下に重なる 2 枚目の縁だけを描く。払い終えていれば empty（14.4 節）。
    const bound = props.bind === undefined ? null : readStatePath(scope.state, resolve(props.bind, scope));
    const top = typeof bound === "number" && Number.isInteger(bound) ? Math.min(Math.max(bound, 0), items.length) : 0;
    if (top >= items.length) {
      return (
        <div {...rest} style={frame}>
          {draw(node.empty, { slot: "empty" })}
        </div>
      );
    }
    return (
      <div {...rest} style={frame}>
        {top + 1 < items.length && <div style={{ position: "absolute", inset: 0, transform: "translateY(12px) scale(0.95)", borderRadius: 16, background: "rgba(127,127,127,.25)", pointerEvents: "none" }} />}
        <div style={{ position: "relative", height: "100%" }}>{item(top, false)}</div>
        {mark}
      </div>
    );
  }
  if (node.type === "pager") {
    const bound = props.bind === undefined ? null : readStatePath(scope.state, resolve(props.bind, scope));
    const wanted = turned ?? (typeof bound === "number" && Number.isInteger(bound) ? bound : 0);
    const page = Math.min(Math.max(wanted, 0), items.length - 1);
    return (
      <div {...rest} style={frame}>
        {item(page, false)}
        {mark}
        {(props.showsIndicators ?? props.showsIndicator) !== false && items.length > 1 && (
          <PagerDots count={Math.min(items.length, MAX_SAMPLE_ITEMS)} page={page} active={color(props.indicatorActiveColor) ?? "#5F6368"} idle={color(props.indicatorColor) ?? "#C8C8C8"} onTurn={editing ? setTurned : null} />
        )}
      </div>
    );
  }
  // 選べる本物は、template が見える最初の項目（visible が item で決まり、1 つ目で隠れるときも選べるように）。写しの 2 段目からの中では 1 項目だけ。
  const template = node.template;
  const visibleAt = (i: number) => {
    if (!isObject(template) || template.visible === undefined || pending !== null) return true;
    const v = resolve(template.visible, { ...inner, item: items[i] ?? null, index: i });
    return v !== null && v !== false;
  };
  const limit = Math.min(items.length, ghost >= GHOST_DEPTH_SINGLE ? 1 : MAX_SAMPLE_ITEMS);
  let real = 0;
  while (real < limit - 1 && !visibleAt(real)) real++;
  // 縦の list の見出し（section・sectionHeader）は、かたまりの先頭の項目の item・index で描く。選べる本物は最初の見出しだけ。
  const starts = node.type === "list" && !horizontal && node.sectionHeader !== undefined ? sectionStarts(items.slice(0, limit), props.section) : null;
  const heading = (index: number) => {
    const cell = (
      <ScopeContext.Provider value={{ ...inner, item: items[index] ?? null, index, [SAMPLE_ITEM]: pending !== null }}>
        {draw(node.sectionHeader, { slot: "sectionHeader" })}
      </ScopeContext.Provider>
    );
    return index === 0 ? (
      <div key={`h${index}`} style={cellStyle}>
        {cell}
      </div>
    ) : (
      <SelectionContext.Provider key={`h${index}`} value={null}>
        <GhostContext.Provider value={ghost + 1}>
          <div style={{ pointerEvents: "none", ...cellStyle }}>{cell}</div>
        </GhostContext.Provider>
      </SelectionContext.Provider>
    );
  };
  // 札は 2 つ目の項目に付ける（直せる頭の文字と 1 つ目の項目を隠さない）。
  const labeled = Math.min(1, limit - 1);
  const shown = [edge("header"), ...Array.from({ length: limit }, (_, i) => [starts?.has(i) ? heading(i) : null, item(i, i !== real, i === labeled && mark)]).flat(), edge("footer")];
  // 自分でスクロールする縦の list・grid の印。MCP の絵の道具が pages で送る。描かなかった項目の数も添える。
  const scrolls = { "data-sdui-scroll": "vertical", "data-sdui-shown": String(limit), "data-sdui-more": String(items.length - limit) };
  if (node.type === "grid") {
    return (
      <ScrollPort horizontal={false} {...scrolls} {...rest} style={{ display: "grid", gridTemplateColumns: gridColumns(props, unboundedWidth), gap, alignContent: "start", alignItems: "start", ...frame }}>
        {shown}
      </ScrollPort>
    );
  }
  if (node.type === "list" && !horizontal && props.anchor === "bottom") {
    return (
      <BottomAnchoredList {...rest} gap={gap} frame={frame}>
        {shown}
      </BottomAnchoredList>
    );
  }
  return (
    <ScrollPort horizontal={horizontal} {...(horizontal ? {} : scrolls)} {...rest} style={{ display: "flex", flexDirection: horizontal ? "row" : "column", alignItems: horizontal ? "flex-start" : "stretch", gap, ...frame }}>
      {shown}
    </ScrollPort>
  );
}
