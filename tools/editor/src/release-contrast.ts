// 公開の前の検査のうち、文字・アイコンの色が、すぐ後ろに塗った地の色とほとんど同じで見えないものを見つける純粋な関数
// （release-check.ts から呼ぶ）。
//
// 見本のスクショのテストは「地に溶けた文字・アイコン」を絵で見つけるが、配信する画面には絵が無い。テーマを渡したときだけ、
// text・icon・button の props.color を、いちばん近い祖先（自分を含む）の props.background と比べ、見本のスクショのテストの
// 「見分けられる色」（ContrastCheck.distinguishable）と同じ決まりで見分けられなければ知らせる：明るさの比（WCAG のコントラスト比）が
// 1.5 未満で、赤・緑・青のどれの差も 48（0〜255）以下。テーマの明るい色・暗い色の両方で比べる（appearance が light / dark ならその片方）。
// 誤って知らせないよう、決まらないものは見ない：
// - 色・地はトークン（`@color/名前`）か `#RRGGBB`・`#RRGGBBAA`（透けた色は後ろの地に重ねて比べる。透けた地の後ろが分からなければ見ない）。
//   グラデーションの地は、使う色のどの上でも見えないときだけ知らせる。式の地は見ない。
// - 色が式なら、分かれ道が返す文字の定数（`?`・`:`・`??` のすぐ後ろ）を 1 つずつ比べる（地は式でないときだけ）。
// - stack の 2 つ目からの子と、重ねる差し込み口（leftOverlay・rightOverlay）の中は、後ろに何が描かれるか分からないので見ない。
// - 祖先に地が無い文字は、端末の画面の地（ライトで白・ダークで黒）で比べる。コンポーネントの中は、置く所の地が分からないので見ない。opacity は見ない（下げるだけなので）。
// - 色を書いていない文字・アイコンは、端末の既定の色（ライトで黒・ダークで白）で比べる。白い地だけを書いたカードの文字は、ダークの端末で消える。
// - 名前付きのスタイル（props.style）とテーマの defaults・ボタンの組み込みの既定（15 節）は、重ねた後の地と色で比べる。読めないスタイルなら見ない。
// そのほかに、濃い地の上の濃い色（紺の上の黒など）・薄い地の上の薄い色（薄い黄色の上の白など）も知らせる。色の差は大きくても文字は読めない。

import { themeOnScreen } from "./appearance.ts";
import { componentName } from "./component-type.ts";
import { componentsOf, declaredArgs } from "./components.ts";
import { escapeToken, isObject, type Json, type JsonObject, objectOf, propsOf, visitObjects } from "./json.ts";
import { NODE_SLOTS } from "./release-types.ts";

export interface ContrastIssue {
  path: string;
  message: string;
  /** 片方の見た目でだけ見えないとき、その見た目。両方（か、使う見た目の全部）なら null。 */
  mode: "light" | "dark" | null;
}

/** これより比が小さく、色の差も [MAX_CHANNEL_DIFF] 以下なら「見分けられない」（文字の読みやすさの基準 4.5 ではなく、溶けているかだけ）。 */
export const MIN_CONTRAST = 1.5;
/** 赤・緑・青のどれかの差（0〜255）がこれを超えれば、比が小さくても見分けられる（色相の違う同じ明るさの色）。 */
export const MAX_CHANNEL_DIFF = 48;

type Rgba = { r: number; g: number; b: number; a: number };
type Modes = { light: Rgba | null; dark: Rgba | null };
/** 色を書いていない文字・アイコンの色（iOS の label・Android の onSurface に近い黒と白）。 */
const DEFAULT_INK: Modes = { light: { r: 0, g: 0, b: 0, a: 1 }, dark: { r: 1, g: 1, b: 1, a: 1 } };
/** 色を書いていないとき、既定の色で描く部品。 */
const INKED = new Set(["text", "icon", "button", "markdown", "html", "table", "textField", "toggle", "picker", "datePicker"]);
/** テーマの defaults.button が無いときのボタン（15.2 節。塗りの色は OS で違うが、どちらも白い文字が読める濃さ）。 */
const STANDARD_BUTTON_LOOK: JsonObject = { background: "#6750A4", color: "#FFFFFF" };
/** 地の色の候補（どれも透けていない）。1 つなら分かっている色、いくつもあれば、透けた地を黒と白に重ねた両端やグラデーションの色。null は分からない。 */
type Ground = readonly Rgba[] | null;
type Grounds = { light: Ground; dark: Ground };

