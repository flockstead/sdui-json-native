// 「コンポーネントにする」とき、中の文字・写真・タップして移る画面を、使う所ごとに変えられる引数にする。
// 引数にしないと、2 つ目を置いても同じ文字しか出せず、使い回せない。元の値は引数の既定値にもするので、見た目は変わらない。
// React に触れない。

import { sentCodes, wordReplaced } from "./copy-link.ts";
import { walkDocument } from "./release-types.ts";
import { stepBadges } from "./step-numbers.ts";
import { copyObject, isObject, type Json, type JsonObject, put, unset } from "./json.ts";
import { questionRole } from "./question-items.ts";
import { componentName } from "./component-type.ts";

/** 引数にする数の上限。大きな節をまるごとコンポーネントにしたとき、右の欄が何十行にもならないように、上から順にここまで。 */
export const MAX_CHANGEABLE = 12;

/** 見出しとみなす文字の大きさ（太字のとき・太さによらないとき）。 */
const BOLD_TITLE = 17;
const LARGE_TITLE = 20;
const BOLD: ReadonlySet<Json> = new Set<Json>(["semibold", "bold", "heavy", "black", 600, 700, 800, 900]);

/** そのまま引数に移せる、決まった文字か（式を含む文字は、引数の既定値では評価されないので移さない）。 */
const isPlain = (value: Json | undefined): value is string => typeof value === "string" && value.trim() !== "" && !value.includes("${");

/** 文字の部品を見出しと呼ぶか。 */
function isTitle(props: JsonObject): boolean {
  if (props.accessibilityHeading === true) return true;
  const size = typeof props.fontSize === "number" ? props.fontSize : 0;
  return size >= LARGE_TITLE || (size >= BOLD_TITLE && props.fontWeight !== undefined && BOLD.has(props.fontWeight));
}

/** 部品に出る文字から作る引数の名前。 */
const TEXT_NAMES: ReadonlySet<string> = new Set(["title", "text", "description", "question", "answer", "copyText"]);

/** 並び [children] の、見出しと、そのすぐ下の薄く小さい説明（一覧の行・手順など）の組。部品 → 引数の名前。 */
function captioned(children: readonly Json[]): Map<Json, string> {
  const names = new Map<Json, string>();
  const propsOf = (node: Json | undefined): JsonObject | null => (isObject(node) && node.type === "text" && isObject(node.props) ? node.props : null);
  children.forEach((node, i) => {
    const [above, below] = [propsOf(children[i - 1]), propsOf(node)];
    if (above === null || below === null || typeof above.fontSize !== "number" || typeof below.fontSize !== "number") return;
    if (names.has(children[i - 1] as Json) || below.fontSize >= above.fontSize || typeof below.opacity !== "number" || below.opacity >= 1 || typeof above.opacity === "number") return;
    names.set(children[i - 1] as Json, "title");
    names.set(node, "description");
  });
  return names;
}

/** 中の「文字をコピーする」手順が写す文字（クーポンのコードなど）。 */
function copiedTexts(body: JsonObject): Set<Json> {
  const found = new Set<Json>();
  walkDocument({ body }, { node: () => undefined, action: (action) => void (action.type === "copy" && isPlain(action.text) && found.add(action.text)) });
  return found;
}

/**
 * 部品の props のうち引数にするキーと、引数の名前。太字・リンクの記法（markdown）は、埋め込んだ値では読まれない（仕様 13.6 節）
 * ので、引数にすると書式が消える。範囲ごとの文字（spans）があれば text は描かれない。
 * 読み上げの文が別に書いてあるものも、見える文字だけ変えると食い違うので、そのままにする。
 */
function changeableProps(type: string, props: JsonObject): Array<{ key: string; name: string }> {
  if (!unset(props.accessibilityLabel)) return [];
  switch (type) {
    case "text":
      if (!(unset(props.format) || props.format === "plain") || !unset(props.spans)) return [];
      return [{ key: "text", name: isTitle(props) ? "title" : "text" }];
    case "button":
      return [{ key: "title", name: "buttonTitle" }];
    case "image":
      // 写真を替えたら、読み上げの説明も替えられるように。
      return [{ key: "url", name: "image" }, { key: "alt", name: "alt" }];
    case "video":
      return [{ key: "url", name: "video" }, { key: "alt", name: "alt" }];
    default:
      return [];
  }
}

/**
 * QR コード・バーコードの中身も引数にする（[add]。隣に同じ番号の文字があれば、その引数を使う）。
 * 引数にした文字と同じ文字をコピーする手順は、同じ引数を写すようにする（クーポンのコード。片方だけ変わると、お客さんには新しいコードが
 * 見えて、コピーされるのは古いコードになる）。隣の文字と同じ読み上げの名前（設定の行のスイッチ）も、同じ引数にする。[texts] は部品の文字から作った引数。同じ文字の引数が 2 つあれば、どちらか決まらないので写さない。
 */
