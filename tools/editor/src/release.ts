// リリース（いくつかの札をまとめて公開・戻す）の判定。公開できる札を選ぶ・人が読む名前にする。React には触らない。

import { libraryLabel } from "./component-labels.ts";
import { appLabel } from "./app-skeleton.ts";
import { isDiscardable, type Discardable } from "./discardable.ts";
import { isObject, type Json, objectOf, perDocumentIn } from "./json.ts";
import { localeBaseLabel, localeLabel } from "./locale-texts.ts";
import type { HostingRelease, HostingReleaseEntry, HostingListedScreen, HostingScreen, ReleaseEntryInput, ReleaseKind } from "./hosting-client.ts";
import { componentName } from "./component-type.ts";

/** まとめて公開の候補 1 つ（保存済みで、公開中と違う下書きのある札）。 */
export interface ReleaseCandidate extends ReleaseEntryInput {
  /** 公開中の版（まだ公開していなければ null）。 */
  publishedHash: string | null;
  /** 最後に変えた日時。戻したときなど、変えた日時でないなら空。 */
  updatedAt: string;
  /** 一部のお客さんに試している画面か（公開すると、全員に出て、試すのは終わる）。 */
  trying?: true;
}

/**
 * 公開中と違う下書きのある札を、部品の束（名前の順。画面が使う部品を先に）→ 画面（最後に変えたものから。直したばかりの画面を探さずに選べる）→ 画面の言語の版（`<画面名>@<言語タグ>` の順）→ 画面のテスト（名前の順）→ テーマ → 名前付きのテーマ（名前の順）→
 * アプリの骨格（名前の順。骨格が指すテーマを先に）に並べる。下書きの無い札・公開中と同じ札は出さない。`theme` はテーマの札（まだ無ければ null）。
 */
export function releaseCandidates(
  screens: readonly HostingListedScreen[],
  theme: HostingScreen | null,
  apps: readonly HostingScreen[],
  libraries: readonly HostingScreen[] = [],
  namedThemes: readonly HostingScreen[] = [],
  tests: readonly HostingScreen[] = [],
  locales: readonly HostingScreen[] = [],
  releases: ReadonlyArray<Pick<HostingRelease, "at">> = [],
): ReleaseCandidate[] {
  // 札の日時は、公開・戻すでも今の時刻になる。その日時は直した日時ではない。
  const released = new Set(releases.map((release) => release.at));
  const edited = (s: HostingScreen) => (released.has(s.updatedAt) ? "" : s.updatedAt);
  const byName = (a: HostingScreen, b: HostingScreen) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const newest = (a: HostingScreen, b: HostingScreen) => (edited(a) > edited(b) ? -1 : edited(a) < edited(b) ? 1 : byName(a, b));
  const pick = (kind: ReleaseKind, list: readonly HostingListedScreen[], name: (s: HostingScreen) => string | null): ReleaseCandidate[] =>
    [...list]
      .sort(kind === "screen" ? newest : byName)
      .flatMap((s) => (s.draftHash !== null && s.draftHash !== s.publishedHash ? [{ kind, name: name(s), hash: s.draftHash, publishedHash: s.publishedHash, updatedAt: edited(s), ...(s.rollout === true ? { trying: true as const } : {}) }] : []));
  return [...pick("components", libraries, (s) => s.name), ...pick("screen", screens, (s) => s.name), ...pick("locale", locales, (s) => s.name), ...pick("tests", tests, (s) => s.name), ...pick("theme", theme === null ? [] : [theme], () => null), ...pick("namedTheme", namedThemes, (s) => s.name), ...pick("app", apps, (s) => s.name)];
}

/** 公開の窓を開いた所。screen: 選んでいる（か「この画面を公開」を押した）画面。together はそこから開く、自分だけが作っている画面（release-authors.ts。窓が読んで入れる）。components: 中身を直している店の共通のコンポーネントの束。app・theme: アプリ全体の設定・色。translation: 翻訳の画面。null: 何も選んでいない。 */
export type ReleaseFocus = { kind: "screen"; name: string; together?: readonly string[] } | { kind: "components"; name: string } | { kind: "app"; name: string } | { kind: "theme"; name: null } | { kind: "translation" } | { kind: "debut"; keys: readonly string[] } | null;