const MAX_DEPTH = 256;
/** 中に自分では何も描かない箱の部品（塗りだけで印になる。スクショのテストの FillCheck と同じ）。 */
const BOXES = new Set(["column", "row", "stack"]);
const BRANCH_LITERAL = /(?:\?\??|:)\s*(['"])([^'"]*)\1/g;
/** 後ろに何が重なるか分からない差し込み口。 */
const OVERLAY_SLOTS = new Set(["leftOverlay", "rightOverlay"]);

function parseHex(value: string): Rgba | null {
  const m = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(value.trim());
  if (m === null) return null;
  const hex = m[1] ?? "";
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: m[2] === undefined ? 1 : parseInt(m[2], 16) / 255 };
}

/** 色 [value] が、アプリの使う見た目（ライト・ダーク）の全部で決まるか。テーマに無い名前・片方だけの色は決まらない。 */
export function resolvesColor(value: string, theme: Json): boolean {
  if (!isObject(theme)) return false;
  const found = resolve(value, objectOf(theme.colors));
  return found !== null && usedModes(theme).every((mode) => found[mode] !== null);
}

/** アプリの使う見た目。テーマの appearance が light・dark ならその 1 つ、ほかは両方。 */
function usedModes(theme: JsonObject): Array<"light" | "dark"> {
  return theme.appearance === "light" || theme.appearance === "dark" ? [theme.appearance] : ["light", "dark"];
}

/** トークンか #RRGGBB を、明るい・暗い色にする。読めないものは null。 */
function resolve(value: string, colors: Readonly<Record<string, Json>>): Modes | null {
  const token = /^@color\/(.+)$/.exec(value);
  if (token === null) {
    const rgba = parseHex(value);
    return rgba === null ? null : { light: rgba, dark: rgba };
  }
  const entry = colors[token[1] ?? ""];
  if (typeof entry === "string") {
    const rgba = parseHex(entry);
    return rgba === null ? null : { light: rgba, dark: rgba };
  }
  if (!isObject(entry)) return null;
  const light = typeof entry.light === "string" ? parseHex(entry.light) : null;
  const dark = typeof entry.dark === "string" ? parseHex(entry.dark) : null;
  return light === null && dark === null ? null : { light, dark };
}

const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (c: Rgba): number => 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);

/** 透けた色を地に重ねた色。 */
const over = (top: Rgba, under: Rgba): Rgba => ({
  r: top.r * top.a + under.r * (1 - top.a),
  g: top.g * top.a + under.g * (1 - top.a),
  b: top.b * top.a + under.b * (1 - top.a),
  a: 1,
});

const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };

/** 端末の画面の地（iOS の systemBackground）。 */
const WINDOW: Grounds = { light: [WHITE], dark: [BLACK] };

/** 塗り [background] の色。グラデーションは、どの色の上でも見えないときだけ知らせるので、使う色の全部。 */
function fillColors(background: Json): Json[] {
  if (!isObject(background)) return [background];
  const gradient = background.linear ?? background.radial;
  return isObject(gradient) && Array.isArray(gradient.colors) ? gradient.colors : [];
}

/** 地の色を、その後ろの地に重ねた色。透けていて後ろが分からなければ、後ろが黒のときと白のときの両方。 */
function onGround(ground: Rgba | null, behind: Ground | undefined): Ground {
  if (ground === null) return null;
  return ground.a === 1 ? [ground] : (behind ?? [BLACK, WHITE]).map((under) => over(ground, under));
}

/** WCAG のコントラスト比（1〜21）。 */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const a = luminance(over(fg, bg));
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** スクショのテストの ContrastCheck.distinguishable と同じ決まりで、地の上の色を見分けられるか。 */
export function distinguishable(fg: Rgba, bg: Rgba): boolean {
  const top = over(fg, bg);
  const diff = Math.max(Math.abs(top.r - bg.r), Math.abs(top.g - bg.g), Math.abs(top.b - bg.b)) * 255;
  return diff > MAX_CHANNEL_DIFF || contrastRatio(fg, bg) >= MIN_CONTRAST;
}

