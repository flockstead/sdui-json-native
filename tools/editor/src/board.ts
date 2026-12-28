// キャンバス（画面を並べて、画面どうしの遷移を矢印で見せる面）の、枠の置き場所と位置の保存。
// React・React Flow に触れない（Node のテストで確かめる）。

import { byUtf16, isObject } from "./json.ts";
import { pageOf, pagesOf } from "./pages.ts";
import { errorText } from "./result.ts";

/** 画面の枠の大きさ（スマホの幅）。見た目の正は実機なので、幅だけを合わせる。 */
export const FRAME_WIDTH = 390;
export const FRAME_HEIGHT = 844;
/** 枠どうしの間（名前の帯の分も含む）。 */
export const GAP_X = 160;
export const GAP_Y = 200;
/** どことも遷移でつながらない画面を、1 行に並べる数。 */
export const PER_ROW = 4;

export interface Point {
  x: number;
  y: number;
}

/** 並べるときに見る矢印（遷移の元と先）。 */
export interface FlowLink {
  source: string;
  target: string;
  /** まとめた遷移の数（根の順を決めるのに使う。無ければ 1）。 */
  count?: number;
}

/**
 * 位置が決まっていない画面を、遷移の流れに沿って並べる（Figma のフローのように）。位置が決まっている画面（`known`）はそのまま。
 * - 遷移でつながった画面は、入ってくる矢印の無い画面（無ければ出ていく矢印の一番多い画面）を一番上の段にして、
 *   行き先を下の段へ、枝分かれを右へ置く（初めの行き先は元と同じ横の位置）。段は元からの近さ（たどる数の最小）。
 *   同じ元の行き先は、元の画面の中で遷移が出てくる順。根は、たどれる画面の多い順・遷移の多い順・名前の順で左から。
 * - どこともつながらない画面は、その下に名前の順で 1 行 PER_ROW 個ずつ。
 * - 新しい画面は、決まっている画面の一番下より下の行から置く（重ならないように）。
 * 矢印は位置の決まっていない画面どうしの分だけ見る。
 */
export function layoutScreens(names: readonly string[], known: ReadonlyMap<string, Point> = new Map(), links: readonly FlowLink[] = []): Map<string, Point> {
  const result = new Map<string, Point>();
  let bottom = -Infinity;
  for (const name of names) {
    const point = known.get(name);
    if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
      result.set(name, { x: point.x, y: point.y });
      bottom = Math.max(bottom, point.y + FRAME_HEIGHT + GAP_Y);
    }
  }
  const top = bottom === -Infinity ? 0 : bottom;
  const rest = new Set(names.filter((name) => !result.has(name)));
  const out = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  const weight = new Map<string, number>();
  for (const { source, target, count } of links) {
    if (source === target || !rest.has(source) || !rest.has(target)) continue;
    weight.set(source, (weight.get(source) ?? 0) + (count ?? 1));
    const list = out.get(source) ?? [];
    if (list.includes(target)) continue;
    list.push(target);
    out.set(source, list);
    incoming.set(target, (incoming.get(target) ?? 0) + 1);
  }
  const linked = [...rest].filter((name) => out.has(name) || incoming.has(name)).sort(byUtf16);
  // 根から幅優先でたどり、初めて届いた元を親にする（列は親の右）。
  const children = new Map<string, string[]>();
  const column = new Map<string, number>();
  const roots: string[] = [];
  const reach = (root: string) => {
    roots.push(root);
    column.set(root, 0);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) {
      const name = queue[i] as string;
      for (const target of out.get(name) ?? []) {
        if (column.has(target)) continue;
        column.set(target, (column.get(name) ?? 0) + 1);
        children.set(name, [...(children.get(name) ?? []), target]);
        queue.push(target);
      }
    }
  };
  // 根は、たどれる画面の多い順（同じなら遷移の多い順、名前の順）。入口の画面が上に来るように。
  const reachable = (root: string) => {
    const seen = new Set([root]);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) for (const target of out.get(queue[i] as string) ?? []) {
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
    }
    return seen.size;
  };
  const starts = linked.filter((name) => !incoming.has(name)).map((name) => ({ name, size: reachable(name), weight: weight.get(name) ?? 0 }));
  starts.sort((a, b) => b.size - a.size || b.weight - a.weight || byUtf16(a.name, b.name));
  for (const { name } of starts) if (!column.has(name)) reach(name);
  // 輪だけでできたかたまり：出ていく矢印の一番多い画面（同じなら名前の順）を根にする。
  for (;;) {
    const left = linked.filter((name) => !column.has(name));
    if (left.length === 0) break;
    const root = left.reduce((best, name) => ((out.get(name)?.length ?? 0) > (out.get(best)?.length ?? 0) ? name : best));
    reach(root);
  }
  // 深さ優先で横の位置を割り当てる：葉ごとに 1 つ右へ、親は初めの子と同じ位置。段（縦）は元からの近さ。
  // 画面の枠は縦に長いので、枝分かれを横へ広げる（縦へ広げると、行き先の多い画面で縦に長い 1 列になる）。
  let slot = 0;
  let depth = 0;
  const place = (name: string) => {
    const level = column.get(name) ?? 0;
    depth = Math.max(depth, level + 1);
    result.set(name, { x: slot * (FRAME_WIDTH + GAP_X), y: top + level * (FRAME_HEIGHT + GAP_Y) });
    const kids = children.get(name) ?? [];
    if (kids.length === 0) slot += 1;
    for (const kid of kids) place(kid);
  };
  for (const root of roots) place(root);
  const alone = [...rest].filter((name) => !column.has(name)).sort(byUtf16);
  alone.forEach((name, i) => {
    result.set(name, {
      x: (i % PER_ROW) * (FRAME_WIDTH + GAP_X),
      y: top + (depth + Math.floor(i / PER_ROW)) * (FRAME_HEIGHT + GAP_Y),
    });
  });
  return result;
}

