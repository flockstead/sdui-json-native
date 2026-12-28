// 画面のテスト（screen-test.ts）の 1 つの実行。state・data・env と、手順（expect を除く）の進め方。両実装の ScreenTestContext と同じ。

import { shownInputValue } from "./explore-inputs.ts";
import { asyncPhase, writtenData } from "./explore-nodes.ts";
import { isObject, type Json, type JsonObject, objectOf, put } from "./json.ts";
import { existingKey, mergeState } from "./json-keys.ts";
import { valueAt } from "./array-functions.ts";
import { type Scope, truthy } from "./evaluate.ts";
import { resolveReporting } from "./sample.ts";
import { MAX_ITEMS } from "./preview-repeat.ts";
import { REPEATING } from "./tree.ts";
import { EMPTY_LIST, isEmptyList, type ActionList, type Issue } from "./action-parse.ts";
import { ActionRunner, FetchError, onResultOf, setting, type ActionResult, type AppAction } from "./action-run.ts";
import { LetTrail } from "./let-trail.ts";
import { innerLocals, parseStatePath, type ScreenDocument, type ScreenNode } from "./screen-doc.ts";
import { screenTestInput, searchInput, type ScreenTestInput } from "./screen-test-inputs.ts";
import { screenTestReorder } from "./screen-test-reorder.ts";
import { isSilentEvent, pickedElement } from "./screen-test-events.ts";
import { MAX_INT, ScreenTestNodeIndex, type NodeTarget, type Target } from "./screen-test-nodes.ts";
import type { ScreenTestOptions } from "./screen-test.ts";

/** 1 つの手順の後に走らせる onResult の数の上限（onResult の中の navigate が結果を返し続けても止まる）。 */
const MAX_RESULTS_PER_STEP = 16;
const ASYNC_SLOTS = new Set(["content", "loading", "error"]);
/** `template` を繰り返す `row`・`column`・`stack` か（tree.ts の repeatsTemplate の、読んだ画面のノード版）。 */
const repeats = (node: ScreenNode): boolean => REPEATING.has(node.type) && node.slots.some(([slot]) => slot === "template");

const COLLECTIONS = new Set(["list", "grid", "pager", "swipeCards"]);

export type Given = { state: JsonObject; data: JsonObject; env: JsonObject; actions: JsonObject; fetch: Json[] };

/** 手順の item（0 以上の整数。32 ビットに収まるもの）。ほかは null。両実装と同じ。 */
function itemIndex(value: Json | undefined): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_INT ? value : null;
}

export type Fail = (check: string, target: string, message: string) => void;

export class ScreenTestRun {
  state: Json;
  private data: JsonObject = {};
  private env: JsonObject;
  readonly issues: string[] = [];
  readonly calls: JsonObject[] = [];
  readonly requests: Json[] = [];
  /** 開いた画面が返した結果を待つ onResult と、その値（手順の後に順に走らせる）。 */
  private readonly results: Array<[ActionList, Json]> = [];
  private readonly runner: ActionRunner;
  private readonly nodes: ScreenTestNodeIndex;
  /** setData が書ける名前：画面の data・given.data・data の手順にある名前と、手順で指したノードまでの道の data（両実装の ScreenTestDataReach と同じ）。 */
  private screenData = new Set<string>();
  private path: readonly ScreenNode[] = [];
  private readonly options: ScreenTestOptions;