/**
 * 濃い地の上の濃い色（紺の上の黒など）か、薄い地の上の薄い色（薄い黄色の上の白など）か。色の差はあっても、文字としては読めない。
 * 薄いほうは、白い地の黄色い星（比 1.4 ほど）を言わないよう、比を低く見る。
 */
function sameShade(fg: Rgba, bg: Rgba): boolean {
  const [ink, ground, ratio] = [luminance(over(fg, bg)), luminance(bg), contrastRatio(fg, bg)];
  return (ink < 0.05 && ground < 0.05 && ratio < 1.5) || (ink > 0.5 && ground > 0.5 && ratio < 1.3);
}

/** null でないキーだけ（null は書いていないのと同じ）。 */
const written = (props: Readonly<Record<string, Json>>): JsonObject => Object.fromEntries(Object.entries(props).filter(([, value]) => value !== null));

/** 自分の色で文字・絵を描く部品か。色を持つまとまり（spans）と、何も描かない空の文字は見ない。 */
function drawsWords(type: Json | undefined, props: Readonly<Record<string, Json>>): boolean {
  if (type === "icon") return typeof props.name === "string";
  if (type === "table" || type === "textField" || type === "picker" || type === "datePicker") return true;
  if (type === "toggle") return typeof props.label === "string" && props.label !== "";
  if (type === "button") return typeof props.title === "string" && props.title !== "";
  return typeof props.text === "string" && props.text !== "" && !Array.isArray(props.spans);
}

/** 塗りの箱が印になっているか：中に何も置かず、塗りが 1 色で、縁があるなら縁も色が決まるもの。塗りと縁の色を返す。 */
function markColors(node: Readonly<Record<string, Json>>): string[] | null {
  if (typeof node.type !== "string" || !BOXES.has(node.type) || !isObject(node.props)) return null;
  if (Array.isArray(node.children) && node.children.length > 0) return null;
  const { background, border } = node.props;
  if (typeof background !== "string" || background.includes("${")) return null;
  if (border === undefined || border === null) return [background];
  return isObject(border) && typeof border.color === "string" && !border.color.includes("${") ? [background, border.color] : null;
}

/** 色の書き方から、比べる色の文字（式なら分かれ道の文字の定数）。 */
function colorLiterals(value: Json | undefined): string[] {
  if (typeof value !== "string" || value === "") return [];
  if (!value.includes("${")) return [value];
  return [...value.matchAll(BRANCH_LITERAL)].map((m) => m[2] ?? "").filter((s) => s !== "" && !s.includes("${"));
}

/**
 * 塗っただけの箱（色の丸・点・下線など。中に何も置かないもの）のうち、塗りも縁も後ろの地に溶けて見えないものを返す（#763 の色の丸）。
 * 薄い区切り線のように、わざと地に近い色で塗ることもあるので、公開の前の検査では知らせず、見本の画面のテストだけが使う。
 */
export function checkFills(document: Json, theme: Json): ContrastIssue[] {
  return check(document, theme, undefined, "fills");
}

/**
 * 画面ドキュメント（か部品の束）の中で、地に溶けて見えない文字・アイコンの色を返す。theme はテーマ（colors と appearance を読む）。
 * [ratio] を渡すと、溶けているかでなく、明るさの比がそれより小さい色を返す（読みやすい色を選ぶのに使う）。
 * [onWindow] を false にすると、body の後ろを端末の画面の地とみなさない（コンポーネントの中身だけを渡すとき）。
 */
export function checkContrast(document: Json, theme: Json, ratio?: number, onWindow = true): ContrastIssue[] {
  return check(document, theme, ratio, "texts", onWindow);
}