/** 画面をページ（pages.ts）ごとに、遷移の流れに沿って並べる（ほかのページの画面は隠れているので、重なってもよい）。 */
export function layoutPages(names: readonly string[], known: ReadonlyMap<string, Point>, links: readonly FlowLink[]): Map<string, Point> {
  return new Map(pagesOf(names).flatMap((page) => [...layoutScreens(page.screens, known, links)]));
}

/**
 * 今ある枠 [places] に、新しい画面 [fresh] を足すときの場所。1 枚だけなら同じページの枠の右に置く。
 * まとめて届いたら（埋め込みで親から画面が届いたときなど）か、保存した位置 [saved] があれば、流れに沿ってページごとに並べる。
 */
export function placeNew(places: ReadonlyMap<string, Point>, fresh: readonly string[], saved: ReadonlyMap<string, Point>, links: readonly FlowLink[]): Map<string, Point> {
  if (fresh.length > 1 || fresh.some((name) => saved.has(name))) {
    const layout = layoutPages([...places.keys(), ...fresh], new Map([...saved, ...places]), links);
    return new Map(fresh.map((name) => [name, layout.get(name) ?? { x: 0, y: 0 }]));
  }
  return new Map(
    fresh.map((name) => {
      const near = [...places].flatMap(([other, point]) => (pageOf(other) === pageOf(name) ? [point] : []));
      return [name, near.length === 0 ? { x: 0, y: 0 } : { x: Math.max(0, ...near.map(({ x }) => x + FRAME_WIDTH + GAP_X)), y: Math.min(...near.map(({ y }) => y)) }];
    }),
  );
}

/**
 * 保存済みの枠の位置（`{ positions: { name: { x, y } } }`）を読む。読めない行は飛ばす
 * （位置が無い画面は layoutScreens が並べるので、壊れた行で全部を捨てない）。
 */
export function parsePositions(value: unknown): Map<string, Point> {
  const result = new Map<string, Point>();
  const positions = isObject(value) ? value.positions : undefined;
  if (!isObject(positions)) return result;
  for (const [name, point] of Object.entries(positions)) {
    if (!isObject(point)) continue;
    const { x, y } = point;
    if (typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)) result.set(name, { x, y });
  }
  return result;
}