  constructor(doc: ScreenDocument, given: Given, options: ScreenTestOptions) {
    this.options = options;
    this.state = mergeState(doc.state, given.state);
    this.env = given.env;
    // 画面の data は読み込む前の値（status: idle）から始め、given.data で上書きする。
    for (const [name, declared] of doc.data) {
      const idle: JsonObject = { status: "idle", value: declared.initial, error: null };
      if (declared.paging) Object.assign(idle, { loadingMore: false, hasMore: false, moreError: null });
      this.setData(name, idle);
    }
    for (const [name, value] of Object.entries(given.data)) this.setData(name, value as Json);
    this.screenData = new Set(Object.keys(this.data));
    const fetchQueue = [...given.fetch];
    const responses = given.actions;
    // 返事が配列なら、同じキーのアクションが来るたびに順に使い、尽きたら書かなかったときと同じにする。
    const used = new Map<string, number>();
    const answer = (key: string, unwritten: ActionResult): ActionResult => {
      let r: Json | undefined = Object.hasOwn(responses, key) ? responses[key] : undefined;
      if (Array.isArray(r)) {
        const n = used.get(key) ?? 0;
        used.set(key, n + 1);
        r = r[n];
      }
      if (r === undefined) return unwritten;
      if (isObject(r) && Object.hasOwn(r, "handled")) return { handled: r.handled as Json };
      if (isObject(r) && typeof r.failed === "string") return { failed: r.failed, data: (r.data ?? null) as Json };
      return "notHandled";
    };
    // reload・loadMore は取得をせず、アプリに渡ったアクションと同じく calls に {type, source} で記録する（両実装と同じ）。
    // given.actions の同じ type の返事を返し、書かなければ成功。データソースの値は変わらない。
    const dataAction = (type: "reload" | "loadMore", source: string): ActionResult => {
      this.calls.push({ type, source });
      return answer(type, { handled: null });
    };
    this.runner = new ActionRunner({
      reload: (source) => dataAction("reload", source),
      loadMore: (source) => dataAction("loadMore", source),
      // setData は通信をしないので、画面と同じく値を替える（仕様 11.5 節）。見えない名前は、画面と同じく書かずに報告する。
      setData: (source, value) => {
        if (!this.screenData.has(source) && !this.path.some((node) => node.nodeData.some(([name]) => name === source))) return "notHandled";
        this.setData(source, writtenData(this.data, source, value));
        return { handled: value };
      },
      getState: () => this.state,
      setState: (next) => {
        this.state = next;
      },
      scope: () => ({ data: this.data, env: this.env }),
      actions: doc.actions,
      ...(options.functions === undefined ? {} : { functions: options.functions }),
      ...(options.strings === undefined ? {} : { strings: options.strings }),
      report: (issue: Issue) => this.issues.push(issue.code),
      handler: (action: AppAction): ActionResult => {
        // 表の calls と同じ中身。navigate の onResult（数）は載せない（両実装の実行器と同じ）。
        const { onResult: _onResult, ...recorded } = action;
        this.calls.push(action.type === "navigate" ? (recorded as JsonObject) : action);
        const key = action.type === "custom" ? `custom:${action.name as string}` : action.type;
        const reply = answer(key, action.type === "alert" ? "notHandled" : { handled: null });
        // navigate の handled の値（null でないもの）は、開いた画面が back の result で返した値とみなす（両実装と同じ）。
        // root の onResult は読むときに捨てているので、ここには来ない。
        const onResult = onResultOf(action);
        if (onResult !== undefined && typeof reply === "object" && "handled" in reply && reply.handled !== null) this.results.push([onResult, reply.handled]);
        return reply;
      },
      fetch: (request: Json): Json => {
        this.requests.push(request);
        const r = fetchQueue.shift();
        if (r === undefined) throw new FetchError("given.fetch に返事が残っていない");
        if (isObject(r) && Object.hasOwn(r, "ok")) return r.ok as Json;
        throw new FetchError(isObject(r) && typeof r.fail === "string" ? r.fail : "", (isObject(r) ? (r.data ?? null) : null) as Json);
      },
    });
    this.nodes = new ScreenTestNodeIndex(doc);
  }

