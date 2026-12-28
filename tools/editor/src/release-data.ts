// データの契約：データソースに見本の応答を結び付け、画面の式が読む `data.<名前>.value.…` と、
// `list` などの項目（`item.…`）の中のパスが見本の応答にあるかを見る純粋な関数。
//
// 契約（schema/data-contract.schema.json）は `responses` の並び。1 つは `match`（データソースの `request` と比べるキーと値。
// 全部が同じ値なら当てる。`request` の中身はライブラリが解釈しないので、どのキーで引くかはアプリが決める）と
// `sample`（見本の応答。`value` に入る値）。先に書いたものが勝つ。
//
// 見本の決まり:
// - オブジェクトのキーは、その応答が返しうるキー。無いキーを読む式は報告する（式の値は null になる）。
// - `null` は「返さないことがある・形を決めない」。その先は見ない。
// - 配列は、項目のどれか 1 つにキーがあればよい（項目ごとに形が違う応答も書ける）。空の配列は項目の形を決めない。
// 当てる契約が無いデータソース・式で組み立てたキー（`data.a.value[state.k]`）・`value` でない所（`status` など）は見ない。
// `items` が並び 1 つか、項目を変えない配列の関数（slice・filter・sortBy など）の 1 つ目の引数のとき、項目の形を引き継ぐ。
// `a ? b : c`・`b ?? c`・`concat(b, c)` は両側の項目を重ねる（どちらかの形が分からなければ見ない）。
// 部品（`@component/<名前>`）の中身は、使う所で渡した args の形（使う所すべてを重ねたもの）で `args.…` を見る。
// 部品の中の data は使う所で見える data で引く（使う所ごとに食い違う名前は見ない）。部品が部品を使うときは、args の形が
// 増えなくなるまで集めてから知らせる。ノードの data の request は外の範囲で見る（11.1 節）。
// `actions.<名前>` の中は、呼ぶ call で渡した args の形（呼ぶ所すべてを重ねたもの）で `args.…` を見る。
// `setState` で見本の値（`${item}`・`${args.s}`・`${data.x.value.y}` など）を入れる state のパスは、入れる値の見本で `state.…` を見る。
// ほかの書き方（定数・形の分からない式・入力の bind・scrollState・式で組み立てた path）でも書くパスと、初めの値が null でないパスは見ない。
// 見本の値の型（null は決めない）で、式の型の食い違い（release-values.ts）も見る。読み込む前は null なので、型に null を足す。
// state だけで分かる食い違いは checkValues が知らせるので、見本の型で増えた分だけを kind value で返す。
// 行の errors（失敗の見本）があれば、data.<名前>.error.data.… と、当たる request アクションの onFailure の中の
// result.error.data.… も同じ決まりで見る（errors の data を省いた見本は null で、その先は見ない）。当たる request アクションの onSuccess の
// 中の result.… は、見本の応答そのもので見る（data.<名前> と違い、value は挟まない）。
// React に触れない。

import { componentName } from "./component-type.ts";
import { type ArgSamples, EMPTY_SCOPE, ROOTS, SampleReader, type Scope, withData } from "./contract-scope.ts";
import { StateSamples } from "./contract-state.ts";
import { type DataContract, errorsFor, sampleFor, samplesFor } from "./data-contract.ts";
import { expressionsIn } from "./embedded-text.ts";
import { memberChains } from "./expression-reads.ts";
import type { RootTypes } from "./infer-types.ts";
import { escapeToken, isObject, type Json, type JsonObject, objectOf } from "./json.ts";
import { letNames, OUTER_KEYS } from "./let-names.ts";
import { letKeys, settleLet } from "./let-order.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { valueProblems } from "./release-values.ts";
import { addSamples, descend, dottedSteps, MAX_CANDIDATES, typeName } from "./sample-values.ts";
import { type StateTypes, stateTypes } from "./state-types.ts";
import { T_ANY, T_NULL, typeOfValue } from "./value-types.ts";