/** 言語の版の札の名前 `<元の札>@<言語タグ>` の元の札（画面・`_app.<アプリ名>`・`_components.<束の名前>`）。 */
function localeBase(name: string): { kind: ReleaseKind; name: string } {
  const base = name.slice(0, name.lastIndexOf("@"));
  if (base.startsWith("_components.")) return { kind: "components", name: base.slice("_components.".length) };
  if (base.startsWith("_app.")) return { kind: "app", name: base.slice("_app.".length) };
  return { kind: "screen", name: base };
}

/** 元の札とその言語の版の鍵（元の札だけを出して、訳した言語が古いままにならないように一緒に選ぶ）。 */
export function withLocales(candidates: readonly ReleaseCandidate[], key: string): string[] {
  return candidates.filter((c) => entryKey(c) === key || (c.kind === "locale" && c.name !== null && entryKey(localeBase(c.name)) === key)).map(entryKey);
}

/** 選んだ言語の版の元の札のうち、まだ出していない変更があるのに選んでいないもの（言語の版は元の下書きから作るので、その言語だけ直している途中の形になる）。 */
export function leftOutBases(candidates: readonly ReleaseCandidate[], chosen: ReadonlySet<string>): ReleaseCandidate[] {
  const bases = new Set(candidates.flatMap((c) => (c.kind === "locale" && c.name !== null && chosen.has(entryKey(c)) ? [entryKey(localeBase(c.name))] : [])));
  return candidates.filter((c) => bases.has(entryKey(c)) && !chosen.has(entryKey(c)));
}

/**
 * アプリをまだ一度も公開していないとき、まとめて選んでおく札の鍵（アーカイブした画面 [hidden] は除く）。1 画面だけ出すと、下のタブや
 * ほかの画面へのボタンを押しても開かないアプリになるため。一度でも公開したことがある（戻した後も）・画面が 1 枚だけなら null で、いつもの選び方にする。
 */
export function debutChoice(candidates: readonly ReleaseCandidate[], screens: ReadonlyArray<Pick<HostingScreen, "publishedHash">>, hidden: ReadonlySet<string>, releases: readonly unknown[]): string[] | null {
  if (screens.length < 2 || releases.length > 0 || screens.some((screen) => screen.publishedHash !== null)) return null;
  return withoutArchived(candidates, hidden).map(entryKey);
}

/** アーカイブした画面 [archived] と、その言語の版・テストを除いたもの。 */
export function withoutArchived(candidates: readonly ReleaseCandidate[], archived: ReadonlySet<string>): ReleaseCandidate[] {
  return candidates.filter((c) => {
    if (c.name === null) return true;
    const base = c.kind === "locale" ? localeBase(c.name) : c;
    return !((base.kind === "screen" || base.kind === "tests") && base.name !== null && archived.has(base.name));
  });
}

/**
 * 公開の窓を開いたときに選んでおく札の鍵。開いている画面とその言語の版・テストだけにし、
 * ほかの人が直している途中の画面・アプリ全体の設定を、気づかずに一緒に公開しないようにする。
 * その画面から開く、自分が作ったばかりの画面（together）も、まだ公開していなければ選ぶ（出さないと、入口を押しても開かない）。
 * 翻訳の画面からなら言語の版だけ。元の札にも出していない変更があるものは選ばない（直している途中の形が、その言語にだけ出てしまう）。
 */
export function initialChoice(candidates: readonly ReleaseCandidate[], focus: ReleaseFocus): Set<string> {
  if (focus === null) return new Set();
  if (focus.kind === "translation") {
    const pending = new Set(candidates.map(entryKey));
    return new Set(candidates.filter((c) => c.kind === "locale" && c.name !== null && !pending.has(entryKey(localeBase(c.name)))).map(entryKey));
  }
  if (focus.kind === "debut") return new Set(focus.keys);
  if (focus.kind !== "screen") return new Set(withLocales(candidates, entryKey(focus)));
  const fresh = (focus.together ?? []).filter((name) => candidates.some((c) => c.kind === "screen" && c.name === name && c.publishedHash === null));
  return new Set([focus.name, ...fresh].flatMap((name) => [...withLocales(candidates, entryKey({ kind: "screen", name })), ...keptChoice(candidates, new Set([entryKey({ kind: "tests", name })]))]));
}

