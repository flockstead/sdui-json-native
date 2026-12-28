// 相手の部品を消したために効かなくなった所：もう無いパネルを開くボタン、もう無い入力欄の答えを渡す・サーバに送る手順、もう無いスイッチ・選択肢の
// 答えで出し分ける部品、もう無い質問の答え。画面は描けるので気づきにくい。エディタが付けた置き場所の名前（form.toggle・ui.panel など）だけを見て、
// 開発する人が決めた名前には何も言わない。React に触れない。

import { PICK_AGAIN } from "./answers.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { insideNote, sharedInside, type SharedInside } from "./inside-shared.ts";
import { escapeToken, isObject, type Json, type JsonObject } from "./json.ts";
import { periodOf } from "./period.ts";
import type { Leftover } from "./release-leftovers.ts";

/** 相手の部品がもう無い知らせの文に、いつも入れる言葉。 */
const LOST = "もう無い";
const LOST_ANSWER = "もう無い質問の答え";
const PANEL = /^ui\.panel\d*$/;
const TYPED = /^\$\{state\.(form\.(?:textField|picker|datePicker|calendar|slider)\d*)\}$/;
const SLID = /^\$\{formatNumber\(state\.(form\.slider\d*) \?\? /;
/** 押すと開く質問の答え（テンプレ「押すと開く質問」）が見る置き場所。 */
const OPENED = /\bstate\.(faq\d*) == true\b/;
const ANSWER = /^state\.(form\.(?:toggle|picker)\d*) (==|!=) /;

function walk(value: Json, visit: (node: JsonObject, at: string, owner: string) => void, at = "", owner = "", depth = 0): void {
  if (depth > 256) return;
  if (Array.isArray(value)) return value.forEach((child, i) => walk(child, visit, `${at}/${i}`, owner, depth + 1));
  if (!isObject(value)) return;
  // アクションにも type があるので、部品の置き場所（子・1 件の形など）にあるものだけを持ち主にする。
  const own = /(?:^|\/body|\/template|\/content|\/loading|\/error|\/empty|\/footer|\/header|\/sectionHeader|\/children\/\d+)$/.test(at) && typeof value.type === "string" ? at : owner;
  visit(value, at, own);
  for (const [key, child] of Object.entries(value)) walk(child as Json, visit, `${at}/${escapeToken(key)}`, own, depth + 1);
}

/** [values] の中で、部品が値を書く置き場所（bind）と、手順が書く置き場所。 */
function written(values: readonly Json[]): { binds: Set<string>; paths: Set<string> } {
  const binds = new Set<string>();
  const paths = new Set<string>();
  for (const value of values)
    walk(value, (node) => {
      if (isObject(node.props) && typeof node.props.bind === "string") binds.add(node.props.bind);
      if (node.type === "setState" && typeof node.path === "string") paths.add(node.path);
    });
  return { binds, paths };
}

/** 入力欄の答えを渡す式か（欄が残っているかは見ない）。 */
export const passesTyped = (value: Json | undefined): boolean => typeof value === "string" && TYPED.test(value);

/** 手順が、もう無いパネルを開くものか。[values] は画面と店の共通のコンポーネント。 */
export function opensLostPanel(action: Json, values: readonly Json[]): boolean {
  return isObject(action) && action.type === "setState" && action.value === true && typeof action.path === "string" && PANEL.test(action.path) && !written(values).binds.has(action.path);
}

/** 出す条件が、もう無いスイッチ・選択肢の答えを見ているか。 */
export function readsLostAnswer(visible: Json | undefined, values: readonly Json[]): boolean {
  const bind = ANSWER.exec(periodOf(visible)?.rest ?? "")?.[1];
  if (bind === undefined) return false;
  const { binds, paths } = written(values);
  return !binds.has(bind) && !paths.has(bind);
}

/** 相手の部品がもう無い所の知らせ（画面の中の順）。 */
export function lostPartners(screens: ReadonlyArray<{ name: string; draft: Json | null }>, library: JsonObject, labelOf: (name: string) => string): Leftover[] {
  // 共通のコンポーネントの中のことは、初めに出てきた画面で 1 度だけ言う（直すのは 1 か所）。
  const told = new Set<string>();
  return screens.flatMap(({ name: screen, draft: whole }) => {
    if (whole === null) return [];
    // 隠してある部品も、また出せば相手になるので、あるものとして数える。
    const all = [whole, library];
    const { binds, paths } = written(all);
    const found: Leftover[] = [];
    // [place] は、店の共通のコンポーネントの中を見ているときの、画面に置いた所。
    let place: SharedInside | null = null;
    const say = (inner: string, text: string) => {
      if (place !== null) {
        const mark = `${place.name}\n${text}`;
        if (!told.has(mark)) found.push(insideNote(screen, labelOf(screen), place, text));
        told.add(mark);
      } else if (!found.some((other) => other.at === inner && other.text.endsWith(text))) found.push({ screen, at: inner, text: `画面「${labelOf(screen)}」に、${text}` });
    };
    const inspect = (node: JsonObject, at: string, owner: string): void => {
      if (opensLostPanel(node, all)) say(owner, "もう無いパネルを開くボタンがあります（タップしても何も出ません）。「タップしたとき」の手順を × で外してください");
      const asked = node.type === "request" && isObject(node.request) ? node.request.params : undefined;
      const params = node.type === "navigate" ? node.params : asked;
      if (isObject(params))
        for (const value of Object.values(params)) {
          const bind = typeof value === "string" ? TYPED.exec(value)?.[1] : undefined;
          if (bind !== undefined && !binds.has(bind) && !paths.has(bind)) say(owner, `もう無い入力欄の答えを、${asked === undefined ? "開く画面へ渡す" : "サーバに送る"}手順があります（何も渡りません）。「タップしたとき」で「渡すのをやめる」を押すか、入力欄を置き直して選び直してください`);
        }
      const slid = isObject(node.props) && typeof node.props.text === "string" ? SLID.exec(node.props.text)?.[1] : undefined;
      if (slid !== undefined && !binds.has(slid) && !paths.has(slid)) say(at, "もう無いスライダーの数を出す文字があります（いつも同じ数のままです）。要らなければ消してください");
      const opened = owner === at && typeof node.visible === "string" ? OPENED.exec(node.visible)?.[1] : undefined;
      if (opened !== undefined && !binds.has(opened) && !paths.has(opened)) say(at, `${LOST_ANSWER}があります（押して開く所が無いので、アプリでは出ません）。要らなければ消してください`);
      if (owner === at && readsLostAnswer(node.visible, all)) say(at, `もう無いスイッチ・選択肢の答えで出し分ける部品があります。${PICK_AGAIN}`);
    };
    walk(withoutHidden(whole), inspect);
    // 共通のコンポーネントは画面の JSON に中身が無いので、使っているものの中も見て、置いた所で知らせる。
    for (const part of sharedInside(whole, library)) {
      place = part;
      walk(withoutHidden(part.body), inspect);
    }
    return found;
  });
}

/**
 * [told] で知らせた「相手がもう無い」所の、同じことを開発の言葉で言う検査の知らせ（state.form・state.ui などを誰も書かない・読まない）を除く。
 * 残すと、自分で直せるものが「開発する人に見てもらう所」にも数えられる。
 */
export function withoutLostPartners<T extends { screen: string | null; kind: string; path: string; message: string }>(issues: readonly T[], told: readonly Leftover[]): T[] {
  const lost = told.filter(({ text }) => text.includes(LOST));
  // 質問は、答えのほかに開閉の印（アイコン）も同じ置き場所を読む。答えの知らせがある画面では、印のほうも同じことなので除く。
  const covers = (part: Leftover, path: string, message: string) => path.startsWith(`${part.at}/`) || (part.text.includes(LOST_ANSWER) && /state\.faq\d*(?![\w])/.test(message));
  return issues.filter(
    ({ screen, kind, path, message }) => !(kind === "state" && /state\.(?:form|ui|faq\d*)(?![\w])/.test(message) && lost.some((part) => part.screen === screen && covers(part, path, message))),
  );
}