  /** 手順 kind（expect を除く）を、書いてある value で 1 つ進める。読めない書き方は手順の失敗。両実装と同じ。 */
  async perform(kind: string, value: Json, fail: Fail): Promise<void> {
    const malformed = (message: string) => fail("step", "", message);
    const fields: Partial<JsonObject> = objectOf(value);
    const id = typeof fields.id === "string" ? fields.id : null;
    switch (kind) {
      case "tap":
        return typeof value === "string" ? this.fire(value, "onTap", fail) : malformed("tap はノードの id（文字列）で書く");
      case "event":
        return id !== null && typeof fields.name === "string" ? this.fire(id, fields.name, fail, fields.item) : malformed("event は {id, name} で書く");
      case "input":
        return id !== null && fields.value !== undefined ? this.input(id, fields.value, fail) : malformed("input は {id, value} で書く");
      case "swipe": {
        const event = fields.direction === "left" ? "onSwipeLeft" : fields.direction === "right" ? "onSwipeRight" : null;
        return id !== null && event !== null ? this.swipe(id, event, fail) : malformed("swipe は {id, direction: left か right} で書く");
      }
      case "menu": {
        const item = itemIndex(fields.item);
        return id !== null && item !== null ? this.menu(id, item, fail) : malformed("menu は {id, item: 0 からの番号} で書く");
      }
      case "swipeAction": {
        const side = fields.side === "leading" || fields.side === "trailing" ? fields.side : null;
        const item = itemIndex(fields.item);
        return id !== null && side !== null && item !== null ? this.swipeAction(id, side, item, fail) : malformed("swipeAction は {id, side: leading か trailing, item: 0 からの番号} で書く");
      }
      case "reorder": {
        const [from, to] = [itemIndex(fields.from), itemIndex(fields.to)];
        return id !== null && from !== null && to !== null ? this.reorder(id, from, to, fail) : malformed("reorder は {id, from: 0 からの番号, to: 0 からの番号} で書く");
      }
      case "data":
        if (!isObject(value)) return malformed("data はデータソースの名前 → 値 のオブジェクトで書く");
        for (const [source, data] of Object.entries(value)) this.provideData(source, data as Json);
        return;
      case "env":
        if (!isObject(value)) return malformed("env はオブジェクトで書く");
        this.env = value;
        return;
    }
  }

  /** 手順の後に、返した結果で onResult を走らせる（場所は描画と同じ onResult。1 つの手順で 16 回まで。両実装と同じ）。 */
  async deliverResults(fail: Fail): Promise<void> {
    this.path = [];
    let delivered = 0;
    for (let next = this.results.shift(); next !== undefined; next = this.results.shift()) {
      if (++delivered > MAX_RESULTS_PER_STEP) {
        this.results.length = 0;
        fail("step", "", `onResult の中の navigate が続き、1 つの手順で ${MAX_RESULTS_PER_STEP} 回を超えた`);
        return;
      }
      await this.runner.run(next[0], "onResult", { result: next[1] });
    }
  }

  /** data の手順で値を渡す。 */
  private provideData(name: string, value: Json): void {
    this.screenData.add(name);
    this.setData(name, value);
  }

  private setData(name: string, value: Json): void {
    const out = { ...this.data };
    put(out, existingKey(out, name) ?? name, value);
    this.data = out;
  }

  private scope(locals: Readonly<Record<string, Json>> = {}): Scope {
    return { state: this.state, data: this.data, env: this.env, ...locals };
  }

  /** 式を描画と同じく評価する（報告はテストの issues に入れない）。 */
  evaluate(value: Json, locals: Readonly<Record<string, Json>>): Json {
    const context = { ...(this.options.functions === undefined ? {} : { functions: this.options.functions }), strings: this.options.strings ?? (() => null) };
    return resolveReporting(value, this.scope(locals), context, "", () => {});
  }

  props(node: ScreenNode, locals: Readonly<Record<string, Json>>): JsonObject {
    const v = this.evaluate(node.props, locals);
    return objectOf(v);
  }