/**
 * 1 つの画面などから開いた窓で、ほかの変更と分けて前に出す札の鍵。開いた所の札は、チェックを外しても前に残す。
 * 翻訳からなら言語の版の全部（元の札に出していない変更があって選ばなかったものも、隠さない）。
 */
export function frontChoice(candidates: readonly ReleaseCandidate[], focus: ReleaseFocus, chosen: ReadonlySet<string>): Set<string> {
  const own = focus?.kind === "translation" ? candidates.filter((c) => c.kind === "locale").map(entryKey) : initialChoice(candidates, focus);
  return new Set([...own, ...chosen]);
}

/** 選んである札を先に並べる（一緒に選ばれた言語の版が、長い一覧の下に隠れて気づかれないことが無いように）。それぞれの中の順は変えない。 */
export function chosenFirst(candidates: readonly ReleaseCandidate[], chosen: ReadonlySet<string>): ReleaseCandidate[] {
  const picked = (candidate: ReleaseCandidate) => chosen.has(entryKey(candidate));
  return [...candidates.filter(picked), ...candidates.filter((candidate) => !picked(candidate))];
}

/** 取り直した後（公開・破棄の後）に選んだままにする札の鍵。前に選んでいたもののうち、まだ残っているものだけ（新しく増えた札は選ばない）。 */
export function keptChoice(candidates: readonly ReleaseCandidate[], chosen: ReadonlySet<string>): Set<string> {
  return new Set(candidates.map(entryKey).filter((key) => chosen.has(key)));
}

/** 訳しに行く前の公開の窓の様子（戻ったときに、選び・出し方・メモを同じにする）。known はその時に並んでいた札の鍵。 */
export interface ReleaseChoice {
  chosen: ReadonlySet<string>;
  known: ReadonlySet<string>;
  fixOnly: ReadonlySet<string>;
  note: string;
}

/** 訳して戻ったときに選んでおく札の鍵。前に選んでいたものと、その間に増えた言語の版のうち元の札を選んでいたもの。外したものは選び直さない。 */
export function resumedChoice(candidates: readonly ReleaseCandidate[], { chosen, known }: Pick<ReleaseChoice, "chosen" | "known">): Set<string> {
  const added = candidates.filter((c) => c.kind === "locale" && c.name !== null && !known.has(entryKey(c)) && chosen.has(entryKey(localeBase(c.name))));
  return new Set([...keptChoice(candidates, chosen), ...added.map(entryKey)]);
}

/**
 * [entry] の行に出す、訳の残っている言語の版の名前。元の文を直しただけだと言語の版は前と同じ中身のままで候補に並ばないので、
 * その分（前の訳のまま出る所があるもの）は元の札の行で言う。
 */
export function translationsAt(entry: ReleaseCandidate, candidates: readonly ReleaseCandidate[], left: ReadonlyMap<string, { stale: number }>): string[] {
  if (entry.kind === "locale") return entry.name !== null && left.has(entry.name) ? [entry.name] : [];
  const listed = new Set(candidates.flatMap((c) => (c.kind === "locale" && c.name !== null ? [c.name] : [])));
  return [...left].flatMap(([name, { stale }]) => (stale > 0 && !listed.has(name) && entryKey(localeBase(name)) === entryKey(entry) ? [name] : []));
}

/**
 * 画面が使う店の共通のコンポーネントの名前。コンポーネントの中で使うコンポーネントもたどる。
 * 画面が自分の `components` に持つ名前は画面のものを使うので数えない（その中身は画面の木としてたどる）。
 */
export function usedComponents(documents: Iterable<Json | null>, library: Readonly<Record<string, Json>>): Set<string> {
  const used = new Set<string>();
  for (const document of documents) for (const name of usedInDocument(document, library)) used.add(name);
  return used;
}

