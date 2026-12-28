// HTML の取り込み（html-import.ts）の Mapper の、流れから外した子（absolute・fixed）を枠の上に重ねる部分。
// 箱を写す本体は html-import.ts の Mapper が、この層を継いで持つ。React にも DOM にも触れない。
import { convert } from "./layout-convert.ts";
import type { FigmaNode } from "./layout-tree.ts";
import type { JsonObject } from "./json.ts";
import { anchorOf } from "./html-style.ts";
import { FIGMA_ONLY } from "./html-tables.ts";
import { shareRow, stretchedPanel, stretchedRow, textSide } from "./html-stretch.ts";
import { clips, emptyLayer } from "./html-geometry.ts";
import { FrameMapper } from "./html-frame-mapper.ts";
import { applyLimits } from "./html-limits.ts";
import { flowLayerZ, insertByZ, zIndexOf } from "./html-z-order.ts";
import { insideEdges } from "./html-edges.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 長さの上限（schema/sdui.schema.json の lengthValue の maximum）。 */
const MAX_LENGTH = 10000;

/** 近い辺に寄せた置き方を、上の辺からの距離で置き直す（横の寄せ方はそのまま）。 */
function fromTop(anchor: ReturnType<typeof anchorOf>, top: number): ReturnType<typeof anchorOf> {
  const horizontal = anchor.alignment.endsWith("Start") || anchor.alignment === "start" ? "Start" : anchor.alignment.endsWith("End") || anchor.alignment === "end" ? "End" : "";
  const padding: JsonObject = { ...anchor.padding };
  delete padding.bottom;
  delete padding.top;
  if (Math.round(top) > 0) padding.top = Math.round(top);
  return { ...anchor, alignment: horizontal === "" ? "top" : `top${horizontal}`, padding };
}

/** 文字より広い箱に左（右）揃えで描いた文字は、近い辺でなく揃えの側の辺に寄せる（html-stretch.ts の textSide。縦の寄せ方はそのまま）。 */
function sideOfText(anchor: ReturnType<typeof anchorOf>, box: SnapshotBox, node: FigmaNode, area: SnapshotBox): ReturnType<typeof anchorOf> {
  const side = textSide(box, node);
  if (side === null) return anchor;
  const vertical = anchor.alignment.startsWith("top") ? "top" : anchor.alignment.startsWith("bottom") ? "bottom" : "";
  const padding: JsonObject = { ...anchor.padding };
  delete padding.start;
  delete padding.end;
  const gap = side === "start" ? box.x - area.x : area.x + area.width - (box.x + box.width);
  if (Math.round(gap) > 0) padding[side] = Math.round(gap);
  const word = side === "start" ? "Start" : "End";
  return { ...anchor, alignment: vertical === "" ? side : `${vertical}${word}`, padding };
}

/** `offset` に書ける大きさの上限（仕様 12 節）。 */
const MAX_OFFSET = 1000;

/**
 * 寄せた辺の外へはみ出した分の offset（角に掛けた数字の丸・線の上の「おすすめ」・縦の札）。はみ出していなければ null。
 * 余白は負に書けないので、辺にぴったり寄せてから外へずらす。`offset` に書ける大きさを超えるものは、枠の中に収める。
 */
function spillOf(box: SnapshotBox, area: SnapshotBox, alignment: string): JsonObject | null {
  const word = alignment.toLowerCase();
  const x = word.endsWith("start") ? Math.min(0, box.x - area.x) : word.endsWith("end") ? Math.max(0, box.x + box.width - area.x - area.width) : 0;
  const y = word.startsWith("top") ? Math.min(0, box.y - area.y) : word.startsWith("bottom") ? Math.max(0, box.y + box.height - area.y - area.height) : 0;
  const offset: JsonObject = { ...(Math.round(x) === 0 ? {} : { x: Math.round(x) }), ...(Math.round(y) === 0 ? {} : { y: Math.round(y) }) };
  return Object.keys(offset).length > 0 && Math.max(Math.abs(x), Math.abs(y)) <= MAX_OFFSET ? offset : null;
}

/** 枠に重ねる要素。 */
interface OverlayItem {
  box: SnapshotBox;
  node: FigmaNode;
  path: string[];
  /** 流れの子より前に書いたか。 */
  first?: boolean;
  /** 枠の地の画像から作った層か（位置決めの警告を出さない）。 */
  quiet?: boolean;
}

/** 重ねた後の stack の大きさ。 */
interface OverlaySize {
  height: number | "fill";
  width?: "fill";
}