/** 動かした枠を、保存 API に渡す形にする（数でない位置は送らない）。 */
export function positionsBody(moved: ReadonlyArray<{ name: string; point: Point }>): Record<string, Point> {
  const body: Record<string, Point> = {};
  for (const { name, point } of moved) {
    if (Number.isFinite(point.x) && Number.isFinite(point.y)) {
      Object.defineProperty(body, name, { value: { x: point.x, y: point.y }, enumerable: true, writable: true, configurable: true });
    }
  }
  return body;
}

/**
 * 枠を動かしたときに保存する位置。動かした枠と、まだ位置が保存されていない枠（`saved` に無い）だけ。
 * 位置が保存されていない枠は読み込むたびに並べ直されるので、1 つ動かしただけで他の枠が飛ばないよう一緒に保存する。
 * 保存済みの枠は送らない（他の人・先の保存が書いた位置を、古い位置で上書きしない）。
 */
export function positionsToSave(
  all: ReadonlyArray<{ name: string; point: Point }>,
  moved: ReadonlyArray<{ name: string; point: Point }>,
  saved: ReadonlySet<string>,
): Array<{ name: string; point: Point }> {
  const movedNames = new Set(moved.map((m) => m.name));
  return [...moved, ...all.filter((item) => !movedNames.has(item.name) && !saved.has(item.name))];
}

/** 保存を待つ位置の列。続けて動かしても、送るのは一度に 1 つ（後から送った古い位置で上書きしない）。 */
export class PositionQueue {
  private readonly pending = new Map<string, Point>();
  private inFlight = false;
  /** 捨てた回数。 */
  private generation = 0;
  private readonly send: (body: Record<string, Point>) => Promise<{ ok: true } | { ok: false; message: string }>;
  private readonly onStatus: (status: { kind: "saving" } | { kind: "saved"; names: string[] } | { kind: "failed"; message: string }) => void;
  /** 一度に送る数（配信の Worker の MAX_BOARD_POSITIONS）。 */
  static readonly BATCH = 500;

  constructor(send: PositionQueue["send"], onStatus: PositionQueue["onStatus"]) {
    this.send = send;
    this.onStatus = onStatus;
  }

  /** 位置を足す（同じ画面は新しい位置で置き換える）。送っている最中なら、終わってから次に送る。 */
  push(items: ReadonlyArray<{ name: string; point: Point }>): Promise<void> {
    for (const { name, point } of items) this.pending.set(name, point);
    return this.flush();
  }

  /** 送れなかった位置を送り直す（無ければ何もしない）。 */
  retry(): Promise<void> {
    return this.flush();
  }

  /** 読み込み直すので、送れていない位置を捨てる。送っている最中の分も、送れなくても戻さない。 */
  reset(): void {
    this.generation += 1;
    this.pending.clear();
  }

  /** まだ保存できていない位置があるか。 */
  get hasUnsaved(): boolean {
    return this.inFlight || this.pending.size > 0;
  }

  private async flush(): Promise<void> {
    if (this.inFlight || this.pending.size === 0) return;
    this.inFlight = true;
    const generation = this.generation;
    const batch = [...this.pending].slice(0, PositionQueue.BATCH);
    for (const [name] of batch) this.pending.delete(name);
    this.onStatus({ kind: "saving" });
    let result: { ok: true } | { ok: false; message: string };
    try {
      result = await this.send(positionsBody(batch.map(([name, point]) => ({ name, point }))));
    } catch (error) {
      result = { ok: false, message: errorText(error) };
    }
    this.inFlight = false;
    if (generation !== this.generation) return this.flush();
    if (result.ok) {
      this.onStatus({ kind: "saved", names: batch.map(([name]) => name) });
    } else {
      // 送れなかった位置は、まだ新しい位置が来ていなければ戻す（送り直すか、次に動かしたときに一緒に送る）。
      for (const [name, point] of batch) if (!this.pending.has(name)) this.pending.set(name, point);
      this.onStatus({ kind: "failed", message: result.message });
      return;
    }
    await this.flush();
  }
}