  /**
   * 親 owner のスロット slot が今描かれているか（両実装の slotShown と同じ）。async は data.<source> で選ぶスロットだけ、
   * 並び（list・grid・pager・swipeCards）の empty は項目が無いとき（swipeCards は bind の番号で払い終えたときも）だけ、panel の中身は bind が true の間だけ。
   */
  private slotShown(owner: ScreenNode, slot: string | null, locals: Readonly<Record<string, Json>>): boolean {
    if (slot === null) {
      // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている）。
      // template を繰り返す row・column・stack は、子を描かない。
      if (owner.type !== "panel") return !repeats(owner);
      const raw = this.props(owner, locals).bind;
      const bind = typeof raw === "string" ? parseStatePath(raw) : null;
      return bind !== null && valueAt(this.state, bind) === true;
    }
    if (owner.type === "async" && ASYNC_SLOTS.has(slot)) {
      const published = owner.source === null ? undefined : (Object.hasOwn(this.data, owner.source) ? this.data[owner.source] : undefined);
      return asyncPhase(published) === slot;
    }
    if (COLLECTIONS.has(owner.type) && slot === "empty") {
      const props = this.props(owner, locals);
      const count = Array.isArray(props.items) ? props.items.length : 0;
      if (count === 0) return true;
      // bind の無い払い終えは実行器の中の番号なので見ない（両実装と同じ）。
      const bind = owner.type === "swipeCards" && typeof props.bind === "string" ? parseStatePath(props.bind) : null;
      if (bind === null) return false;
      const v = valueAt(this.state, bind) ?? null;
      return typeof v === "number" && Number.isInteger(v) && v >= count;
    }
    return true;
  }

  /** 出ていれば中の一時スコープを、出ていない（visible が偽・項目が無い）なら null。 */
  /** upTo は道の先頭から何個のノードまで見るか（行の持ち主の list のスコープを取るときは、行の手前まで）。両実装と同じ。 */
  locals(target: NodeTarget, ignoreVisible = false, ownArgs = true, upTo = target.found.path.length, lets?: LetTrail): Record<string, Json> | null {
    const { found, indices } = target;
    let locals: Record<string, Json> = {};
    let level = 0;
    for (let i = 0; i < upTo; i++) {
      const n = found.path[i] as ScreenNode;
      if (found.viaTemplate[i]) {
        const owner = found.path[i - 1] as ScreenNode;
        const index = indices[level++];
        if (index === undefined) return null;
        // row・column・stack が並べるのは 100 個まで（仕様 13 節）。
        if (repeats(owner) && index >= MAX_ITEMS) return null;
        const items = this.props(owner, locals).items;
        if (!Array.isArray(items) || index >= items.length) return null;
        locals = { ...locals, item: items[index] as Json, index };
      }
      if (!ignoreVisible && i > 0 && !this.slotShown(found.path[i - 1] as ScreenNode, found.viaSlot[i] ?? null, locals)) return null;
      if (!ignoreVisible && n.visible !== undefined && !truthy(this.evaluate(n.visible, locals))) return null;
      // ownArgs が偽なら、自分（部品を使うノード）の args は入れない（使う側に書いた swipeActions は使う側のスコープで評価する）。
      if (ownArgs || i < found.path.length - 1) {
        lets?.enter(n, locals);
        locals = innerLocals(n, locals, (value, at) => this.evaluate(value, at));
      }
    }
    return locals;
  }

  /** 出ていなくても評価した props。項目が無ければ null。 */
  propsEvenHidden(target: NodeTarget): JsonObject | null {
    const locals = this.locals(target) ?? this.locals(target, true);
    return locals === null ? null : this.props(target.found.node, locals);
  }

  lookup(id: string, check: string, fail: Fail): Target | null {
    const hit = this.nodes.find(id);
    if (!hit.ok) {
      fail(check, id, hit.error);
      return null;
    }
    this.path = hit.value.kind === "node" ? hit.value.found.path : [];
    return hit.value;
  }