/** 重ねる層を付ける、枠の縦の辺。 */
type Edge = "top" | "center" | "bottom";

const edgeOf = (alignment: string): Edge => (alignment.startsWith("top") ? "top" : alignment.startsWith("bottom") ? "bottom" : "center");

/** 枠の高さいっぱいに重ねた層か（敷いた写真・黒の幕）。高さを決めないと、中身なりに縮む。 */
const coversHeight = (item: OverlayItem, area: SnapshotBox): boolean => item.box.height >= area.height * 0.9;

/** 層を枠の下・真ん中に付けてよい枠の高さの上限（およそ 1 画面）。ページ全体に重ねた層は、中身が伸びると下からの距離では大きくずれる。 */
const MAX_EDGE_HEIGHT = 1000;

/** 重ねる層がみな付く縦の辺（枠いっぱいの層は数えない）。まちまちなもの・とても高い枠は上。 */
function sharedEdge(items: readonly OverlayItem[], area: SnapshotBox): Edge {
  if (area.height > MAX_EDGE_HEIGHT) return "top";
  const edges = new Set(items.filter((item) => !coversHeight(item, area)).map((item) => edgeOf(anchorOf(item.box, area).alignment)));
  return edges.size === 1 ? [...edges][0]! : "top";
}

/** 中身が画像だけの箱か（画像 1 枚と、それを包むリンク・枠）。 */
const photoOnly = (box: SnapshotBox | undefined): boolean => box !== undefined && (box.tag === "img" || (box.kind !== "text" && box.children.length === 1 && photoOnly(box.children[0])));

/** 層 `layer` を写真 `photo` に掛けた札とみなすか（写真より大きくなく、真ん中が写真の中にある。角から少しはみ出した順位の丸も入る）。 */
function onPhoto(layer: SnapshotBox, photo: SnapshotBox): boolean {
  const [x, y] = [layer.x + layer.width / 2 - photo.x, layer.y + layer.height / 2 - photo.y];
  return layer.width <= photo.width && layer.height <= photo.height && x >= 0 && x <= photo.width && y >= 0 && y <= photo.height;
}

export class OverlayMapper extends FrameMapper {
  /** 中身なりの幅の枠に重ねた層を足した stack の、流れの子（外で幅いっぱいにされたら、一緒に幅いっぱいにする）。 */
  private readonly hugFlows = new WeakSet<object>();

  /** 箱 `box` の枠に層を重ねる。上・下の辺だけの線がある枠は、線の内側に重ねる（html-edges.ts）。 */
  protected overlayOn(frame: FigmaNode, box: SnapshotBox, items: OverlayItem[]): void {
    const edges = this.edges.get(frame);
    const area = edges === undefined ? box : insideEdges(box, edges);
    this.overlay(frame, area, items, { height: area.height });
  }

  /**
   * 写真 1 枚と文字を並べたカードの、写真に掛けた層（割引の札・順位・ハート）を写真の上に重ね、残りの層を返す。
   * カード全体に重ねると、エディタで写真と文字の列だけを写したときに、写しが元の真上に重なって見えない。
   */
  protected overlayPhoto(kids: readonly FigmaNode[], items: OverlayItem[]): OverlayItem[] {
    // カードを包むだけの枠（li の中のリンク）は、中へ入る。
    let row = kids;
    while (row.length === 1) row = row[0]!.children ?? [];
    const photos = row.filter((node) => photoOnly(this.sources.get(node)));
    // 写真が何枚も並ぶ帯では、どの写真の札か決められない（左右に送る矢印など）。
    if (row.length < 2 || photos.length !== 1) return items;
    const photo = this.sources.get(photos[0]!)!;
    const on = (item: OverlayItem) => item.quiet !== true && item.box.style.position === "absolute" && zIndexOf(item.box) >= 0 && onPhoto(item.box, photo) && !coversHeight(item, photo);
    const own = items.filter(on);
    // 札は写真の子ではないので、写真の枠のはみ出しの切り取りは札に効かない。
    if (own.length > 0) this.overlayOn(photos[0]!, { ...photo, style: { ...photo.style, "overflow-x": "visible", "overflow-y": "visible" } }, own);
    return items.filter((item) => !own.includes(item));
  }

