// 画面を組む AI が読む、sdui-json-native の部品・アクション・関数・仕様・見本の参照。MCP に触らない純粋な部分。
// 中身はリポジトリの正本（能力表 schema/capabilities.json・JSON Schema・仕様 docs/spec・エディタの部品の一覧とテンプレ・
// 見本 tools/editor/samples）から毎回組み立て、ここに部品の説明を写して持たない（写すと正本とずれる）。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_PROPS, isBuiltin, NODE_SLOTS, PART_GROUPS, partInfo, STYLE_PROPS } from "../../editor/src/catalog.ts";
import { isObject, type Json, type JsonObject } from "../../editor/src/json.ts";
import { fail, ok, type Result } from "../../editor/src/result.ts";
import { TEMPLATES } from "../../editor/src/templates.ts";
import { catalogFirst, exampleSets, snippetOf, usage } from "./reference-examples.ts";
import { type ReferenceSources, REPO_ROOT } from "./reference-sources.ts";
import { specRows, specSections, specSectionsNaming } from "./reference-spec.ts";

export interface Overview {
  components: Array<{ group: string; type: string; label: string; description: string; since: string }>;
  /** どの部品にも書ける見た目の指定（仕様 12 節）。 */
  styleProps: readonly string[];
  actions: Array<{ type: string; params: string[]; since: string }>;
  functions: Array<{ name: string; args: string; since: string }>;
  /** よく使う形の組み合わせ（describe_sdui の template で中身を読む）。 */
  templates: Array<{ id: string; label: string; description: string }>;
  examples: Array<{ name: string; screens: number; app: boolean; theme: boolean; components: boolean; tests: number }>;
  spec: Array<{ id: string; title: string }>;
}

export function overview(sources: ReferenceSources): Overview {
  const since = new Map(sources.capabilities.components.map((c) => [c.type, c.since]));
  const grouped = PART_GROUPS.flatMap((group) => group.parts.map((part) => ({ group: group.title.replace(/（.*）$/, ""), type: part.type, label: part.label, description: part.description, since: since.get(part.type) ?? "0.1.0" })));
  // 一覧に無い組み込み（能力表にだけある type）も落とさない。
  const listed = new Set<string>(grouped.map((c) => c.type));
  const rest = sources.capabilities.components.filter((c) => !listed.has(c.type)).map((c) => ({ group: "その他", type: c.type, label: c.type, description: "", since: c.since }));
  return {
    components: [...grouped, ...rest],
    styleProps: STYLE_PROPS,
    actions: sources.capabilities.actions.map((a) => ({ type: a.type, params: a.params, since: a.since })),
    functions: sources.capabilities.functions.map((f) => ({ name: f.name, args: f.maxArgs === null ? `${f.minArgs}+` : f.minArgs === f.maxArgs ? `${f.minArgs}` : `${f.minArgs}〜${f.maxArgs}`, since: f.since })),
    templates: TEMPLATES.map((t) => ({ id: t.id, label: t.label, description: t.description })),
    examples: exampleSets(sources).map((s) => ({ name: s.name, screens: s.screens.length, app: s.app !== null, theme: s.theme !== null, components: s.components !== null, tests: s.tests.length })),
    spec: specSections(sources.specs["schema-v1"]).filter((s) => s.level <= 3).map(({ id, title }) => ({ id, title })),
  };
}

export type Description = Result<JsonObject>;

/** JSON Schema の nodeRules の中の、その type の決まり（props の定義・要るキー・スロット）。$ref の先の props も添える。 */
function nodeRule(defs: JsonObject, type: string): Json {
  const rules = ((defs.nodeRules as JsonObject | undefined)?.allOf ?? []) as JsonObject[];
  const rule = rules.find((r) => ((((r.if as JsonObject | undefined)?.properties as JsonObject | undefined)?.type as JsonObject | undefined)?.const) === type);
  if (rule === undefined) return null;
  const then = (rule.then ?? null) as JsonObject | null;
  const ref = ((then?.properties as JsonObject | undefined)?.props as JsonObject | undefined)?.$ref;
  const name = typeof ref === "string" ? ref.replace("#/$defs/", "") : null;
  return { rule: then, ...(name === null ? {} : { [name]: defs[name] ?? null }) };
}