function check(document: Json, theme: Json, ratio: number | undefined, what: "texts" | "fills", onWindow = false): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  const seen = (fg: Rgba, bg: Rgba) => (ratio === undefined ? distinguishable(fg, bg) && (what === "fills" || !sameShade(fg, bg)) : contrastRatio(fg, bg) >= ratio);
  if (!isObject(theme)) return issues;
  const colors = objectOf(theme.colors);
  // 画面で決めた見た目（navigation.appearance）が、アプリの見た目に勝つ。
  const drawn = themeOnScreen(theme, document);
  const modes = usedModes(objectOf(drawn));

  /** 名前付きのスタイル（1 つか配列）を重ねた見た目。読めない名前・式があれば null。 */
  const styleOf = (value: Json | undefined): JsonObject | null => {
    const merged: JsonObject = {};
    for (const name of Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]) {
      const found = typeof name === "string" && name.startsWith("@style/") && isObject(theme.styles) ? theme.styles[name.slice(7)] : undefined;
      if (!isObject(found)) return null;
      Object.assign(merged, written(found));
    }
    return merged;
  };
  /** 既定・名前付きのスタイル・自分の props を重ねた見た目。スタイルを読めなければ null。 */
  const lookOf = (node: Readonly<Record<string, Json>>): JsonObject | null => {
    const type = String(node.type);
    const given = isObject(theme.defaults) ? theme.defaults[type] : undefined;
    const base = given !== undefined && given !== null ? styleOf(given) : type === "button" ? STANDARD_BUTTON_LOOK : {};
    const props = propsOf(node);
    const named = styleOf(props.style);
    return base === null || named === null ? null : { ...base, ...named, ...written(props) };
  };

  /** 地（自分の background か、祖先から受けた地）。null は分からない。 */
  const ownBackground = (node: Readonly<Record<string, Json>>, inherited: Grounds | null): Grounds | null => {
    const look = lookOf(node);
    if (look === null || (look.material ?? null) !== null) return null;
    const bg = look.background;
    if (bg === undefined || bg === null) return inherited;
    const own = fillColors(bg).map((color) => (typeof color !== "string" || color.includes("${") ? null : resolve(color, colors)));
    const groundOf = (mode: "light" | "dark"): Ground => {
      const grounds = own.map((color) => onGround(color?.[mode] ?? null, inherited?.[mode]));
      return grounds.length === 0 || grounds.includes(null) ? null : grounds.flatMap((ground) => ground ?? []);
    };
    return { light: groundOf("light"), dark: groundOf("dark") };
  };

  const checkNode = (node: Readonly<Record<string, Json>>, path: string, bg: Grounds | null): void => {
    if (bg === null || !isObject(node.props) || !INKED.has(String(node.type))) return;
    // 使えなくした部品は、わざと薄く見せる。
    if (node.props.disabled === true) return;
    const ink = lookOf(node)?.color ?? null;
    const plain = ink === null && drawsWords(node.type, node.props);
    for (const literal of plain ? [""] : colorLiterals(ink ?? undefined)) {
      const fg = plain ? DEFAULT_INK : resolve(literal, colors);
      if (fg === null) continue;
      // 候補のどれかで見分けられるなら知らせない（間違って知らせない）。
      const unseen = modes.flatMap((mode) => {
        const f = fg[mode];
        const b = bg[mode];
        return f === null || b === null || b.some((ground) => seen(f, ground)) ? [] : [{ mode, best: Math.max(...b.map((ground) => contrastRatio(f, ground))) }];
      });
      const first = unseen[0];
      if (first === undefined) continue;
      // どちらの見た目でも見えないときは、見た目を言わない（片方だけの問題に見えてしまう）。
      const mode = unseen.length < modes.length ? first.mode : null;
      const where = mode !== null ? `（${mode === "light" ? "明るい" : "暗い"}テーマ）` : "";
      issues.push({
        path: `${path}/props/color`,
        message: `色 ${plain ? "（書いていないので端末の既定の色）" : literal} が後ろの地とほとんど同じで見えない${where}（明るさの比 ${first.best.toFixed(2)}・色の差も小さい）。文字・アイコンの色か地の色を変える`,
        mode,
      });
    }
  };

  /** 印の塗りと縁の両方が、後ろの地 [bg] に溶けているか。 */
  const checkFill = (node: Readonly<Record<string, Json>>, path: string, bg: Grounds | null): void => {
    const marks = bg === null ? null : markColors(node);
    if (bg === null || marks === null) return;
    const colorsOfMark = marks.map((value) => resolve(value, colors));
    const fill = colorsOfMark[0] ?? null;
    // 透けた塗りは、地に薄く重ねて見せるもの（FillCheck と同じく見ない）。
    if (fill === null || modes.some((mode) => fill[mode]?.a !== 1)) return;
    // どの見た目でも地とまったく同じ色の、縁の無い箱は、見せるためでない隙間。
    const same = (a: Rgba, b: Rgba) => a.r === b.r && a.g === b.g && a.b === b.b;
    if (marks.length === 1 && modes.every((mode) => bg[mode]?.every((ground) => same(ground, fill[mode] as Rgba)) === true)) return;
    for (const mode of modes) {
      const ground = bg[mode];
      const lost = (mark: Modes | null) => {
        const color = mark?.[mode] ?? null;
        return color !== null && ground !== null && !ground.some((under) => seen(color, under));
      };
      if (!colorsOfMark.every(lost)) continue;
      issues.push({ path: `${path}/props/background`, message: `塗り ${marks.join("・縁 ")} が後ろの地とほとんど同じで見えない（${mode === "light" ? "明るい" : "暗い"}テーマ）`, mode });
    }
  };

  const visit = (value: Json, path: string, behind: Grounds | null, depth: number): void => {
    if (depth > MAX_DEPTH || !isObject(value)) return;
    // パネルは画面の上に重ねて出るので、置いた所の地ではなく、OS のシートの地（画面の地とほぼ同じ）に載る。
    const bg = value.type === "panel" ? WINDOW : behind;
    const here = typeof value.type === "string" ? ownBackground(value, bg) : bg;
    if (typeof value.type === "string") {
      if (what === "texts") checkNode(value, path, here);
      else checkFill(value, path, bg);
    }
    for (const [key, child] of Object.entries(value)) {
      const at = `${path}/${escapeToken(key)}`;
      if (key === "children" && Array.isArray(child)) {
        // stack の 2 つ目からの子は、前の子の上に重なる（後ろが地とは限らない）。
        child.forEach((item, i) => visit(item as Json, `${at}/${i}`, value.type === "stack" && i > 0 ? null : here, depth + 1));
      } else if (OVERLAY_SLOTS.has(key)) {
        visit(child as Json, at, null, depth + 1);
      } else if (NODE_SLOTS.has(key)) {
        visit(child as Json, at, here, depth + 1);
      }
    }
  };

  if (!isObject(document)) return issues;
  if (isObject(document.body)) visit(document.body, "/body", onWindow ? WINDOW : null, 0);
  if (isObject(document.components)) {
    for (const [name, component] of Object.entries(document.components)) {
      if (isObject(component) && isObject(component.body)) visit(component.body, `/components/${escapeToken(name)}/body`, null, 0);
    }
  }
  return issues;
}

