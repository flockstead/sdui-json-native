// 公開の前の検査のうち、押して送ったものが失敗したときの書き忘れを見つける純粋な関数（release-check.ts から呼ぶ）。
//
// 1. 失敗が見えない：押す操作の列の `request` が、成功したときだけトースト・遷移・読み直しなどをし、`onFailure` が無い。失敗すると列は
//    そこで止まるので（仕様 10 節）、押した人には何も起きない。`onFailure: []` は、わざと何もしないと書いたものとして見ない。
//    成功しても何も見せない `request`（お気に入りの印・記録など）と、囲む列に中身のある `finally` があるもの（失敗しても走る）も見ない。
// 2. 押せないままになる：押した部品自身の `disabled` が読む state を、`request` の前に `true` にして、失敗したときに戻していない。
//    失敗したときに走る所（onFailure・囲む finally）か、ほかの操作・入力の `bind` で変えられるなら見ない。失敗で画面を離れるものも見ない。
//
// 1 件でも出ると公開が止まるので、分からないもの（束の部品が呼ぶ、束に無い名前のアクション・式で組み立てたパス・`args` で渡した disabled）は
// 知らせない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface FailureIssue {
  path: string;
  message: string;
}

/** たどる深さの上限（壊れた JSON で止まるように）。 */
const MAX_DEPTH = 64;
/** 押す操作 1 つでたどるアクションの数の上限（call の枝分かれで増えすぎないように。実行の上限は 1000。仕様 9 節）。 */
const MAX_STEPS = 2000;
/** 利用者が押して始めるイベント。 */
const PRESSES: ReadonlySet<string> = new Set(["onTap", "onLongPress", "onSubmit"]);
/** 成功したことが利用者に見えるアクション。 */
const SHOWN: ReadonlySet<string> = new Set(["toast", "alert", "navigate", "back", "reload", "openURL", "share"]);
/** request が成功したときに走る、アクションの中の列。 */
const FORWARD = ["then", "else", "onSuccess"] as const;
/** アクションの中の列の全部。 */
const ALL = [...FORWARD, "onFailure", "onResult"] as const;

/** アクションと、書いてある場所。 */
interface Step {
  action: JsonObject;
  path: string;
}

/** 列（アクション 1 つ・配列・{do, …}）をアクションの並びにする。call は開かない。 */
function stepsOf(list: Json | undefined, path: string, depth = 0): Step[] {
  if (depth > MAX_DEPTH) return [];
  if (Array.isArray(list)) return list.flatMap((item, i) => stepsOf(item, `${path}/${i}`, depth + 1));
  if (!isObject(list)) return [];
  if (list.type === undefined) return list.do === undefined ? [] : stepsOf(list.do as Json, `${path}/do`, depth + 1);
  return [{ action: list, path }];
}

const finallyOf = (list: Json | undefined): Json[] =>
  isObject(list) && list.type === undefined && stepsOf(list.finally as Json | undefined, "").length > 0 ? [list.finally as Json] : [];

/** alert のボタンの onTap（囲む列の一部として走る。仕様 9 節）。 */
const buttonLists = (action: JsonObject): Array<{ list: Json; path: string }> =>
  action.type === "alert" && Array.isArray(action.buttons)
    ? action.buttons.flatMap((button, i) => (isObject(button) && button.onTap !== undefined ? [{ list: button.onTap as Json, path: `/buttons/${i}/onTap` }] : []))
    : [];

/** 列のどこか（call の先・中の列も）に、当てはまるアクションがあるか。同じ名前の call は 1 回だけ開く。 */
function some(list: Json | undefined, actions: JsonObject, keys: readonly string[], test: (action: JsonObject) => boolean, seen: Set<string> = new Set(), depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  return [...stepsOf(list, ""), ...finallyOf(list).flatMap((last) => stepsOf(last, ""))].some(({ action }) => {
    if (test(action)) return true;
    if (action.type === "call" && typeof action.name === "string" && Object.hasOwn(actions, action.name) && !seen.has(action.name)) {
      seen.add(action.name);
      if (some(actions[action.name] as Json, actions, keys, test, seen, depth + 1)) return true;
    }
    return keys.some((key) => some(action[key] as Json | undefined, actions, keys, test, seen, depth + 1))
      || buttonLists(action).some((button) => some(button.list, actions, keys, test, seen, depth + 1));
  });
}

/** 書き込み先 path が、state の target を変えうるか（祖先ごとの書き込みと、式で組み立てたパスも）。 */
const covers = (path: unknown, target: string): boolean =>
  typeof path === "string" && (path.includes("${") || path === target || target.startsWith(`${path}.`));

const resets = (action: JsonObject, target: string): boolean => action.type === "setState" && action.value !== true && covers(action.path, target);