export interface DataIssue {
  path: string;
  message: string;
  /** 見本の応答の型と食い違う式（release-values.ts と同じ種類）。無ければ見本に無いパスを読む式。 */
  kind?: "value";
}

/** 項目のスコープ（`item`）を作るスロット。`empty`・`header`・`footer` などでは `item` は無い。 */
const ITEM_SLOTS = new Set(["template", "leftOverlay", "rightOverlay", "sectionHeader", "onSwipeLeft", "onSwipeRight", "onReorder"]);

/** 項目のスコープを別のもの（map のピン・table の行など）にするスロット。形は見ない（外の item を見せない）。 */
const OTHER_ITEM_SLOTS = new Set(["onPinTap", "onRowTap"]);

/** アクションの結果（result）を受ける列のキー（request・custom の onSuccess・onFailure、navigate の onResult）。 */
const RESULT_SLOTS: ReadonlySet<string> = new Set(["onSuccess", "onFailure", "onResult"]);

/** 見本に無いパスを読む所を探す根（state は setState で見本の値を入れたパスだけ）。 */
const READ_ROOTS = [...ROOTS, "state"];
const ROOT_SET: ReadonlySet<string> = new Set(ROOTS);

/** たどる深さと、中身を見る部品の数の上限（壊れた・巨大な文書で止まるため）。 */
const MAX_WALK = 512;
const MAX_COMPONENTS = 1000;
/** 部品の args の形が増えなくなるまで回す回数の上限（部品が部品を使うとき）。 */
const MAX_ROUNDS = 10;

/** 部品の使われ方：args の候補と、使う所で見える data の名前（使う所で食い違う名前は undefined＝見ない）。 */
type CallSite = { args: ArgSamples; data: Map<string, Json | undefined>; failures: Map<string, Json[] | undefined> };

/** 見本の候補の数（集める回が前の回と同じかを見る）。 */
const counts = (samples: ReadonlyMap<string, readonly Json[] | null>) => [...samples].map(([key, values]) => [key, values === null ? -1 : values.length]);

/** 集めたものの形。前の回と同じなら、もう変わらない。 */
const signature = (sites: ReadonlyMap<string, CallSite>, actions: ReadonlyMap<string, ArgSamples>, sets: ReadonlyMap<string, Json[] | null>): string =>
  JSON.stringify([
    [...sites].map(([name, site]) => [name, counts(site.args), [...site.data].map(([key, sample]) => [key, sample === undefined])]),
    [...actions].map(([name, args]) => [name, counts(args)]),
    counts(sets),
  ]);

function expressionPaths(source: Json): Set<string> {
  const paths = new Set<string>();
  forEachExpressionString(source, (_, path) => paths.add(path));
  return paths;
}

/**
 * 画面ドキュメントの式が、データの契約の見本に無いパスを読む所。
 * library は部品の束の JSON（`{ components }`）。画面が使う束の部品の中身も、使う所から渡した args の形で見る（場所は `(束)` から始める）。
 */
export function checkDataContract(document: Json, contract: DataContract, library: Json | null = null): DataIssue[] {
  return contract.responses.length === 0 || !isObject(document) ? [] : new ContractCheck(document, contract, library).run();
}

/** 画面 1 つを契約の見本と比べる 1 回分。 */
class ContractCheck {
  private readonly document: JsonObject;
  private readonly contract: DataContract;
  private readonly stateSamples: StateSamples;
  private readonly samples: SampleReader;
  private readonly state: StateTypes;
  private readonly own: Readonly<Record<string, Json>>;
  private readonly shared: Readonly<Record<string, Json>>;
  private readonly actionsOf: Readonly<Record<string, Json>>;
  private readonly screenPaths: ReadonlySet<string>;
  private readonly libraryPaths: ReadonlySet<string>;
  private readonly root: Scope;
  private readonly out: DataIssue[] = [];
  private readonly seen = new Set<string>();
  /** 部品・アクションの使われ方を集めている間（知らせない）。 */
  private recording = true;
  /** 使う所で渡した args と見える data（部品の名前ごと）と、中身を見る順。 */
  private calls = new Map<string, CallSite>();
  private order: string[] = [];
  /** 名前付きのアクション（画面の actions）を呼ぶ call の args（名前ごと）。 */
  private actionCalls = new Map<string, ArgSamples>();