  /**
   * 流れから外した子を、枠の上に重ねる（変換した後の枠を stack で包む）。子はそれぞれ別に変換し、
   * 近い辺（中央なら中央）に alignment で寄せ、辺からの距離を余白にする。層がみな同じ縦の辺に付くなら枠の揃えで置き、
   * まちまちなら、上以外の層の高さを描いたときの高さに決めて、その中で寄せる。
   */
  protected overlay(frame: FigmaNode, area: SnapshotBox, items: OverlayItem[], size: OverlaySize): void {
    const layers: JsonObject[] = [];
    const back: JsonObject[] = [];
    /** 後ろに敷いた層に absolute の子があるか（枠の地の画像から作った層は枠の地の一部なので数えない）。 */
    let behindChild = false;
    let behindPhoto = false;
    const backZ: number[] = [];
    // 手前の層も z-index の小さい順に重ねる（同じなら書いた順）。CSS は位置指定の兄弟を z-index の順に描くので、先に書いた z-index 100 の文字の層が、
    // 後に書いた z-index 1 の背景の動画の層に覆われないようにする。
    const frontZ: number[] = [];
    // 流れの子がみな z-index を持つ位置指定の箱なら、それより小さい z-index の層は流れの子の後ろに敷く（html-z-order.ts）。
    const flowZ = flowLayerZ(area);
    const edge = sharedEdge(items, area);
    for (const item of items) {
      // 後ろに敷く層：z-index が負のもの、または流れの子より前に書いた、枠を覆う z-index 0 以下の層（ヒーローの背景の動画・画像など）。
      const z = zIndexOf(item.box);
      const covers = item.box.width >= area.width * 0.9 && item.box.height >= area.height * 0.9;
      const behind = z < 0 || (item.first === true && covers && !(z > 0)) || (flowZ !== null && z < flowZ);
      const layer = this.layer(item, area, size, edge);
      if (layer === null) continue;
      if (behind) insertByZ(back, backZ, layer, z);
      // fixed の層はページのどこからでも集めるので、自分の z-index は祖先の重ねの中だけの順のことがある。書いた順のままにする。
      else insertByZ(layers, frontZ, layer, item.box.style.position === "fixed" ? 0 : z);
      if (behind && item.quiet !== true) behindChild = true;
      if (behind && item.quiet === true) behindPhoto = true;
    }
    this.later(frame, (whole) => {
      // 画面のいちばん外はスクロールなので、absolute はスクロールの中身に重ねる（一緒にスクロールする）。fixed はスクロールの外。
      const children = whole.children;
      const out = whole.type === "scroll" && size.height !== "fill" && Array.isArray(children) && children[0] !== null && typeof children[0] === "object" ? (children[0] as Record<string, unknown>) : whole;
      const flow = wrapInStack(out, area, size, back, layers, behindChild && !behindPhoto, edge);
      if ((out.props as JsonObject | undefined)?.width === undefined) this.hugFlows.add(flow);
    });
  }