const COLOR_WRITTEN = /^(?:#[0-9a-f]{6}(?:[0-9a-f]{2})?|@color\/.+)$/i;

/**
 * 使う所で色を渡した部品（「お知らせのバナー」の地の色など）のうち、その色のせいで中の文字が地に溶けるもの。部品の中の色はふだん
 * 決まらない（`checkContrast` は見ない）ので、渡した色を当てはめてから見る。色を渡していない所は、部品を作った人の決めた色なので見ない。
 */
export function checkComponentColors(document: Json, theme: Json, library: Json): ContrastIssue[] {
  const table = { ...componentsOf(library), ...componentsOf(document) };
  const issues: ContrastIssue[] = [];
  visitObjects(document, (use, at) => {
    const definition = table[componentName(use.type) ?? ""];
    const given = Object.entries(objectOf(use.args)).filter(([, value]) => typeof value === "string" && COLOR_WRITTEN.test(value));
    const [first] = given;
    if (!isObject(definition) || first === undefined) return;
    const args = { ...declaredArgs(definition), ...Object.fromEntries(given) };
    const body = withArgs(definition.body ?? null, args);
    const [issue] = checkContrast({ body }, theme, undefined, false);
    if (issue !== undefined) issues.push({ ...issue, message: `${issue.message}（部品に渡した色）`, path: `${at}/args/${escapeToken(first[0])}` });
  });
  return issues;
}

/** 部品の中身の、引数をそのまま使う所（`${args.名前}`）を、渡した値にしたもの。 */
function withArgs(value: Json, args: JsonObject): Json {
  if (typeof value === "string") {
    const name = /^\$\{\s*args\.(\w+)\s*\}$/.exec(value)?.[1];
    return name === undefined || typeof args[name] !== "string" ? value : args[name];
  }
  if (Array.isArray(value)) return value.map((item) => withArgs(item, args));
  return isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withArgs(item, args)])) : value;
}
