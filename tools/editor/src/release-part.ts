// 書きかけのある画面で、このページを開いてから直した所だけを先に出す中身を作る。React に触れない。
// 公開中の版に、開いたときの下書きから今の下書きまでの変更だけを当てる。書きかけは下書きに残る。

import { documentHash, type HostingClient, type HostingEvent, type HostingLocale, type ReleaseEntryInput } from "./hosting-client.ts";
import { isObject, type Json } from "./json.ts";
import { mergeEdits } from "./merge-edits.ts";
import type { ReleaseCandidate } from "./release.ts";

/** 画面 1 つの、このページを開いたときの中身と今の中身。 */
export interface OpenedScreen {
  opened: Json | null;
  present: Json | null;
}

/** 直した所だけを当てた中身。 */
export interface FixOnly {
  document: Json;
  hash: string;
  from: { draft: string; published: string };
}

/**
 * 今回直した画面に、開く前からの書きかけもあるか。fix: 直した所だけを出せる。mixed: 分けられないか、直した所はもう出ている（公開すると書きかけも出る）。
 * null: 書きかけは無いか、分からない。
 */
export type EarlierWork = { kind: "fix"; fix: FixOnly } | { kind: "mixed" } | null;

const same = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 並びの中の 1 つずつ（部品・並べた中身）を、書いてある順に文字にしたもの。id のある部品は、id の印も別に入れる。 */
function piecesOf(document: Json): { order: string[]; ids: Map<string, string[]> } {
  const order: string[] = [];
  const ids = new Map<string, string[]>();
  const visit = (value: Json): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        order.push(JSON.stringify(item));
        visit(item);
      }
    } else if (isObject(value)) {
      if (typeof value.id === "string") ids.set(value.id, [...(ids.get(value.id) ?? []), JSON.stringify(value)]);
      for (const child of Object.values(value)) visit(child);
    }
  };
  visit(document);
  return { order, ids };
}

const countsOf = (items: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
};

/**
 * 直したのが、書きかけで複製したものか、公開中のものかを決められないか。同じ中身（か同じ id）のものが、開いたときと公開中とで数が違うと、
 * 写しへの直しを公開中の元に当ててしまう。
 */
function hasDoubtfulTwin(opened: Json, draft: Json, published: Json): boolean {
  const [was, now, live] = [piecesOf(opened), piecesOf(draft), piecesOf(published)];
  const [a, b, c] = [countsOf(was.order), countsOf(now.order), countsOf(live.order)];
  const twins = [...a].filter(([piece, count]) => count > 1 && c.has(piece) && c.get(piece) !== count).map(([piece]) => piece);
  if (twins.some((piece) => a.get(piece) !== b.get(piece))) return true;
  // 並べ替えたときは、どちらの写しを動かしたのか分からない。
  const kept = (order: readonly string[]) => order.filter((piece) => a.get(piece) === b.get(piece));
  if (twins.length > 0 && !same(kept(was.order), kept(now.order))) return true;
  return [...was.ids].some(([id, parts]) => parts.length > 1 && live.ids.has(id) && live.ids.get(id)?.length !== parts.length && !same(parts, now.ids.get(id) ?? []));
}

/**
 * 開いたとき [opened] から今 [draft] までの変更だけを、公開中の [published] に当てる。書きかけが無ければ none、直した所が書きかけの上に
 * 載っているなどで分けられないとき・直した所がもう出ているときは mixed。
 */
export function fixedOnly(opened: Json, draft: Json, published: Json): { document: Json } | "none" | "mixed" {
  if (same(opened, draft) || same(opened, published)) return "none";
  const { document, clashes } = mergeEdits(opened, draft, published);
  if (clashes === 0 && same(document, draft)) return "none";
  return clashes > 0 || same(document, published) || hasDoubtfulTwin(opened, draft, published) ? "mixed" : { document };
}

/** 公開中の版 [published] が、開いたとき [opened] より後に保存した下書きか（開く前の書きかけは、もう出ている）。[history] は新しい順。 */
function isLaterDraft(history: readonly HostingEvent[], published: string, opened: string): boolean {
  const drafts = history.filter(({ kind }) => kind === "draft").map(({ hash }) => hash);
  const [at, start] = [drafts.indexOf(published), drafts.lastIndexOf(opened)];
  return at >= 0 && (start < 0 || at < start);
}

/**
 * 札 [entry] の画面に、開く前からの書きかけがあるかと、直した所だけで出せるならその中身。言語の版がある画面では分けない（訳は今の下書きに
 * 合わせて作るので、言葉によって出る中身が変わる）。手元の中身が配信の下書きと違う・読めないときは null。
 */
export async function readEarlierWork(client: Pick<HostingClient, "getPublished">, entry: ReleaseCandidate, screen: OpenedScreen | null, locales: readonly HostingLocale[]): Promise<EarlierWork> {
  const { name, hash: draft, publishedHash: published } = entry;
  if (entry.kind !== "screen" || name === null || published === null || screen === null || screen.opened === null || screen.present === null) return null;
  if (same(screen.opened, screen.present)) return null;
  const opened = await documentHash(screen.opened);
  if (opened === published || (await documentHash(screen.present)) !== draft) return null;
  const read = await client.getPublished("screen", name);
  if (!read.ok || read.value.published == null || read.value.publishedHash !== published || read.value.draftHash !== draft) return null;
  if (isLaterDraft(read.value.history, published, opened)) return null;
  const found = fixedOnly(screen.opened, screen.present, read.value.published);
  if (found === "none") return null;
  if (found === "mixed" || locales.some((locale) => locale.screen === name)) return { kind: "mixed" };
  return { kind: "fix", fix: { document: found.document, hash: await documentHash(found.document), from: { draft, published } } };
}

/** 公開に頼む札。[part] があれば、下書きの代わりにその中身を出す。 */
export function sentEntry({ kind, name, hash }: ReleaseEntryInput, part: FixOnly | undefined): ReleaseEntryInput {
  return part === undefined ? { kind, name, hash } : { kind, name, hash: part.hash, fresh: { document: part.document, from: part.from } };
}

/** 下書きの表 [screens] のうち、直した所だけを出す画面を、出す中身に替えたもの（検査・テストは、出す中身で回す）。 */
export function sentScreens(screens: ReadonlyMap<string, Json | null>, parts: ReadonlyMap<string, FixOnly>): Map<string, Json | null> {
  return new Map([...screens].map(([name, draft]) => [name, parts.get(name)?.document ?? draft]));
}