/** 画面 1 つの分（画面ごとに覚える）。 */
const usedInDocument = perDocumentIn((document: Json, library: Readonly<Record<string, Json>> | null): ReadonlySet<string> => {
  const own = objectOf(objectOf(document).components);
  const used = new Set<string>();
  const stack: Json[] = [document];
  while (stack.length > 0) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      for (const child of current) stack.push(child);
    } else if (isObject(current)) {
      const name = componentName(current.type);
      if (name !== null && !Object.hasOwn(own, name) && !used.has(name)) {
        used.add(name);
        if (library !== null && Object.hasOwn(library, name)) stack.push(library[name] as Json);
      }
      for (const child of Object.values(current)) stack.push(child as Json);
    }
  }
  return used;
});

/**
 * 画面が使う店の共通のコンポーネントのうち、アプリにまだ 1 度も出していないもの（出てきた順）。画面だけを公開すると、その所が空になる。
 * [released] は今公開中の共通のコンポーネントの表、[library] は下書きの表。公開中のものの中は公開中の定義でたどる（画面だけを公開したとき、
 * アプリが使うのはそちら。下書きで足した、まだ出していないものは要らない）。
 */
export function unreleasedComponents(document: Json | null, library: Readonly<Record<string, Json>>, released: Readonly<Record<string, Json>>): string[] {
  return [...usedComponents([document], { ...library, ...released })].filter((name) => Object.hasOwn(library, name) && !Object.hasOwn(released, name));
}

/** 選んだ画面に要るのに、アプリにまだ出していなくて、出す束も選んでいない共通のコンポーネント（名前と束）。同じものは 1 つ。 */
export function missingComponents(
  documents: Iterable<Json | null>,
  notChosen: readonly ReleaseCandidate[],
  { library, owners, released }: { library: Readonly<Record<string, Json>>; owners: ReadonlyMap<string, string>; released: Readonly<Record<string, Json>> },
): Array<{ name: string; library: string }> {
  const libraries = new Set(notChosen.map((entry) => entry.name));
  const names = new Set([...documents].flatMap((document) => unreleasedComponents(document, library, released)));
  return [...names].flatMap((name) => {
    const owner = owners.get(name);
    return owner !== undefined && libraries.has(owner) ? [{ name, library: owner }] : [];
  });
}

/**
 * 選んだ画面が使う店の共通のコンポーネントのうち、まだ出していない変更があるのに選んでいない束の札。
 * used: 選んだ画面が使うコンポーネントの名前。owners: コンポーネントの名前 → 束の名前。
 */
export function leftOutLibraries(candidates: readonly ReleaseCandidate[], chosen: ReadonlySet<string>, used: Iterable<string>, owners: ReadonlyMap<string, string>): ReleaseCandidate[] {
  const needed = new Set([...used].map((name) => owners.get(name)));
  return candidates.filter((c) => c.kind === "components" && c.name !== null && needed.has(c.name) && !chosen.has(entryKey(c)));
}

/** 一部のお客さんに試している画面を選んだときの知らせ。 */
export const TRYING_NOTE = "一部のお客さんに試している途中の画面です。公開すると、お客さん全員に出て、試すのは終わります。";

/** 選んだ画面が使う共通のコンポーネントの束を選んでいないときの知らせ。[absent] はまだ出していないものの呼び名（あれば公開できない）、[unknown] は出ているかを確かめられなかったか。 */
export function leftOutText(absent: readonly string[], unknown: boolean): string {
  if (absent.length > 0) return `${[...new Set(absent.map((name) => `「${name}」`))].join("")}は店の共通のコンポーネントですが、まだアプリに出していません。画面だけを公開すると、その所が空になるので、一緒に選ぶと公開できます。`;
  if (unknown) return "選んだ画面が使う「店の共通のコンポーネント」が、アプリに出ているか確かめられませんでした。まだ出していないものがあると、その所が空になります。一緒に選んでください。";
  return "選んだ画面が使う「店の共通のコンポーネント」に、まだ出していない変更があります。その変更も出すなら、一緒に選んでください。";
}

/** 言語の版だけを選び、出していない変更のある元の札 [name] を選んでいないときの知らせ。 */
export const originalsLeftText = (name: string): string => `${name}の元の言語にも、まだ出していない変更があります。このままだと、訳した言語だけ新しい形になります。`;