function withLinkedTexts(value: Json, texts: ReadonlyArray<readonly [string, Json]>, add: (base: string, value: string) => string | null, depth = 0): Json {
  if (depth > 128) return value;
  if (Array.isArray(value)) return value.map((child) => withLinkedTexts(child, texts, add, depth + 1));
  if (!isObject(value)) return value;
  const read = (written: Json | undefined): string | null => {
    const [only, more] = isPlain(written) ? texts.filter(([, text]) => text === written) : [];
    return only === undefined || more !== undefined ? null : "${args." + only[0] + "}";
  };
  const next = copyObject(value);
  if (value.type === "copy") {
    const text = read(value.text);
    if (text !== null) put(next, "text", text);
    return next;
  }
  const spoken = isObject(value.props) ? read(value.props.accessibilityLabel) : null;
  if (spoken !== null) put(next, "props", { ...(value.props as JsonObject), accessibilityLabel: spoken });
  if ((value.type === "qrCode" || value.type === "barcode") && isObject(value.props) && isPlain(value.props.value)) {
    const code = read(value.props.value) ?? add("code", value.props.value);
    if (code !== null) put(next, "props", { ...(next.props as JsonObject), value: code });
  }
  for (const [key, child] of Object.entries(value)) if (!["props", "args", "data", "state"].includes(key) && typeof child === "object" && child !== null) put(next, key, withLinkedTexts(child, texts, add, depth + 1));
  if (value.type === "navigate" && isObject(value.params)) {
    // 札のことばで探す画面を開く手順。札だけ変わると、前のことばで探す。
    const passed = Object.entries(value.params).map(([key, written]) => {
      const [only, more] = texts.filter(([, text]) => wordReplaced(written, text as string, "") !== null);
      return [key, only === undefined || more !== undefined ? written : wordReplaced(written, only[1] as string, "${args." + only[0] + "}")] as const;
    });
    put(next, "params", Object.fromEntries(passed) as JsonObject);
  }
  // サーバに渡すクーポンのコードも、コピーする文字と同じ。
  const codes = Object.entries(sentCodes(value)).flatMap(([key, code]) => {
    const text = read(code);
    return text === null ? [] : [[key, text] as const];
  });
  if (codes.length > 0) {
    const request = value.request as JsonObject;
    put(next, "request", { ...request, params: { ...(request.params as JsonObject), ...Object.fromEntries(codes) } });
  }
  return next;
}

/**
 * コンポーネントの中身 [body] の、決まった文字・ボタンの文字・写真・動画・コード・行き先（渡す値の無い navigate と、開くリンク）を引数にする。
 * [reserved] はもう使っている引数の名前。返す args は、引数の名前と元の値（既定値にも、元の場所で渡す値にも使う）。
 */
export function liftChangeable(body: JsonObject, reserved: Iterable<string> = []): { body: JsonObject; args: JsonObject } {
  const args: JsonObject = {};
  const taken = new Set(reserved);
  const texts: Array<readonly [string, Json]> = [];
  const add = (base: string, value: string): string | null => {
    if (Object.keys(args).length >= MAX_CHANGEABLE) return null;
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base}${i}`;
    taken.add(name);
    put(args, name, value);
    if (TEXT_NAMES.has(base)) texts.push([name, value]);
    return "${args." + name + "}";
  };
  /** タップしたときの列の、行き先。値を渡す・結果を受け取る画面は、行き先だけ変えても動かないので、そのままにする。 */
  const tapped = (steps: Json): Json =>
    isObject(steps)
      ? ((tapped([steps]) as Json[])[0] ?? steps)
      : !Array.isArray(steps)
      ? steps
      : steps.map((step) => {
          if (isObject(step) && step.type === "openURL" && isPlain(step.url)) {
            const link = add("link", step.url);
            return link === null ? step : { ...step, url: link };
          }
          if (!isObject(step) || step.type !== "navigate" || !isPlain(step.route) || !unset(step.params) || !unset(step.onResult)) return step;
          const read = add("route", step.route);
          if (read === null) return step;
          const next = copyObject(step);
          put(next, "route", read);
          return next;
        });
  const copied = copiedTexts(body);
  const badges = new Set<Json>();
  const names = new Map<Json, string>();
  // 一覧の行の決まった文字（「売り切れ」など）が、いくつもの一覧にあるときは 1 つの欄にする（別々だと、どれがどの一覧か分からない）。
  const inRows = new Map<string, string>();
  const visit = (value: Json, depth: number, outer: string | null = null, row = false): Json => {
    if (depth > 128) return value;
    if (Array.isArray(value)) {
      for (const badge of stepBadges(value)) badges.add(badge);
      for (const [node, name] of captioned(value)) names.set(node, name);
    }
    // 手順の番号は、並びの順で決まる（書き換える文字ではない）。
    if (badges.has(value)) return value;
    if (Array.isArray(value)) return value.map((child) => visit(child, depth + 1, outer, row));
    // 中で使うコンポーネントに渡す値は、そのコンポーネントの引数なのでそのまま。
    if (!isObject(value) || componentName(value.type) !== null) return value;
    const next = copyObject(value);
    const role = questionRole(value) ?? outer;
    const textName = role ?? (isObject(value.props) && copied.has(value.props.text ?? null) ? "copyText" : names.get(value));
    if (typeof value.type === "string" && isObject(value.props)) {
      const props = copyObject(value.props);
      for (const { key, name } of changeableProps(value.type, value.props)) {
        const plain = value.props[key];
        const shared = row && value.type === "text" && isPlain(plain) ? inRows.get(plain) : undefined;
        const read = shared ?? (isPlain(plain) ? add(value.type === "text" ? (textName ?? name) : name, plain) : null);
        if (read !== null) put(props, key, read);
        if (read !== null && row && value.type === "text") inRows.set(plain as string, read);
      }
      put(next, "props", props);
    }
    for (const [key, child] of Object.entries(value)) {
      if (key === "props" || key === "data" || key === "state") continue;
      // 読み込み中・失敗したときの文字は、置くたびに変えるものではない（変えるときはコンポーネントの中を直す）。
      if (value.type === "async" && (key === "loading" || key === "error")) continue;
      if (key === "onTap") put(next, key, tapped(child));
      else if (!key.startsWith("on") && typeof child === "object" && child !== null) put(next, key, visit(child, depth + 1, role, row || key === "template"));
    }
    return next;
  };
  return { body: withLinkedTexts(visit(body, 0), texts, add) as JsonObject, args };
}