/** 大きく、どの説明にも出る定義（添えない）。 */
const COMMON_DEFS = new Set(["actionList", "action", "node", "path", "statePath"]);

/** JSON Schema の action の中の、その type の決まり。$ref の先の小さな定義（alert のボタンなど）も添える。 */
function actionRule(defs: JsonObject, type: string): Json {
  const rules = ((defs.action as JsonObject | undefined)?.allOf ?? []) as JsonObject[];
  const rule = rules.find((r) => ((((r.if as JsonObject | undefined)?.properties as JsonObject | undefined)?.type as JsonObject | undefined)?.const) === type);
  if (rule === undefined) return null;
  const then = (rule.then ?? null) as Json;
  const refs = new Set<string>();
  const walk = (value: Json): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value !== null && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (key === "$ref" && typeof item === "string" && item.startsWith("#/$defs/")) refs.add(item.slice("#/$defs/".length));
        else walk(item as Json);
      }
    }
  };
  walk(then);
  const added = [...refs].filter((name) => !COMMON_DEFS.has(name) && defs[name] !== undefined).sort();
  return { rule: then, ...Object.fromEntries(added.map((name) => [name, defs[name] as Json])) };
}

/**
 * props の外（ノードの直下）に書くキー（`async` の `source`・`content` など）と、表の行が無い部品の説明の節の書き出し。
 * props を持たない部品（`async`）は、props が空で表の行も無く、何を書けばよいかがスキーマの決まりにしか出なかった。
 */
/** specText の長さの上限（文字）。 */
const SPEC_TEXT_LIMIT = 2000;

function nodeKeysOf(sources: ReferenceSources, defs: JsonObject, type: string, props: readonly string[]): JsonObject {
  const rule = nodeRule(defs, type);
  const properties = isObject(rule) && isObject(rule.rule) && isObject(rule.rule.properties) ? Object.keys(rule.rule.properties) : [];
  const keys = properties.filter((key) => key !== "props" && key !== "type");
  const required = isObject(rule) && isObject(rule.rule) && Array.isArray(rule.rule.required) ? rule.rule.required.filter((k): k is string => typeof k === "string" && k !== "props") : [];
  const out: JsonObject = {};
  if (keys.length > 0) out.nodeKeys = { keys, required, note: "props の中でなく、ノードの直下に書く（type と同じ並び）" };
  if (props.length === 0) {
    const text = sources.specs["schema-v1"];
    const lines = text.split("\n");
    const section = specSections(text).find((sec) => sec.title.endsWith(` \`${type}\``));
    if (section !== undefined) {
      const body = lines.slice(section.start + 1, section.end).join("\n").trim();
      out.specText = body.length > SPEC_TEXT_LIMIT ? `${body.slice(0, SPEC_TEXT_LIMIT)}…（続きは read_sdui_spec の section ${section.id}）` : body;
    }
  }
  return out;
}

/**
 * ノードに書けるイベント。スキーマは `^on[A-Z]` で受けるだけで部品ごとの違いを持たないので、仕様の節から書き写した表にする。
 * 名前はエディタの検査が知っている名前（`NODE_EVENTS`）と同じ（テストが突き合わせる）。
 */