  /** 重ねる要素 1 つを変換し、枠いっぱいの stack の中で近い辺に寄せた層にする。取り込めないもの・中身の無いものは null。 */
  private layer(item: OverlayItem, area: SnapshotBox, size: OverlaySize, edge: Edge): JsonObject | null {
    // 長さの上限（スキーマの 10000）より高い枠（ページ全体の包みなど）は、層の高さを書けないので、上の辺からの距離で置き、層は中身なりの高さにする
    // （包む stack の既定の揃えは topStart なので、層は枠の上の辺から並ぶ）。
    const tall = typeof size.height === "number" && size.height > MAX_LENGTH;
    const anchor = sideOfText(tall ? fromTop(anchorOf(item.box, area), item.box.y - area.y) : anchorOf(item.box, area), item.box, item.node, area);
    if (tall && item.box.y - area.y > MAX_LENGTH) {
      this.warn(item.path, `${item.box.style.position} の要素は、枠の上の辺から ${Math.round(item.box.y - area.y)} 下にあり、長さの上限（${MAX_LENGTH}）を超えるので取り込まなかった`);
      return null;
    }
    // 枠の寄せる辺（edge）に付く層は、高さを決めずに枠の揃えで置く（商品名が 2 行に伸びても、角の札・下の文字が辺に付いたままになる）。
    const loose = typeof size.height === "number" && edgeOf(anchor.alignment) === edge && !coversHeight(item, area) && item.node.layoutSizingVertical !== "FILL" && !(anchor.overflow && clips(area));
    const height = size.height === "fill" || loose ? "" : "。重ねた枠の高さは描いたときの高さに決めた（端末で中身が伸びるとずれる）";
    const placed = tall ? `枠が長さの上限（${MAX_LENGTH}）より高いので、上の辺からの距離で（${anchor.alignment}）重ねた（端末で上の中身が伸びるとずれる）` : `近い辺（${anchor.alignment}）に寄せて重ねた`;
    const spill = spillOf(item.box, area, anchor.alignment);
    if (item.quiet !== true) this.warn(item.path, `${item.box.style.position} の位置決めは、${placed}${!anchor.overflow ? "" : spill === null ? "（枠からはみ出した分は枠の中に収めた）" : "（枠からはみ出した分は offset でずらした）"}${tall ? "" : height}`);
    // fixed の箱の幅は、親でなく窓から決まる。幅の無い親の中に書いた札（画面の端のクーポン）は親いっぱいに見えるので、描いた幅に決める。
    if (item.box.style.position === "fixed" && item.node.layoutSizingHorizontal === "FILL" && item.box.width < area.width * 0.9) {
      item.node.layoutSizingHorizontal = "FIXED";
      item.node.width = item.box.width;
    }
    // 左右に張った横並び（2 つ並べたボタンの行）は、層いっぱいにして左右の空きを余白にする（html-stretch.ts）。
    const row = stretchedRow(item.box, item.node, area);
    if (row !== null) shareRow(item.node);
    // 両端へ配る横並びを持つ板（浮かせたヘッダーの帯）も、同じく層いっぱいにして左右の空きを余白にする。
    const inset = row ?? stretchedPanel(item.box, item.node, area);
    if (inset !== null) item.node.layoutSizingHorizontal = "FILL";
    applyLimits(item.node, this.limits);
    const converted = convert(item.node, { screen: false, decorate: this.decorate });
    if (emptyLayer(converted.document.body)) return null;
    // 重ねた要素のいちばん外が幅いっぱい（幅 100% の包み）なら、重ねる層（幅いっぱいの stack）いっぱいにする。単独で変換すると親が無いので
    // Fill を落とし、中身なりの枠の中で幅いっぱいの子（背景の動画・画像）が幅 0 になって消える。
    // Figma の変換の型（schema/types の生成物）は interface なので JsonObject に入らない。中身は JSON そのもの。
    const body = converted.document.body as unknown as JsonObject | null;
    const filled = body !== null && typeof body === "object" ? this.fillLayer(body, item, spill) : new Set<string>();
    for (const w of converted.warnings) {
      if (FIGMA_ONLY.some((head) => w.message.startsWith(head))) continue;
      if (w.path === item.node.name && [...filled].some((key) => w.message === `親の Auto Layout の外なので、${key} の Fill は書き出さなかった`)) continue;
      this.warnings.push({ path: [...item.path.slice(0, -1), w.path].join(" / "), message: w.message });
    }
    const props: JsonObject = tall || loose ? { width: "fill", alignment: anchor.alignment } : { width: "fill", height: size.height, alignment: anchor.alignment };
    const padding: JsonObject = inset !== null && inset > 0 ? { ...anchor.padding, start: inset, end: inset } : anchor.padding;
    if (Object.keys(padding).length > 0) props.padding = padding;
    if (spill !== null && clips(area)) props.cornerRadius = 0; // 角丸 0 でも枠で切り抜く（斜めに掛けた角のリボン）
    // Figma の変換の型（schema/types の生成物）は interface なので JsonObject に入らない。中身は JSON そのもの。
    return { type: "stack", props, children: [converted.document.body as unknown as JsonObject] };
  }

  /** 層の中身 [body] に、単独で変換して落ちた幅・高さと、枠の外へのずれ [spill] を書く。書いた大きさの種類を返す（描いた幅に決めたら drawn）。 */
  private fillLayer(body: JsonObject, item: OverlayItem, spill: JsonObject | null): Set<string> {
    const filled = new Set<string>();
    const bodyProps = { ...((body.props ?? {}) as JsonObject) };
    if (item.node.layoutSizingHorizontal === "FILL" && bodyProps.width === undefined) {
      bodyProps.width = "fill";
      filled.add("width");
    }
    if (item.node.layoutSizingVertical === "FILL" && bodyProps.height === undefined) {
      bodyProps.height = "fill";
      filled.add("height");
    }
    // 中身なりの幅の層の中に幅いっぱいの子があると、子の幅が決まらず端末・プレビューで余白だけの幅に潰れる（丸いボタンを置いた包みの中の
    // 幅いっぱいの枠）。absolute の箱の幅は描いたときに決まっているので、その幅に決める。
    if (bodyProps.width === undefined && item.node.layoutSizingHorizontal === "HUG" && Array.isArray(body.children) && body.children.some((c) => c !== null && typeof c === "object" && ((c as JsonObject).props as JsonObject | undefined)?.width === "fill")) {
      bodyProps.width = Math.round(item.box.width * 100) / 100;
      filled.add("drawn");
    }
    if (spill !== null) bodyProps.offset = spill;
    if (filled.size > 0 || spill !== null) body.props = bodyProps;
    if (filled.has("width")) this.fillOverlayFlow(body);
    return filled;
  }