/** 選んでいない画面に起きる困りごとの前置きと、確かめられなかったときの知らせ。 */
export const OTHERS_BROKEN = "今アプリに出ているほかの画面が困ります。";
export const OTHERS_UNKNOWN = "今アプリに出ているほかの画面が困らないかは、確かめられませんでした。";

/** 選んだ札に関わるかを決めるのに要る、知らせの中身（エディタの検査のほか、埋め込み先が足した検査の知らせも）。 */
export interface ChosenIssue {
  screen: string | null;
  kind: string;
  message: string;
  app?: string;
}

/** 2 つの画面の間の食い違い（結果のやりとり・params の渡し忘れ）の知らせか。直した画面でなく相手の画面の知らせになることがある。 */
const betweenScreens = (issue: ChosenIssue): boolean => issue.kind === "result" || (issue.kind === "route" && issue.message.startsWith("env.route."));

/**
 * 公開の前の検査の知らせのうち、選んだ札に関わるもの。画面の知らせは、その画面（か、その言語の版・テスト）を選んだときだけにする。
 * どの画面の見え方も変えうるもの（部品の束・テーマ・アプリの骨格と、その言語の版）を選んだときは、お客さんが見る画面の全部
 * （[live] を渡すと、一度も公開していない画面のうち選んでいないものを除く。まだアプリに無いので、今は直さなくてよい）。
 * 2 つの画面の間の食い違いと、画面に結び付かない知らせ（screen が null）はいつも残す。ただしアプリ全体の設定の知らせ（app。下のタブの行き先が
 * 無いなど）は、画面だけを公開するときは変わらないので出さない（公開のたびに同じ知らせが並ぶと、その公開で直す所が埋もれる）。
 */
export function issuesForChosen<T extends ChosenIssue>(issues: readonly T[], selected: ReadonlyArray<{ kind: ReleaseKind; name: string | null }>, live?: ReadonlySet<string>): T[] {
  const screens = new Set<string>();
  let wide = false;
  for (const entry of selected) {
    const { kind, name } = entry.kind === "locale" && entry.name !== null ? localeBase(entry.name) : entry;
    if (name === null || (kind !== "screen" && kind !== "tests")) wide = true;
    else screens.add(name);
  }
  return issues.filter((issue) => (issue.screen === null ? issue.app === undefined || wide : screens.has(issue.screen) || betweenScreens(issue) || (wide && (live === undefined || live.has(issue.screen)))));
}

/**
 * 札を人が読む名前にする（画面「home」・画面「home」のテスト・テーマ・テーマ「shop」・アプリ「cafe」・部品の束「shop」）。
 * [screenName] を渡すと、画面をその呼び名（題の「ホーム」など）で呼ぶ。
 */
export function entryLabel(entry: { kind: ReleaseKind; name: string | null }, screenName: (name: string) => string = (name) => name): string {
  if (entry.kind === "theme") return "テーマ";
  if (entry.kind === "tests") return `画面「${screenName(entry.name ?? "")}」のテスト`;
  if (entry.kind === "locale") {
    const name = entry.name ?? "";
    const at = name.lastIndexOf("@");
    const base = localeBase(name);
    return `${base.kind === "screen" ? `画面「${screenName(base.name)}」` : localeBaseLabel(name.slice(0, at))}の${localeLabel(name.slice(at + 1))}の版`;
  }
  if (entry.kind === "namedTheme") return `テーマ「${entry.name ?? ""}」`;
  if (entry.kind === "components") return libraryLabel(entry.name ?? "");
  return entry.kind === "app" ? appLabel(entry.name ?? "") : `画面「${screenName(entry.name ?? "")}」`;
}

/** 札を見分ける鍵（同じ名前の画面とアプリは別の札）。 */
export function entryKey(entry: { kind: ReleaseKind; name: string | null }): string {
  return entry.kind === "theme" ? "theme" : `${entry.kind}:${entry.name ?? ""}`;
}

/** リリースで札がどう動いたか（新しく公開・更新・公開をやめた）。 */
export function entryChange(entry: HostingReleaseEntry): string {
  if (entry.hash === null) return "公開をやめた";
  if (entry.previousHash === null) return "新しく公開";
  return entry.previousHash === entry.hash ? "変わらず" : "更新";
}

