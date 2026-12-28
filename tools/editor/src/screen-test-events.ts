// ノードに書いてあっても描画では走らないイベントの判定（docs/spec/screen-tests.md の「走らないイベント」）。
// 画面のテストは手順の失敗にし、状態をたどる検査は手にしない。両実装の ScreenTestEvents と同じ。React に触れない。
import { shownInputValue } from "./explore-inputs.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { BUILT_IN, EVENT_TYPES } from "./release-events.ts";
import { parseStatePath } from "./screen-doc.ts";

const SUBMIT_LABELS: ReadonlySet<Json | undefined> = new Set(["done", "next", "send", "search", "go"]);
/** 行数の上限（コアの TextField.MAX_ROWS）。 */
const MAX_ROWS = 100;
/** 表の列の数の上限（コアの Table.MAX_COLUMNS）。 */
const MAX_COLUMNS = 12;
/** 地図のピン・表の行の数の上限（コアの Map.MAX_PINS・Table.MAX_ROWS）。 */
const MAX_PICKED = 500;
/** bind に書く操作の後に走るイベント（組み込みの部品だけ）。 */
const WRITING: ReadonlySet<string> = new Set(["onChange", "onSubmit", "onBlur", "onDismiss"]);

const rows = (value: Json | undefined): number => (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_ROWS ? value : 1);

/** type の部品で event が走りうるか（props を見ない）。組み込みでない部品は自分で走らせられる。 */
export function eventRuns(event: string, type: string): boolean {
  return !BUILT_IN.has(type) || EVENT_TYPES.get(event)?.includes(type) !== false;
}

/** 複数行の textField か（コアの TextField.isMultiline）。 */
const isMultiline = (props: JsonObject) => props.secure !== true && Math.max(rows(props.minRows), rows(props.maxRows)) > 1;

/** 確定キーが改行を入れずに onSubmit を実行する、複数行の textField か。 */
export const submitsOnReturn = (props: JsonObject): boolean => isMultiline(props) && SUBMIT_LABELS.has(props.submitLabel);

/** 行を指で並べ替えられる list か（コアの List.reorder。書く先が読めて、縦で、区切らない）。 */
function canReorder(props: JsonObject): boolean {
  const bind = isObject(props.reorder) ? props.reorder.bind : undefined;
  if (typeof bind !== "string" || parseStatePath(bind) === null || props.axis === "horizontal") return false;
  // section は要素の中のパスで、区切りの数に上限が無い（コアの JsonPath。書く先の bind は上限がある）。
  return typeof props.section !== "string" || props.section.split(".").includes("");
}

/** 押したもの（地図のピン・表の行）の item・index を読むイベントか。 */
const picksElement = (event: string): boolean => event === "onPinTap" || event === "onRowTap";

const within = (value: Json | undefined, limit: number): boolean => typeof value === "number" && value >= -limit && value <= limit;
/** 地図が描くピン（コアの map の pins と同じ読み方）。 */
const isPin = (pin: Json): boolean => isObject(pin) && within(pin.latitude, 90) && within(pin.longitude, 180);
/** 表が描く行（配列かオブジェクト）。 */
const isRow = (row: Json): boolean => Array.isArray(row) || isObject(row);

/**
 * 組み込みの地図のピン・表の行を押したときに読める item・index。item は pins・rows の中の番号で、undefined なら描いているもののうち番号がいちばん小さいもの。
 * その番号のピン・行を描いていなければ null。ほかの部品・イベントは空（item を書いていれば null）。
 */
export function pickedElement(event: string, type: string, props: JsonObject, item: Json | undefined): JsonObject | null {
  if (!picksElement(event) || (type !== "map" && type !== "table")) return item === undefined ? {} : null;
  // 列の無い表は行も描かない。
  const all = type === "map" ? props.pins : Array.isArray(props.columns) && props.columns.length > 0 ? props.rows : undefined;
  const list = Array.isArray(all) ? all.slice(0, MAX_PICKED) : [];
  const index = list.findIndex((element, i) => (type === "map" ? isPin(element) : isRow(element)) && (item === undefined || i === item));
  return index < 0 ? null : { item: list[index] as Json, index };
}

/** 評価した props の type の部品で、event が走らないか。 */
export function isSilentEvent(event: string, type: string, props: JsonObject): boolean {
  if (!eventRuns(event, type)) return true;
  if (!EVENT_TYPES.get(event)?.includes(type)) return false;
  if (type === "image" && (event === "onTap" || event === "onLongPress")) return props.zoomable === true;
  if ((type === "list" || type === "scroll") && event === "onRefresh") return props.axis === "horizontal";
  if (type === "list" && event === "onReorder") return !canReorder(props);
  // 書く先（bind）の読めない入力は使えず、panel は開かない。
  if (WRITING.has(event) && (typeof props.bind !== "string" || parseStatePath(props.bind) === null) && shownInputValue(type, props) === undefined) return true;
  if (type === "table" && event === "onChange") return !Array.isArray(props.columns) || !props.columns.slice(0, MAX_COLUMNS).some((column) => isObject(column) && column.sortable === true);
  // 複数行で submitLabel が無ければ、確定キーは改行を入れる（コアの TextField.returnInsertsNewline）。secure は 1 行。
  if (type === "textField" && event === "onSubmit") return isMultiline(props) && !SUBMIT_LABELS.has(props.submitLabel);
  return false;
}