export const COMMON_EVENTS: ReadonlyArray<{ name: string; when: string }> = [
  { name: "onTap", when: "押したとき（button・icon の menu と一緒には書かない。13 節）" },
  { name: "onLongPress", when: "長押ししたとき" },
  { name: "onAppear", when: "描かれたとき（出入りのたびに走る。1.1 節）" },
  { name: "onDisappear", when: "描かれなくなったとき（画面を閉じても取り消さない。1.1 節）" },
  { name: "onExpire", when: "expiresAt の締め切りに env.now が達したとき 1 回（expiresAt と組で書く。1.1 節）" },
];
const ON_CHANGE = { name: "onChange", when: "bind に書いた後（入力・選択のたび。13.1 節）" };
const PULL = { name: "onRefresh", when: "縦のとき、先頭から下へ引っ張ったとき（横では走らない。14.1 節）" };
export const COMPONENT_EVENTS: Readonly<Record<string, ReadonlyArray<{ name: string; when: string }>>> = {
  textField: [ON_CHANGE, { name: "onSubmit", when: "キーボードの確定キーを押したとき（13.1 節）" }, { name: "onBlur", when: "フォーカスが外れたとき（確定キーなら onSubmit の後。触った印に使う。13.1 節）" }],
  picker: [ON_CHANGE],
  toggle: [ON_CHANGE],
  slider: [ON_CHANGE],
  datePicker: [ON_CHANGE],
  calendar: [ON_CHANGE],
  pager: [{ name: "onChange", when: "めくって止まったページが変わり、bind に番号を書いた後（14.3 節）" }],
  list: [PULL, { name: "onEndReached", when: "末尾から endThreshold 個のどれかが描かれたとき（14.1 節）" }, { name: "onStartReached", when: "先頭から startThreshold 個のどれかが描かれたとき（14.1 節）" }, { name: "onReorder", when: "props.reorder で行を並べ替え、bind に新しい配列を書いた後（item は動かした項目、index は新しい番号。14.1 節）" }],
  grid: [PULL, { name: "onEndReached", when: "末尾から endThreshold 個のどれかが描かれたとき（14.1 節）" }, { name: "onStartReached", when: "先頭から startThreshold 個のどれかが描かれたとき（14.1 節）" }],
  scroll: [PULL],
  panel: [{ name: "onDismiss", when: "使う人が閉じたとき（外を押す・払う。13 節）" }],
  text: [{ name: "onLink", when: "format: markdown のリンクを押したとき（link で URL を読む）" }],
  markdown: [{ name: "onLink", when: "リンクを押したとき（link で URL を読む）" }],
  html: [{ name: "onLink", when: "リンクを押したとき（link で URL を読む）" }],
  map: [{ name: "onPinTap", when: "ピンを押したとき（押したピンを読める）" }],
  table: [{ name: "onRowTap", when: "データの行を押したとき（item で JSON に書いた行、index で rows の中の番号を読める）" }],
  swipeCards: [{ name: "onSwipeLeft", when: "左へ払い切ったとき（item・index を読める。14.4 節）" }, { name: "onSwipeRight", when: "右へ払い切ったとき（14.4 節）" }],
};

/** 部品の詳しい説明。 */
export function describeComponent(sources: ReferenceSources, type: string): Description {
  const entry = sources.capabilities.components.find((c) => c.type === type);
  if (entry === undefined) return fail(`組み込みの部品「${type}」は無い（sdui_overview の components を見る。アプリのカスタムコンポーネントはアプリの能力宣言で決まる）`);
  const info = partInfo(type);
  const defs = (sources.schema.$defs ?? {}) as JsonObject;
  const used = usage(sources).components.get(type) ?? [];
  const icons = type === "icon" ? iconNames() : null;
  const builtin = isBuiltin(type) ? type : null;
  return ok({
    type,
    label: info?.label ?? type,
    description: info?.description ?? "",
    since: entry.since,
    props: entry.props,
    editorProps: builtin === null ? [] : [...COMPONENT_PROPS[builtin]],
    slots: builtin === null ? [] : [...(NODE_SLOTS[builtin] ?? [])],
    styleProps: "どの部品にも書ける（sdui_overview の styleProps、仕様 12 節）",
    enums: sources.capabilities.enums.filter((e) => e.component === type).map((e) => ({ prop: e.prop ?? null, values: e.values })),
    additions: sources.capabilities.additions.filter((a) => a.component === type),
    schema: nodeRule(defs, type),
    spec: specRows(sources, type, ["13", "14"]),
    specSections: specSectionsNaming(sources, type),
    ...nodeKeysOf(sources, defs, type, entry.props),
    events: { own: [...(COMPONENT_EVENTS[type] ?? [])], common: [...COMMON_EVENTS], note: "イベントは props の中でなく、ノードの直下に書く（値はアクション列）" },
    examples: catalogFirst(used, type).slice(0, 10),
    snippet: snippetOf(sources, used, type),
    ...(icons === null ? {} : { iconNames: icons, iconNote: "塗りつぶしの絵は名前の末尾に .fill を付けて指す（heart.fill など）。一覧は付けない名前だけ" }),
  });
}