/** 名前をまるごと並べる数。これより多ければ、初めの 3 つと残りの数にする。 */
const NAMES_SHOWN = 4;

/** 名前の並び。多ければ初めの 3 つと残りの数だけを言う。 */
export function namesText(names: readonly string[]): string {
  return names.length <= NAMES_SHOWN ? names.join("、") : `${names.slice(0, NAMES_SHOWN - 1).join("、")} ほか ${names.length - NAMES_SHOWN + 1} 件`;
}

/**
 * 公開の履歴の 1 件で動いた札を、動き（新しく公開・更新・公開をやめた）ごとにまとめる。変わらなかった札は数えない。
 * text は 1 行の文、rest は text で省いた札の名前（省いていなければ空）。
 */
export function releaseChanges(entries: readonly HostingReleaseEntry[], nameOf: (entry: HostingReleaseEntry) => string): Array<{ text: string; rest: string[] }> {
  if (entries.every((entry) => entryChange(entry) === "変わらず")) return [{ text: "変わった所はありません", rest: [] }];
  return (["新しく公開", "更新", "公開をやめた"] as const).flatMap((change) => {
    const names = entries.filter((entry) => entryChange(entry) === change).map(nameOf);
    if (names.length === 0) return [];
    return [{ text: `${change}：${namesText(names)}`, rest: names.length <= NAMES_SHOWN ? [] : names.slice(NAMES_SHOWN - 1) }];
  });
}

/** 札ごとの、公開中の版（札の印 → ハッシュ。公開していなければ null）。 */
export type LiveHashes = ReadonlyMap<string, string | null>;

/** リリースの後に公開し直した・戻した・消した札。1 つでもあると、サーバはそのリリースをまとめて戻さない。 */
export function movedSince(release: HostingRelease, live: LiveHashes): HostingReleaseEntry[] {
  return release.entries.filter((entry) => live.get(entryKey(entry)) !== entry.hash);
}

/** 後から変わった札があるときの戻し方。「履歴」があるのは画面だけ。ほかは、新しい公開を戻すと前の公開も戻せるようになる。 */
export function returnWay(moved: ReadonlyArray<{ kind: ReleaseKind }>): string {
  return moved.every((entry) => entry.kind === "screen") ? "戻すなら、画面を選んで右の欄の「履歴」から" : "戻すなら、新しい公開から順に";
}

/** まとめての公開・戻すが、先にほかの人が変えていて断られたときの言葉。どれが合わなかったか分からなければ null。 */
export function conflictText(action: "publish" | "revert", conflicts: ReadonlyArray<{ kind: ReleaseKind; name: string | null }> | undefined, screenName?: (name: string) => string): string | null {
  if (conflicts === undefined || conflicts.length === 0) return null;
  const names = conflicts.map((entry) => entryLabel(entry, screenName)).join("、");
  if (action === "revert") return `${names}は、この公開の後にもう一度公開されたか、消されました（まだ何も戻していません）。${returnWay(conflicts)}戻してください`;
  return `${names}は、この窓を開いた後に、ほかの人（か、ほかのタブ）が変えました（まだ何も公開していません）。今の中身を読み直したので、確かめてから、もう一度公開してください`;
}