  /** 最後に operable が引いたノードの let（bind に書いた後のイベントで評価し直す）。 */
  private lets = new LetTrail();

  /** bind に書いた後の列が読む一時スコープ。let を今の state で評価し直す（仕様 1.1 節）。 */
  private afterWriting(locals: Readonly<Record<string, Json>>): Readonly<Record<string, Json>> {
    return this.lets.refreshed(locals, (value, at) => this.evaluate(value, at));
  }

  private operable(id: string, event: string, fail: Fail): { target: Target; locals: Record<string, Json> } | null {
    this.lets = new LetTrail();
    const target = this.lookup(id, "step", fail);
    if (target === null) return null;
    if (target.kind === "bar") {
      if (target.shown) return { target, locals: {} };
      fail("step", id, `${id} はバーにあり、バーを出さない画面（bar: hidden）`);
      return null;
    }
    const locals = this.locals(target, false, true, target.found.path.length, this.lets);
    if (locals === null) {
      fail("step", id, `${id} が出ていない（visible が偽か、番号の項目が無い）`);
      return null;
    }
    // 行を払うボタンは行の disabled を見ない（描画と同じ）。
    if (this.props(target.found.node, locals).disabled === true && event !== "swipeAction") {
      fail("step", id, `${id} は disabled`);
      return null;
    }
    if (target.found.node.hasMenu && (event === "onTap" || event === "onLongPress")) {
      fail("step", id, `${id} は menu を持つので押すとメニューが開く（${event} は走らない）`);
      return null;
    }
    return { target, locals };
  }

  private async fire(id: string, event: string, fail: Fail, item?: Json): Promise<void> {
    const op = this.operable(id, event, fail);
    if (op === null) return;
    const { target, locals } = op;
    const events = target.kind === "node" ? target.found.node.events : target.events;
    const location = target.kind === "node" ? target.found.location : target.location;
    const list = Object.hasOwn(events, event) ? events[event] : undefined;
    if (list === undefined) {
      fail("step", id, `${id} に ${event} が無い`);
      return;
    }
    // 枠を押せない部品の onTap など、描画では走らないイベントは起こさない。
    if (target.kind === "node" && isSilentEvent(event, target.found.node.type, this.props(target.found.node, locals))) {
      fail("step", id, `${id}（${target.found.node.type}）の ${event} は、描画では走らない`);
      return;
    }
    const picked = target.kind === "node" ? pickedElement(event, target.found.node.type, this.props(target.found.node, locals), item) : item === undefined ? {} : null;
    if (picked === null) {
      fail("step", id, `${id} の ${event} で押せるもの（item の番号のピン・行）が無い`);
      return;
    }
    await this.runner.run(list, `${location}.${event}`, { ...locals, ...picked });
  }

