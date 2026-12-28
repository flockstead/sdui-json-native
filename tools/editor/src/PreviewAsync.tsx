// async の簡易表示。
import { type CSSProperties, type HTMLAttributes, type ReactElement, useContext } from "react";
import { layoutShape } from "./components.ts";
import { isObject, type JsonObject } from "./json.ts";
import { ComponentsContext, PictureContext, ScopeContext, SelectionContext, UnboundedContext } from "./preview-context.ts";
import { type Axis, grow, propsOf, sizedBySlot, slotFrame } from "./preview-layout.tsx";
import { placeholder } from "./preview-style.ts";
import type { Draw } from "./PreviewCollection.tsx";
import { asyncSlotOf } from "./sample-data.ts";
import { type Path, stepInto } from "./tree.ts";

/** async の出し分け（13 節）。キャンバスでどれを描くか。 */
const ASYNC_SLOTS = [["content", "取得後"], ["loading", "読み込み中"], ["error", "失敗"]] as const;

/**
 * async。取得した後の見た目（content）を描き、取得したデータの所であることを点線の枠で示す。
 * 編集できる画面では、右の欄（async を選んだとき）の切り替えで読み込み中・失敗の見た目も描ける（中の部品を選んでいれば、その見た目を
 * 描く）。キャンバスの上には切り替え・札を置かない（中身に重なって邪魔なため）。
 */
export function Async({ node, draw, path, axis, style, editing, ...rest }: { node: JsonObject; draw: Draw; path: Path; axis: Axis; style: CSSProperties; editing: boolean } & HTMLAttributes<HTMLDivElement>): ReactElement {
  const selection = useContext(SelectionContext);
  const selected = selection?.selected ?? null;
  // 選んでいる部品が loading・error の中なら、その見た目を描く（レイヤーから選んだときに見えるように）。
  const inside = stepInto(selected, path);
  const insideSlot = ASYNC_SLOTS.find(([slot]) => slot === inside?.slot)?.[0];
  const source = typeof node.source === "string" ? node.source : "…";
  // 取得の様子（絵の道具が渡した読み込み中・失敗。エディタではいつも success）が中身以外なら、そのスロットを描く（14.2 節）。
  const scope = useContext(ScopeContext);
  const components = useContext(ComponentsContext);
  const known = isObject(scope.data) ? scope.data[source] : undefined;
  const phase = isObject(known) ? asyncSlotOf(known) : "content";
  // 右の欄で選んだ見せ方は画面の data に重ねてあるので、phase がそのまま選んだスロットになる。
  const slot = insideSlot ?? phase;
  // 枠を持たない async は、描いているスロットの中身を親の並びに直接置いたものとして大きさを決める（14.2 節）。
  const through = sizedBySlot(layoutShape(node, components.table, components.library, scope), slot);
  const unbounded = useContext(UnboundedContext);
  const frame = through === null ? {} : slotFrame(through, axis, unbounded);
  const picture = useContext(PictureContext);
  if (picture) {
    return (
      <div {...rest} style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "stretch", minWidth: 0, ...grow(axis, propsOf(node)), ...style, ...frame }}>
        {node[slot] !== undefined && node[slot] !== null ? draw(node[slot], { slot }, axis) : null}
      </div>
    );
  }
  return (
    // Node が付ける選ぶ印・押す・つかむ（data-path・onClick・draggable など）は、外の div に渡す。選ぶ印が無いときは点線の枠。
    <div
      {...rest}
      style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "stretch", minWidth: 0, ...grow(axis, propsOf(node)), ...style, ...frame, outline: style.outline ?? "1px dashed rgba(43,108,255,.45)", outlineOffset: style.outlineOffset ?? -1 }}
    >
      {node[slot] !== undefined && node[slot] !== null ? (
        draw(node[slot], { slot }, axis)
      ) : editing ? (
        <div data-slot={slot} data-parent={JSON.stringify(path)} style={{ ...placeholder, minHeight: 40, paddingTop: 28 }}>
          {slot === "content" ? "取得した後に出す部品をここへ置く" : "空（アプリの既定の見た目）。部品を置くと変えられる"}
        </div>
      ) : null}
    </div>
  );
}