/** 公開した日時（秒は出さない）。店の時間帯があればその時間で出す。 */
export function whenText(at: string, timeZone?: string): string {
  return new Date(at).toLocaleString("ja-JP", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", ...(timeZone === undefined ? {} : { timeZone }) });
}

/** 最後に変えた日時の短い言い方（「今日 14:20」「昨日 9:05」「12月20日」、前の年なら年も）。読めない日時は null。 */
export function changedText(at: string, now: Date, timeZone?: string): string | null {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  const parts = (value: Date) => {
    const found = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h23", ...(timeZone === undefined ? {} : { timeZone }) }).formatToParts(value);
    const at = (type: string) => found.find((part) => part.type === type)?.value ?? "";
    return { year: Number(at("year")), month: Number(at("month")), day: Number(at("day")), time: `${Number(at("hour"))}:${at("minute")}` };
  };
  const [then, today] = [parts(date), parts(now)];
  const days = (Date.UTC(today.year, today.month - 1, today.day) - Date.UTC(then.year, then.month - 1, then.day)) / 86_400_000;
  if (days === 0) return `今日 ${then.time}`;
  if (days === 1) return `昨日 ${then.time}`;
  return `${then.year === today.year ? "" : `${then.year}年`}${then.month}月${then.day}日`;
}

const REACHED = "。アプリに出ています";
const LATE = "。アプリに届くまで、少し時間がかかっています";

/** 公開し終えた知らせ。[delivered] はアプリの読む所まで届いたか。何がアプリに出たかを名前で言う。多ければ数を先に言う（「読み込めませんでした」のような画面の名前から始まると、失敗に見える）。 */
export function publishedText(names: readonly string[], delivered = true): string {
  const reached = delivered ? REACHED : LATE;
  if (names.length === 0) return delivered ? "公開しました" : `公開しました${reached}`;
  return names.length > 2 ? `${names.length} 件（${names.slice(0, 2).join("、")} ほか）を公開しました${reached}` : `${names.join("、")}を公開しました${reached}`;
}

/** 戻す前に聞く文。戻すとアプリから消えるもの（このとき初めて出たもの）があれば、名前で言う。 */
export function rollbackText(release: HostingRelease, nameOf: (entry: HostingReleaseEntry) => string, trying: ReadonlySet<string> = new Set()): string {
  const what = release.kind === "rollback" ? "戻す前の見た目に、もう一度します" : "この公開の前の見た目に戻します";
  const gone = release.entries.filter((entry) => entry.hash !== null && entry.previousHash === null).map(nameOf);
  const ended = release.entries.filter(({ kind, name, hash, previousHash }) => kind === "screen" && hash !== previousHash && trying.has(name ?? "")).map(nameOf);
  return `${what}。${ended.length === 0 ? "" : `${namesText(ended)}を一部のお客さんに試しているのも終わります。`}${gone.length === 0 ? "" : `${namesText(gone)}は、アプリから消えます。`}エディタの下書きは変わりません。`;
}

/** 戻した後の知らせ。下書きに残っているものは、窓が読み直してから後ろに添える（draftsToReturn）。 */
export function rolledBackText(release: HostingRelease): string {
  return release.kind === "rollback" ? "戻したのを取り消しました" : "戻しました";
}

/** 戻した公開の中身が、下書きに残っているときに添える文。 */
export const DRAFT_REMAINS = "。エディタの下書きには、戻す前の変更が残っています（もう一度公開すると、また出ます）";

/** 試すのをやめた後に、試した画面が下書きに残っているときに添える文。 */
export const TRIED_DRAFT_REMAINS = "。エディタの下書きには、試した画面がそのまま残っています（公開すると、全員に出ます）";

/**
 * 公開 [release] を戻した後の下書き。[remains] は、公開中のものと違う下書きが残っているか。[clean] は、まとめて公開中のものに戻してよい札
 * （公開したままの中身なので、消える直しが無い）と、その中身のハッシュ。[others] は、自分で見て破棄してもらう札の数：公開した後に直した
 * ものと、店の共通のコンポーネント（戻すと、それを置いたほかの画面の下書きに空きができることがある）。初めて出したものは戻る先が無い。
 */
export function draftsToReturn(release: HostingRelease, candidates: readonly ReleaseCandidate[]): { remains: boolean; clean: Array<Discardable & { hash: string }>; others: number } {
  const clean: Array<Discardable & { hash: string }> = [];
  let [remains, others] = [false, 0];
  for (const entry of release.kind === "publish" ? release.entries : []) {
    const now = candidates.find((candidate) => entryKey(candidate) === entryKey(entry));
    if (now === undefined || entry.hash === null || now.publishedHash !== entry.previousHash) continue;
    remains = true;
    if (entry.previousHash === null || !isDiscardable(entry)) continue;
    if (now.hash === entry.hash && entry.kind !== "components") clean.push({ kind: entry.kind, name: entry.name, hash: entry.hash });
    else others += 1;
  }
  return { remains, clean, others };
}

/** 出している知らせを、アプリに届いた後の言い方にする（届くまでの知らせでなければそのまま）。 */
export function arrivedText(text: string): string {
  return text.replace(LATE, REACHED);
}