  /** 入力部品に値を入れたのと同じ：評価した bind の先に書き、onChange を走らせる。部品に入らない値は手順の失敗、今と同じ値は何もしない（screenTestInput）。 */
  private async input(id: string, value: Json, fail: Fail): Promise<void> {
    const op = this.operable(id, "onChange", fail);
    if (op === null) return;
    const { target, locals } = op;
    let bind: string[] | null;
    let shown: Json | undefined;
    let location: string;
    let onChange: ActionList | undefined;
    let entered: ScreenTestInput = "write";
    if (target.kind === "node") {
      const props = this.props(target.found.node, locals);
      const raw = props.bind;
      bind = typeof raw === "string" ? parseStatePath(raw) : null;
      // value を映す入力は、今の値を式から読み、書かずに onChange へ渡す（仕様 13.1 節「サーバの値を映す」）。
      shown = shownInputValue(target.found.node.type, props);
      const current = bind !== null ? (valueAt(this.state, bind) ?? null) : shown;
      if (current !== undefined) entered = screenTestInput(target.found.node.type, props, value, current);
      location = target.found.location;
      onChange = Object.hasOwn(target.found.node.events, "onChange") ? target.found.node.events.onChange : undefined;
    } else {
      bind = target.bind;
      if (bind !== null) entered = searchInput(value, valueAt(this.state, bind) ?? null);
      location = target.location;
      onChange = target.events.onChange;
    }
    if (bind === null && shown === undefined) {
      fail("step", id, `${id} に読める bind が無い`);
      return;
    }
    if (shown !== undefined && isEmptyList(onChange ?? EMPTY_LIST)) {
      fail("step", id, `${id} は value を映すだけ（onChange が無いので入れられない）`);
      return;
    }
    // 描画の部品に入らない値（選べない日 #1479、選択肢に無い値・刻みの外の数・上限より長い文字 #1845）は手順の失敗。
    if (typeof entered === "object") fail("step", id, `${id} に入れられない（${entered.refused}）`);
    if (entered !== "write") return;
    if (bind === null) {
      if (onChange !== undefined) await this.runner.run(onChange, `${location}.onChange`, { ...locals, value });
      return;
    }
    try {
      this.state = setting(this.state, bind, value);
    } catch {
      // 描画の入力欄と同じく、書けないパスには書かずに報告して続ける。
      this.issues.push("invalidProp");
      return;
    }
    if (onChange !== undefined) await this.runner.run(onChange, `${location}.onChange`, this.afterWriting(locals));
  }

  /** bind の無い swipeCards の、いちばん上のカードの番号（レンダラの中で持つ番号の代わり）。ノードの場所と項目の番号ごと。 */
  private readonly decks = new Map<string, number>();

  /**
   * swipeCards のいちばん上のカードを払い切ったのと同じ（仕様 14.4 節）：番号を bind（無ければ実行器の中の番号）から決め、
   * 次の番号を書いてから、払ったカードの item・index で event（onSwipeLeft・onSwipeRight）を実行する。
   * 残りのカードが無ければ手順の失敗。読めない bind は報告して実行器の中の番号を使い、書けなければ invalidProp を報告して払わなかったことにする。両実装と同じ。
   */
  private async swipe(id: string, event: string, fail: Fail): Promise<void> {
    const op = this.operable(id, event, fail);
    if (op === null) return;
    const { target, locals } = op;
    if (target.kind !== "node" || target.found.node.type !== "swipeCards") {
      fail("step", id, `${id} は swipeCards でない`);
      return;
    }
    const node = target.found.node;
    const location = target.found.location;
    const props = this.props(node, locals);
    const items = Array.isArray(props.items) ? props.items : [];
    const rawBind = props.bind;
    const bind = typeof rawBind === "string" ? parseStatePath(rawBind) : null;
    // 読めない bind は報告して、無いときと同じく実行器の中の番号で払う（レンダラと同じ）。
    if (rawBind !== undefined && rawBind !== null && bind === null) this.issues.push("invalidProp");
    const deckKey = location + target.indices.map((i) => `[${i}]`).join("");
    let top: number;
    if (bind !== null) {
      // SduiSwipeDeck.top：null は 0、整数は 0〜項目の数に収め、整数でない値は invalidProp を報告して 0。
      const v = valueAt(this.state, bind) ?? null;
      if (v === null) top = 0;
      else if (typeof v === "number" && Number.isInteger(v)) top = Math.min(Math.max(v, 0), items.length);
      else {
        this.issues.push("invalidProp");
        top = 0;
      }
    } else {
      top = Math.min(this.decks.get(deckKey) ?? 0, items.length);
    }
    if (top >= items.length) {
      fail("step", id, `${id} に残りのカードが無い`);
      return;
    }
    if (bind !== null) {
      try {
        this.state = setting(this.state, bind, top + 1);
      } catch {
        this.issues.push("invalidProp");
        return;
      }
    } else {
      this.decks.set(deckKey, top + 1);
    }
    if (!Object.hasOwn(node.events, event)) return;
    await this.runner.run(node.events[event] as ActionList, `${location}.${event}`, { ...this.afterWriting(locals), item: items[top] as Json, index: top });
  }