  /** 中身なりの幅で重ねた枠（`overlay`）を、外で幅いっぱいにしたとき、流れの子と重ねる層も幅いっぱいにする（枠の幅の中で真ん中に置いた文字などが左に寄らないように）。 */
  protected fillOverlayFlow(stack: JsonObject): void {
    if (stack.type !== "stack" || !Array.isArray(stack.children)) return;
    const flow = stack.children.find((c) => c !== null && typeof c === "object" && this.hugFlows.has(c as object)) as JsonObject | undefined;
    if (flow === undefined) return;
    for (const child of stack.children) {
      if (child === null || typeof child !== "object") continue;
      const c = child as JsonObject;
      const props = { ...((c.props ?? {}) as JsonObject) };
      if (c === flow ? props.width === undefined : typeof props.width === "number") props.width = "fill";
      c.props = props;
    }
  }
}

/**
 * 枠 [out] を、後ろの層 [back]・流れの中身・手前の層 [layers] を重ねた stack に書き替え、流れの中身（元の枠）を返す。
 * [backgroundBelow] なら、枠の地を後ろの層のさらに下（stack）に描く。高さを決めない層は [edge] の辺に付ける。
 */
function wrapInStack(out: Record<string, unknown>, area: SnapshotBox, size: OverlaySize, back: JsonObject[], layers: JsonObject[], backgroundBelow: boolean, edge: Edge): Record<string, unknown> {
  const flow: Record<string, unknown> = { ...out };
  for (const key of Object.keys(out)) delete out[key];
  const flowProps = { ...(flow.props as JsonObject | undefined) };
  const stackProps: JsonObject = {};
  // 大きさは包む stack に移し、中の枠は stack いっぱいにする。出す条件も stack に移す。
  if (size.width === "fill" || flowProps.width !== undefined) {
    stackProps.width = size.width ?? flowProps.width ?? null;
    flowProps.width = "fill";
    // 幅の上限・残りを分ける比も包む stack に移す（中の枠に残すと、重ねる層だけが上限を越えて広がり、比は効かない）。
    for (const key of ["maxWidth", "weight"]) {
      if (flowProps[key] === undefined) continue;
      stackProps[key] = flowProps[key]!;
      delete flowProps[key];
    }
  } else {
    // 幅が中身なりの枠では、重ねる層を枠の幅に決める（fill だと外の stack が親いっぱいに広がる）。
    for (const layer of [...back, ...layers]) (layer.props as JsonObject).width = Math.round(area.width * 100) / 100;
  }
  if (size.height === "fill") {
    stackProps.height = "fill";
    flowProps.height = "fill";
  }
  if (edge !== "top" && size.height !== "fill") stackProps.alignment = edge;
  // 透明さも包む stack に移す（中の枠だけ透明にすると、重ねた子（透明な吹き出しの閉じるボタン）だけが見えて残る）。
  if (flowProps.opacity !== undefined) {
    stackProps.opacity = flowProps.opacity;
    delete flowProps.opacity;
  }
  // 後ろに敷いた absolute の子があれば、枠の地は包む stack に移す（CSS では枠の地の上に absolute の子が描かれる。中の枠に
  // 残すと、地の色が後ろの層（ヒーローの動画・写真）を隠し、白い文字が白い地に乗る）。角丸は地の形なので stack にも写す。
  // 枠の地の画像から作った層（写真の上のグラデーションを枠の地に残す）は、地の重なりの順のままにする。
  if (backgroundBelow && flowProps.background !== undefined) {
    stackProps.background = flowProps.background;
    delete flowProps.background;
    if (flowProps.cornerRadius !== undefined) stackProps.cornerRadius = flowProps.cornerRadius;
  }
  // はみ出しを切る角丸の枠は、重ねた層も角丸で切る（写真を absolute で敷いた角丸のカード）。中の枠にも残し、枠線の形を保つ。
  if (clips(area) && flowProps.cornerRadius !== undefined) stackProps.cornerRadius = flowProps.cornerRadius;
  flow.props = flowProps;
  out.type = "stack";
  if (Object.keys(stackProps).length > 0) out.props = stackProps;
  if (flow.visible !== undefined) {
    out.visible = flow.visible;
    delete flow.visible;
  }
  out.children = [...back, flow, ...layers];
  return flow;
}