/** アクションの詳しい説明。 */
export function describeAction(sources: ReferenceSources, type: string): Description {
  const entry = sources.capabilities.actions.find((a) => a.type === type);
  if (entry === undefined) return fail(`組み込みのアクション「${type}」は無い（sdui_overview の actions を見る）`);
  const used = usage(sources).actions.get(type) ?? [];
  return ok({
    type,
    since: entry.since,
    params: entry.params,
    example: entry.example,
    schema: actionRule((sources.schema.$defs ?? {}) as JsonObject, type),
    enums: sources.capabilities.enums.filter((e) => e.action === type).map((e) => ({ param: e.param ?? null, values: e.values })),
    additions: sources.capabilities.additions.filter((a) => a.action === type),
    spec: specRows(sources, type, ["1.3", "9", "10", "11"]),
    specSections: specSectionsNaming(sources, type),
    examples: used.slice(0, 10),
  });
}

/** 式の関数の詳しい説明。 */
export function describeFunction(sources: ReferenceSources, name: string): Description {
  const entry = sources.capabilities.functions.find((f) => f.name === name);
  if (entry === undefined) return fail(`組み込みの関数「${name}」は無い（sdui_overview の functions を見る）`);
  return ok({
    name,
    minArgs: entry.minArgs,
    maxArgs: entry.maxArgs,
    since: entry.since,
    example: entry.example ?? null,
    additions: sources.capabilities.additions.filter((a) => a.function === name),
    spec: specRows(sources, name, ["5.4"]),
    note: "式の書き方は仕様 3 節（${} の埋め込み）と 5 節（式言語）",
  });
}

/** テンプレ（よく使う形の組み合わせ）の中身。 */
export function describeTemplate(id: string): Description {
  const template = TEMPLATES.find((t) => t.id === id);
  if (template === undefined) return fail(`テンプレ「${id}」は無い（sdui_overview の templates を見る）`);
  return ok({ id: template.id, label: template.label, description: template.description, node: template.node });
}

/** アプリの材料の書式（check_sdui などに渡すもの）。 */
export const FORMATS = ["app-capabilities", "data-contract"] as const;

/** 見本の契約から返す応答の数（長い見本は先頭だけ。全部は read_sdui_example の contract）。 */
const FORMAT_EXAMPLE_RESPONSES = 3;

/**
 * アプリの材料の書式：JSON Schema（schema/<名前>.schema.json）と、見本（examples/shared の宣言・契約）。
 * どちらも正本をそのまま返す（ここに書式を写さない）。
 */
export function describeFormat(name: string): Description {
  if (!(FORMATS as readonly string[]).includes(name)) return fail(`書式「${name}」は無い（${FORMATS.join("・")} のどれか）`);
  const schema = JSON.parse(readFileSync(join(REPO_ROOT, "schema", `${name}.schema.json`), "utf8")) as JsonObject;
  const exampleFile = name === "app-capabilities" ? "capabilities.json" : "data-contract.json";
  const raw = JSON.parse(readFileSync(join(REPO_ROOT, "examples", "shared", exampleFile), "utf8")) as JsonObject;
  const { $schema: _ignored, ...example } = raw;
  const responses = example.responses;
  const trimmed = Array.isArray(responses) && responses.length > FORMAT_EXAMPLE_RESPONSES ? { ...example, responses: responses.slice(0, FORMAT_EXAMPLE_RESPONSES) } : example;
  const usedBy =
    name === "app-capabilities"
      ? "check_sdui の capabilities"
      : "check_sdui・run_sdui_screen_tests・explore_sdui_screen・render_sdui_screen の data";
  return ok({
    format: name,
    usedBy,
    keys: Object.keys((schema.properties ?? {}) as JsonObject).filter((k) => k !== "$schema"),
    schema,
    example: trimmed,
    ...(trimmed !== example ? { exampleNote: `見本の応答は先頭 ${FORMAT_EXAMPLE_RESPONSES} つだけ（全部は read_sdui_example の name contract）` } : {}),
  });
}

let cachedIcons: string[] | null = null;

/** アイコンの名前（仕様 13.5 節の表 schema/icons.json）。 */
function iconNames(): string[] {
  if (cachedIcons === null) {
    const table = JSON.parse(readFileSync(join(REPO_ROOT, "schema", "icons.json"), "utf8")) as { icons?: Record<string, unknown> | Array<{ name?: string }> };
    const icons = table.icons ?? {};
    cachedIcons = Array.isArray(icons) ? icons.map((i) => i.name).filter((n): n is string => typeof n === "string") : Object.keys(icons);
  }
  return cachedIcons;
}