  /** button・icon の menu（仕様 13 節）を開いて item 番目（読めない項目を飛ばして詰めた番号）の項目を選んだのと同じ。両実装と同じ。 */
  private async menu(id: string, item: number, fail: Fail): Promise<void> {
    const op = this.operable(id, "menu", fail);
    if (op === null) return;
    const { target, locals } = op;
    if (target.kind !== "node" || target.found.node.menu.length === 0) {
      fail("step", id, `${id} に menu が無い`);
      return;
    }
    const items = target.found.node.menu;
    if (item >= items.length) {
      fail("step", id, `${id} の menu は ${items.length} 項目で、${item} 番目が無い`);
      return;
    }
    await this.runner.run(items[item] as ActionList, `${target.found.location}.menu.${item}.onTap`, locals);
  }

  /** 一覧の行を払って出したボタン（swipeActions、仕様 14.1 節）の side 側の item 番目を押したのと同じ。縦の list の行だけ。両実装と同じ。 */
  private async swipeAction(id: string, side: "leading" | "trailing", item: number, fail: Fail): Promise<void> {
    const op = this.operable(id, "swipeAction", fail);
    if (op === null) return;
    const { target, locals } = op;
    const found = target.kind === "node" ? target.found : null;
    const owner = found !== null && found.path.length >= 2 ? (found.path[found.path.length - 2] as ScreenNode) : null;
    const actions = found?.node.swipeActions ?? null;
    // list の axis は list 自身のスコープ（行の item ではなく、list の外の item・部品の args）で評価する（描画と同じ）。
    const ownerLocals = found === null ? {} : (this.locals(target as NodeTarget, true, true, found.path.length - 1) ?? {});
    if (found === null || actions === null || found.viaTemplate[found.viaTemplate.length - 1] !== true || owner?.type !== "list" || this.props(owner, ownerLocals).axis === "horizontal") {
      fail("step", id, `${id} は縦の list の行（template のルート）で swipeActions を持つノードでない`);
      return;
    }
    const buttons = actions[side];
    if (item >= buttons.length) {
      fail("step", id, `${id} の swipeActions.${side} は ${buttons.length} 個で、${item} 番目が無い`);
      return;
    }
    // 部品を使う行の swipeActions は使う側に書くので、行の item・index のスコープで実行する（部品の args は入れない）。
    const rowLocals = this.locals(target as NodeTarget, false, false) ?? locals;
    await this.runner.run(buttons[item] as ActionList, `${found.location}.swipeActions.${side}.${item}.onTap`, rowLocals);
  }

  /** 縦の list の from 番の行を長押しして to 番の場所で離したのと同じ（仕様 14.1 節の reorder、screenTestReorder）。両実装と同じ。 */
  private async reorder(id: string, from: number, to: number, fail: Fail): Promise<void> {
    const op = this.operable(id, "onReorder", fail);
    if (op === null) return;
    const { target, locals } = op;
    if (target.kind !== "node") {
      fail("step", id, `${id} は list でない`);
      return;
    }
    const { node, location } = target.found;
    const moved = screenTestReorder(node.type, this.props(node, locals), from, to, this.state);
    if (moved === "unchanged") return;
    if ("refused" in moved) {
      fail("step", id, `${id} の行を動かせない（${moved.refused}）`);
      return;
    }
    try {
      this.state = setting(this.state, moved.bind, moved.value);
    } catch {
      this.issues.push("invalidProp");
      return;
    }
    if (Object.hasOwn(node.events, "onReorder")) await this.runner.run(node.events.onReorder as ActionList, `${location}.onReorder`, { ...this.afterWriting(locals), ...moved.locals });
  }
}