  constructor(document: JsonObject, contract: DataContract, library: Json | null) {
    this.document = document;
    this.contract = contract;
    this.stateSamples = new StateSamples(document, library);
    this.samples = new SampleReader(this.stateSamples);
    this.state = stateTypes(document, library);
    this.own = objectOf(document.components);
    this.shared = objectOf(objectOf(library).components);
    this.actionsOf = objectOf(document.actions);
    this.screenPaths = expressionPaths(document);
    this.libraryPaths = library === null ? new Set() : expressionPaths(library);
    this.root = withData(EMPTY_SCOPE, document.data, contract);
  }

  /** 部品の使われ方（部品の中で使う部品を含む）が変わらなくなるまで集め、最後に 1 回だけ知らせながらたどる。 */
  run(): DataIssue[] {
    let previous = new Map<string, CallSite>();
    let previousOrder: string[] = [];
    let previousActions = new Map<string, ArgSamples>();
    let previousSets = new Map<string, Json[] | null>();
    for (let round = 0; round < MAX_ROUNDS; round++) {
      this.calls = new Map();
      this.order = [];
      this.actionCalls = new Map();
      this.stateSamples.sets = new Map();
      this.pass(previous, previousOrder, previousActions);
      const done = signature(this.calls, this.actionCalls, this.stateSamples.sets) === signature(previous, previousActions, previousSets);
      previous = this.calls;
      previousOrder = this.order;
      previousActions = this.actionCalls;
      previousSets = this.stateSamples.sets;
      if (done) break;
    }
    this.recording = false;
    this.pass(previous, previousOrder, previousActions);
    return this.out;
  }