/** `disabled` の式が、そのまま真なら押せなくする形で読む state のパス（`${state.sending}`・`${state.sending || …}`）。 */
function disablingPaths(expression: Json | undefined): string[] {
  if (typeof expression !== "string") return [];
  const body = /^\$\{([^]*)\}$/.exec(expression.trim())?.[1];
  // 文字の中の記号を読み違えないように、文字を含む式は見ない。
  if (body === undefined || /['"]/.test(body)) return [];
  const terms = [""];
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body.charAt(i);
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (depth === 0 && c === "|" && body[i + 1] === "|") {
      terms.push("");
      i++;
      continue;
    }
    // && や ? : の中は、ほかの条件しだいで押せることがあるので見ない。
    if (depth === 0 && (c === "?" || c === "&")) return [];
    terms[terms.length - 1] += c;
  }
  return terms.flatMap((term) => /^\s*state\.([A-Za-z_][\w.]*)(?:\s*==\s*true)?\s*$/.exec(term)?.[1] ?? []);
}

/** 画面ドキュメント（か部品の束）の中の、押して送ったものが失敗したときの書き忘れを返す。 */
export function checkFailures(document: Json): FailureIssue[] {
  const actions = isObject(document) && isObject(document.actions) ? (document.actions as JsonObject) : {};
  const events: Array<{ list: Json; path: string; key: string; disabling: string[] }> = [];
  const binds: unknown[] = [];
  walkDocument(document, {
    node: (node) => {
      if (isObject(node.props) && node.props.bind !== undefined) binds.push(node.props.bind);
    },
    event: (list, path, key, owner) => {
      // 列の中の alert のボタンは、囲む列の一部として見る。
      if (events.some((outer) => path.startsWith(`${outer.path}/`))) return;
      events.push({ list, path, key, disabling: isObject(owner?.props) ? disablingPaths(owner.props.disabled as Json | undefined) : [] });
    },
  });
  const issues: FailureIssue[] = [];
  const told = new Set<JsonObject>();

  for (const event of events) {
    if (!PRESSES.has(event.key)) continue;
    let steps = 0;
    /** ほかの操作・入力で変えられるか。 */
    const changedElsewhere = (target: string): boolean =>
      binds.some((bind) => covers(bind, target))
      || events.some((other) => other !== event && some(other.list, actions, ALL, (action) => resets(action, target)));
    /** 失敗したときに走る列 list で、押せるように戻るか・画面を離れるか。知らない名前の call は、戻すかもしれないとみなす。 */
    const recovers = (list: Json | undefined, target: string): boolean =>
      some(list, actions, ALL, (action) =>
        resets(action, target) || action.type === "back" || (action.type === "navigate" && action.presentation === "root")
        || (action.type === "call" && !(typeof action.name === "string" && Object.hasOwn(actions, action.name))));

    /** raised は、ここまでに `true` にした state。shown は、列の後ろに見えるアクションがあるか。last は囲む finally。 */
    const visit = (list: Json | undefined, path: string, raised: Set<string>, shown: boolean, last: readonly Json[], calls: readonly string[], depth: number): void => {
      if (depth > MAX_DEPTH) return;
      const run = stepsOf(list, path);
      const rescue = [...last, ...finallyOf(list)];
      const after: boolean[] = [];
      let later = shown;
      for (let i = run.length - 1; i >= 0; i--) {
        after[i] = later;
        later = later || some(run[i]?.action, actions, FORWARD, (action) => SHOWN.has(String(action.type)));
      }
      run.forEach(({ action, path: own }, i) => {
        if (++steps > MAX_STEPS) return;
        const at = calls.length > 0 ? path : own;
        const seen = after[i] ?? false;
        if (action.type === "setState" && typeof action.path === "string") {
          if (action.value === true) raised.add(action.path);
          else for (const target of raised) if (covers(action.path, target)) raised.delete(target);
        }
        if (action.type === "request" && !told.has(action)) {
          const endpoint = isObject(action.request) && typeof action.request.endpoint === "string" ? `「${action.request.endpoint}」` : "";
          const silent = (action.onFailure === undefined || action.onFailure === null) && rescue.length === 0;
          if (silent && (seen || some(action.onSuccess as Json | undefined, actions, FORWARD, (inner) => SHOWN.has(String(inner.type))))) {
            told.add(action);
            issues.push({
              path: at,
              message: `request${endpoint}が成功したときは画面に出るが、onFailure が無い。失敗すると列がそこで止まり、押した人には何も起きない（仕様 10 節）。onFailure に toast などを書く（アプリがまとめて知らせるなど、わざと何もしないなら onFailure: [] と書く）`,
            });
          }
          for (const target of raised) {
            if (!event.disabling.includes(target)) continue;
            if ([action.onFailure as Json | undefined, ...rescue].some((failure) => recovers(failure, target)) || changedElsewhere(target)) continue;
            told.add(action);
            issues.push({
              path: at,
              message: `request${endpoint}の前に state.${target} を true にして disabled で読んでいるが、失敗したときに戻していない。一度失敗すると、画面を開き直すまで押せない。戻す setState を onFailure か finally に書く`,
            });
          }
        }
        if (action.type === "call" && typeof action.name === "string" && Object.hasOwn(actions, action.name) && !calls.includes(action.name)) {
          visit(actions[action.name] as Json, at, raised, seen, rescue, [...calls, action.name], depth + 1);
        }
        const inner = [...FORWARD.map((key) => ({ list: action[key] as Json | undefined, path: `/${key}` })), ...buttonLists(action)];
        for (const { list: next, path: under } of inner) {
          if (next !== undefined) visit(next, calls.length > 0 ? at : `${at}${under}`, new Set(raised), seen, rescue, calls, depth + 1);
        }
      });
    };
    visit(event.list, event.path, new Set(), false, [], [], 0);
  }
  return issues;
}
