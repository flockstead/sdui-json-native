// 公開の窓で、まだ公開していない変更を誰が直したかを見分ける。下書きは 1 つを皆で直すので、画面を公開すると、
// ほかの人が直している途中の文字もそのまま出る。それを窓で言い、自分だけが作った新しい画面は入口と一緒に選んでおく。React に触れない。

import type { HostingEvent } from "./hosting-client.ts";
import type { Json, JsonObject } from "./json.ts";
import { screenExits } from "./screen-exits.ts";

/** 名前の分からない人（店のスタッフなど）の印の頭。後ろに、人ごとに違う番号が付く。 */
const STAFF = "staff:";

/** 人を見分けられる印か。店の名前など、皆で同じ印では、自分かほかの人かを決められない。 */
export function isPerson(actor: string | null | undefined): actor is string {
  return typeof actor === "string" && (actor.includes("@") || (actor.startsWith(STAFF) && actor.length > STAFF.length));
}

/** 画面に出す呼び名。番号しか分からない人は、自分かほかの人か（[me] が無ければスタッフであること）だけを言う。 */
export function actorName(actor: string, me: string | null): string {
  if (!isPerson(actor)) return actor;
  if (actor === me) return "自分";
  return !actor.startsWith(STAFF) ? actor : me === null ? "スタッフ" : "ほかのスタッフ";
}

/** 直した人と、その人が最後に直した日時。 */
export interface Author {
  actor: string;
  at: string;
}

/** 今公開中の中身より後に下書きを直した人（最後に直した順、1 人 1 回）。[history] は新しい順。 */
export function draftAuthors(history: readonly HostingEvent[], publishedHash: string | null): Author[] {
  const found = new Map<string, Author>();
  let released = publishedHash;
  for (const [i, { kind, hash, actor, at, partial }] of history.entries()) {
    if (hash === released) {
      // 公開中と同じ中身を保存した所より前の直しは、もう出ているか、残っていない。
      if (kind === "draft") break;
      // その保存より後に公開した行（一部への公開を広げたとき）は飛ばす。保存の行が古くて履歴に無ければ、公開した所で止める。
      const older = history.slice(i + 1);
      if (kind === "publish" && !older.some((row) => row.kind === "draft" && row.hash === hash)) {
        if (partial !== true) break;
        // 直した所だけを先に出した公開（release-part.ts）。書きかけはまだ出ていないので、その前の公開まで見る。
        released = older.find((row) => row.kind !== "draft")?.hash ?? null;
      }
    }
    // 公開・戻すは下書きを変えない。戻した後も、出すのをやめた直しは下書きに残っている。
    if (kind !== "draft") continue;
    if (!found.has(actor)) found.set(actor, { actor, at });
  }
  return [...found.values()];
}

/** まだ公開していない変更を直した、自分でない人。自分や相手を見分けられなければ空。 */
export function otherAuthors(history: readonly HostingEvent[], publishedHash: string | null, me: string | null): Author[] {
  return isPerson(me) ? draftAuthors(history, publishedHash).filter(({ actor }) => isPerson(actor) && actor !== me) : [];
}

/** 「aoi@example.com、ほかのスタッフ ほか 1 人 の直しも」。 */
function theirEdits(others: readonly Author[], me: string | null): string {
  const names = [...new Set(others.map(({ actor }) => actorName(actor, me)))];
  const who = `${names.slice(0, 2).join("、")}${names.length > 2 ? ` ほか ${names.length - 2} 人` : ""}`;
  // 英字で終わる名前（メールアドレス）は、後ろの日本語と間を空ける。
  return `${who}${/[A-Za-z0-9]$/.test(who) ? " " : ""}の直しも`;
}

/** 変更を破棄すると、ほかの人の直しも消えることを言う文。居なければ null。 */
export function lostText(others: readonly Author[], me: string | null): string | null {
  return others.length === 0 ? null : `${theirEdits(others, me)}消えます。`;
}

/** ほかの人の直しも一緒に出ることを言う文。[when] は日時の言い方。 */
export function othersText(others: readonly Author[], me: string | null, fresh: boolean, when: (at: string) => string | null): string {
  const at = others[0] === undefined ? null : when(others[0].at);
  return `${theirEdits(others, me)}一緒に出ます${at === null ? "" : `（最後は ${at}）`}。${fresh ? "作っている途中でないか、確かめてください。" : "「変わった所を見る」で、出してよいか確かめてください。"}`;
}

/** 下書きと、その履歴。読めなければ null。 */
export type ReadDraft = (name: string) => Promise<{ draft: Json | null; history: readonly HostingEvent[] } | null>;

/**
 * 画面 [name] から（途中の新しい画面も通って）移れる画面のうち、[fresh]（まだ 1 度も公開していない画面）で、自分だけが作っているもの。
 * 入口だけを公開すると、押しても開かない。ほかの人が作っている途中の画面は入れない（窓の知らせのボタンで選べる）。
 */
export async function ownNewTargets(name: string, fresh: ReadonlySet<string>, read: ReadDraft, library: JsonObject | null, me: string | null): Promise<string[]> {
  if (!isPerson(me) || fresh.size === 0) return [];
  const seen = new Set([name]);
  const found: string[] = [];
  const rest = [name];
  const known = new Map<string, Json | null>([...fresh].map((screen) => [screen, null]));
  // 1 度見た画面は 2 度たどらないので、行き来する画面でも止まる。
  for (let from = rest.pop(); from !== undefined; from = rest.pop()) {
    const got = await read(from);
    if (got === null) continue;
    if (from !== name) {
      const authors = draftAuthors(got.history, null);
      if (authors.length === 0 || authors.some(({ actor }) => actor !== me)) continue;
      found.push(from);
    }
    for (const { screen } of screenExits(from, new Map([...known, [from, got.draft]]), library)) {
      if (seen.has(screen)) continue;
      seen.add(screen);
      rest.push(screen);
    }
  }
  return found;
}