  private report(path: string, message: string): void {
    const key = `${path}\n${message}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.out.push({ path, message });
  }

  /**
   * 見本の応答の型で、式の型の食い違いを見る（release-values.ts）。見本の値の型（null は決めない）に、読み込む前の null を足す。
   * state だけで分かる食い違いは checkValues が知らせるので、見本の型で増えた分だけを知らせる。
   */
  private checkTypes(value: string, scope: Scope, path: string, at: string): void {
    const roots: RootTypes = {
      roots: ROOT_SET,
      at: (root, steps) => {
        const { values } = this.samples.resolve(root, steps, scope);
        if (values === null || values.length === 0 || values.some((v) => v === null)) return null;
        let types = T_NULL;
        for (const value of values) types |= typeOfValue(value);
        return types === T_ANY ? null : types;
      },
    };
    const before = new Set(valueProblems(value, path, this.state));
    for (const problem of valueProblems(value, path, this.state, roots)) {
      if (before.has(problem)) continue;
      const key = `${at}\n${problem}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      this.out.push({ path: at, message: `${problem}（型はデータの契約の見本の応答から）`, kind: "value" });
    }
  }

  /** items の式・値から、項目の見本の候補を作る。形を決めないなら null。 */
  private itemsOf(items: Json | undefined, scope: Scope, at: string): Json[] | null {
    const values = this.samples.valueSamples(items, scope);
    if (values === null || typeof items !== "string") return Array.isArray(items) ? items : null;
    if (values.some((v) => v === null)) return null;
    const arrays = values.filter((v): v is Json[] => Array.isArray(v));
    if (arrays.length === 0) {
      if (!this.recording) this.report(at, `items の ${items.slice(2, -1)} は見本の応答では${[...new Set(values.map(typeName))].join("・")}で、配列でない（項目が出ない）`);
      return null;
    }
    const elements: Json[] = [];
    for (const array of arrays) for (const element of array) elements.push(element);
    return elements.length === 0 || elements.length > MAX_CANDIDATES ? null : elements;
  }

  /** list・grid の key・section（項目の中のパス）が、項目の見本にあるか。 */
  private checkItemPaths(props: Json | undefined, items: Json[] | null, at: string): void {
    if (items === null || !isObject(props)) return;
    for (const [key, effect] of [["key", "項目のキーは i:<番号> になる"], ["section", "見出しで区切られない"]] as const) {
      const path = props[key];
      if (typeof path !== "string" || path === "" || path.includes("${")) continue;
      const { message } = descend(items, dottedSteps(path), "item");
      if (message) this.report(`${at}/${key}`, `${key} の ${path} を項目から引けない：${message.replace("（null になる）", `（${effect}）`)}`);
    }
  }

  /** picker の選択肢（データの一覧）に、選んだ値になる value（か valueKey のパス）と、書いた labelKey のパスがあるか。 */
  private checkOptionPaths(props: Json | undefined, scope: Scope, at: string): void {
    if (!isObject(props) || typeof props.options !== "string") return;
    const lists = this.samples.valueSamples(props.options, scope)?.filter((v): v is Json[] => Array.isArray(v)) ?? [];
    const options = lists.flat();
    if (options.length === 0 || options.length > MAX_CANDIDATES) return;
    for (const [key, fallback, effect] of [["valueKey", "value", "選択肢が出ない"], ["labelKey", null, "値をそのまま文字にして出す"]] as const) {
      const written = props[key] ?? null;
      const path = written === null ? fallback : written;
      if (typeof path !== "string" || path === "" || path.includes("${")) continue;
      // 1 つでも引けない（値なら文字・数・真偽でない）選択肢があれば知らせる。
      let message: string | undefined;
      for (const option of options) {
        const read = descend([option], dottedSteps(path), "選択肢");
        const value = read.values?.[0];
        message = read.message ?? (key === "valueKey" && (value === undefined || value === null || typeof value === "object") ? `選択肢.${path} は見本の応答では${value === undefined ? "無い値" : typeName(value)}（null になる）` : undefined);
        if (message !== undefined) break;
      }
      if (message === undefined) continue;
      const hint = written === null ? "。値のキーが違うなら valueKey・labelKey に書く（`\"valueKey\": \"id\", \"labelKey\": \"name\"`）" : "";
      this.report(`${at}/${written === null ? "options" : key}`, `picker の選択肢から ${path} を引けない：${message.replace("（null になる）", `（${effect}）`)}${hint}`);
    }
  }

  /** paging の items・cursor・hasMore（1 ページ分の応答の中のパス）が、データソースに当たる見本の応答にあるか。 */
  private checkPaging(source: Json, at: string): void {
    if (!isObject(source) || !isObject(source.paging)) return;
    const sample = sampleFor(source, this.contract);
    if (sample === undefined) return;
    const effects = { items: "続きを足せない", cursor: "続きも 1 ページ目と同じ cursor で読む", hasMore: "続きがあると分からない" } as const;
    for (const [key, effect] of Object.entries(effects)) {
      const written = source.paging[key];
      // 候補のパスの配列なら、見本の応答で 1 つでも引ければよい（読み方で答えの形が変わる API のため。どの候補も引けなければ最初の候補の理由を出す）。
      const listed = Array.isArray(written) ? written : [written];
      // items の候補の "" は応答そのもの（いつでも引ける）。
      if (Array.isArray(written) && key === "items" && listed.includes("")) continue;
      const paths = listed.filter((path): path is string => typeof path === "string" && path !== "");
      const messages = paths.map((path) => descend([sample], dottedSteps(path), "応答").message);
      if (paths.length === 0 || messages.some((message) => !message)) continue;
      const [first = ""] = paths;
      const shown = paths.length > 1 ? `候補（${paths.join("・")}）のどれも` : `${first} が`;
      this.report(`${at}/paging/${key}`, `paging の ${key} の ${shown}見本の応答から引けない：${(messages[0] ?? "").replace("（null になる）", `（${effect}）`)}`);
    }
  }

  private definitionOf(name: string): Json | undefined {
    return Object.hasOwn(this.own, name) ? this.own[name] : Object.hasOwn(this.shared, name) ? this.shared[name] : undefined;
  }

  private recordCall(name: string, args: Json | undefined, scope: Scope): void {
    if (!this.recording) return;
    const definition = this.definitionOf(name);
    if (!isObject(definition)) return;
    const defaults = objectOf(definition.args);
    const given = objectOf(args);
    let site = this.calls.get(name);
    if (site === undefined) {
      site = { args: new Map(), data: new Map(scope.data), failures: new Map(scope.failures) };
      this.calls.set(name, site);
      this.order.push(name);
    } else {
      // 使う所ごとに見える data が違う名前は、部品の中では見ない。
      for (const [key, sample] of site.data) if (!scope.data.has(key) || scope.data.get(key) !== sample) site.data.set(key, undefined);
      for (const [key, failures] of site.failures) if (!scope.failures.has(key) || scope.failures.get(key) !== failures) site.failures.set(key, undefined);
    }
    this.addArgs(site.args, defaults, given, scope);
  }

  /** 宣言した引数だけ（宣言していない引数は報告して除かれ、中身からは見えない。1.6 節）の候補を足す。 */
  private addArgs(into: ArgSamples, defaults: Readonly<Record<string, Json>>, given: Readonly<Record<string, Json>>, scope: Scope): void {
    for (const key of Object.keys(defaults)) {
      // 書かなかった引数は既定値（既定値の ${} は評価しないので文字のまま）。
      const values = Object.hasOwn(given, key) ? this.samples.valueSamples(given[key], scope) : [defaults[key] ?? null];
      addSamples(into, key, values);
    }
  }

  private recordAction(name: string, args: Json | undefined, scope: Scope): void {
    if (!this.recording || !Object.hasOwn(this.actionsOf, name)) return;
    const definition = this.actionsOf[name];
    if (!isObject(definition)) return;
    let site = this.actionCalls.get(name);
    if (site === undefined) {
      site = new Map();
      this.actionCalls.set(name, site);
    }
    this.addArgs(site, objectOf(definition.args), objectOf(args), scope);
  }

  private walk(value: Json, path: string, scope: Scope, expressions: ReadonlySet<string>, prefix: string, depth: number): void {
    if (depth > MAX_WALK) return;
    if (typeof value === "string") {
      if (!expressions.has(path)) return;
      for (const source of expressionsIn(value)) {
        for (const chain of memberChains(source, READ_ROOTS)) {
          const { message } = this.samples.resolve(chain.root, chain.steps, scope);
          if (message && !this.recording) this.report(`${prefix}${path}`, message);
        }
      }
      if (!this.recording) this.checkTypes(value, scope, path, `${prefix}${path}`);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((child, i) => this.walk(child, `${path}/${i}`, scope, expressions, prefix, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    let inner = scope;
    // データソースの paging のパス（応答の中のパス）が見本の応答にあるか。画面と、ノードの data。
    if (!this.recording && (path === "" || typeof value.type === "string") && isObject(value.data)) {
      for (const [name, source] of Object.entries(value.data)) this.checkPaging(source as Json, `${prefix}${path}/data/${escapeToken(name)}`);
    }
    let named = scope.names;
    if (typeof value.type === "string") {
      inner = withData(scope, value.data, this.contract);
      const names = letNames(value);
      if (names.length > 0 && isObject(value.let)) {
        const given = value.let;
        const written = Object.fromEntries(names.map((name) => [name, given[name] ?? null])) as JsonObject;
        const settled = settleLet<Json[] | null>(written, null, (_, given, seen) =>
          this.samples.valueSamples(given, seen === null ? scope : { ...scope, names: new Map([...scope.names, ...seen]) }));
        named = new Map([...scope.names, ...settled]);
        inner = { ...inner, names: named };
      }
      const component = componentName(value.type);
      if (component !== null) this.recordCall(component, value.args, inner);
      if (value.type === "picker" && !this.recording) this.checkOptionPaths(value.props, inner, `${prefix}${path}/props`);
      if (value.type === "setState" && this.recording) this.stateSamples.record(value.path, value.value === undefined ? [null] : this.samples.valueSamples(value.value, scope));
      if (value.type === "call" && typeof value.name === "string") this.recordAction(value.name, value.args, scope);
    }
    for (const [key, child] of Object.entries(value)) {
      const at = `${path}/${escapeToken(key)}`;
      if (at === "/components" || at === "/actions") continue;
      // ノードの data（の request）は、そのノードの名前が入る前の外の範囲で評価する（11.1 節）。
      let next = key === "data" ? { ...scope, names: named } : inner;
      // 自分の visible・sticky・swipeActions・let は、自分の let の名前が入る前の範囲で評価する（1.1 節）。
      if (OUTER_KEYS.has(key)) next = { ...next, names: scope.names };
      // let の値は、並べた名前も読める（自分と同じ名前は外側。丸ごと・式で引く値を除く。let-order.ts）。
      if (key === "let" && named !== scope.names && isObject(child)) {
        for (const [name, given] of Object.entries(child)) {
          const seen = new Map(letKeys(given ?? null) === null ? scope.names : named);
          if (scope.names.has(name)) seen.set(name, scope.names.get(name) ?? null);
          else seen.delete(name);
          this.walk(given ?? null, `${at}/${escapeToken(name)}`, { ...inner, names: seen }, expressions, prefix, depth + 2);
        }
        continue;
      }
      if (Object.hasOwn(value, "template") && ITEM_SLOTS.has(key)) {
        next = { ...inner, item: this.itemsOf(isObject(value.props) ? value.props.items : undefined, inner, `${prefix}${path}/props/items`) };
        if (key === "template" && !this.recording) this.checkItemPaths(value.props, next.item, `${prefix}${path}/props`);
      } else if (OTHER_ITEM_SLOTS.has(key)) next = { ...inner, item: null };
      // アクションの結果を受ける列：result は、request の onFailure なら契約の失敗の見本の data、onSuccess なら見本の応答、ほかは見ない。
      if (RESULT_SLOTS.has(key) && typeof value.type === "string") {
        next = { ...next, result: value.type === "request" && key === "onFailure" ? (errorsFor(value.request, this.contract) ?? null) : null, success: value.type === "request" && key === "onSuccess" ? samplesFor(value.request, this.contract) : null };
      }
      this.walk(child as Json, at, next, expressions, prefix, depth + 1);
    }
  }

  /** 画面と、前の回で使われた部品の中身をたどる。 */
  private pass(sites: ReadonlyMap<string, CallSite>, names: readonly string[], actions: ReadonlyMap<string, ArgSamples>): void {
    this.walk(this.document, "", this.root, this.screenPaths, "", 0);
    for (const [name, definition] of Object.entries(this.actionsOf)) {
      // 呼ばれない名前の中は args を見ない（args は null）。
      this.walk(definition as Json, `/actions/${escapeToken(name)}`, { ...this.root, args: actions.get(name) ?? null }, this.screenPaths, "", 0);
    }
    for (const name of names.slice(0, MAX_COMPONENTS)) {
      const definition = this.definitionOf(name);
      const site = sites.get(name);
      if (!isObject(definition) || site === undefined) continue;
      const ownDefinition = Object.hasOwn(this.own, name);
      const scope: Scope = { ...EMPTY_SCOPE, data: site.data, failures: site.failures, args: site.args };
      this.walk(definition.body ?? null, `/components/${escapeToken(name)}/body`, scope, ownDefinition ? this.screenPaths : this.libraryPaths, ownDefinition ? "" : "(束) ", 0);
    }
  }
}
