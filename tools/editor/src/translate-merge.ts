// 2 人が同じ言語を同時に訳したときに、両方の訳を 1 つの表に合わせる判定と、合わせて保存し直す手順。React に触れない。

import type { HostingClient } from "./hosting-client.ts";
import { loadLanguage, loadResources, syncLanguage, type LanguageState, type TranslateData } from "./translate-load.ts";
import { placedTable, type TranslationRecord, type TranslationTable } from "./translate.ts";

/** 同じ文を違う訳にしていた所。表には自分の訳を残す。 */
export interface TranslationClash {
  /** 訳すもの（画面など）の札。 */
  base: string;
  source: string;
  /** 自分の訳・ほかの人の訳（消していたら空）。 */
  mine: string;
  theirs: string;
}

/** 訳し始めたときの表 [base] から、自分の [mine] とほかの人の [theirs] の変更を合わせる。 */
export function mergeTables(base: TranslationTable, mine: TranslationTable, theirs: TranslationTable): { table: TranslationTable; clashes: TranslationClash[] } {
  const entries: TranslationTable["entries"] = {};
  const clashes: TranslationClash[] = [];
  const text = (record: TranslationRecord | undefined): string => JSON.stringify(record ?? null);
  for (const key of new Set([...Object.keys(theirs.entries), ...Object.keys(mine.entries)])) {
    const [from, own, other] = [base.entries[key] ?? {}, mine.entries[key] ?? {}, theirs.entries[key] ?? {}];
    const records: Record<string, TranslationRecord> = {};
    for (const pointer of new Set([...Object.keys(other), ...Object.keys(own)])) {
      const [before, a, b] = [from[pointer], own[pointer], other[pointer]];
      const kept = text(a) === text(before) ? b : a;
      if (kept !== undefined) records[pointer] = kept;
      // 同じ文は何か所にあっても 1 つの行で訳すので、1 回だけ聞く。
      if (text(a) === text(before) || text(b) === text(before) || (a?.text ?? "") === (b?.text ?? "")) continue;
      const clash = { base: key, source: (a ?? b)?.source ?? "", mine: a?.text ?? "", theirs: b?.text ?? "" };
      if (!clashes.some((known) => known.base === clash.base && known.source === clash.source)) clashes.push(clash);
    }
    if (Object.keys(records).length > 0) entries[key] = records;
  }
  return { table: { version: 1, entries }, clashes };
}

/** 合わせ直す回数の上限（保存のたびに、ほかの人の保存と重なり続けるとき）。 */
const MAX_TRIES = 3;

export type SaveTranslations =
  /** 保存できた。data は読み直した訳せるもの（重ならなかったら null）。 */
  | { kind: "saved"; state: LanguageState; data: TranslateData | null }
  /** 同じ文を違う訳にしていた。state は合わせた表（まだ保存していない）、theirs は今保存されている表。 */
  | { kind: "clash"; state: LanguageState; data: TranslateData; theirs: TranslationTable; clashes: TranslationClash[] }
  /** 保存できなかった。state は、保存できた分のハッシュを覚えたもの。 */
  | { kind: "failed"; state: LanguageState; message: string };

/** 訳を保存する。ほかの人が先に保存していたら、読み直して合わせてから保存し直す。[pristine] は最後に読んだ（保存した）表。 */
export async function saveTranslations(client: HostingClient, data: TranslateData, state: LanguageState, pristine: TranslationTable): Promise<SaveTranslations> {
  let [now, current, base, reread]: [TranslateData, LanguageState, TranslationTable, boolean] = [data, state, pristine, false];
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const result = await syncLanguage(client, now.resources, current);
    if (!result.conflict) {
      if (result.errors.length > 0) return { kind: "failed", state: result.state, message: `まだ保存できていない訳があります（${result.errors.join("、")}）。訳はこの画面に残っています。もう一度「保存」を押してください` };
      return { kind: "saved", state: result.state, data: reread ? now : null };
    }
    const failed = (message: string): SaveTranslations => ({ kind: "failed", state: current, message: `ほかの人も訳を保存していましたが、読み直せなかったので、まだ保存していません：${message}。もう一度「保存」を押してください` });
    const resources = await loadResources(client);
    if (!resources.ok) return failed(resources.message);
    const theirs = await loadLanguage(client, resources.value, state.locale);
    if (!theirs.ok) return failed(theirs.message);
    // 訳している間に元の画面が直っていると、同じ文でも場所が違うので、今の画面の場所にそろえてから比べる。
    const placed = (table: TranslationTable) => placedTable(table, resources.value.resources);
    const merged = mergeTables(placed(base), placed(current.table), placed(theirs.value.table));
    [now, current, base, reread] = [resources.value, { ...theirs.value, table: merged.table }, theirs.value.table, true];
    if (merged.clashes.length > 0) return { kind: "clash", state: current, data: now, theirs: theirs.value.table, clashes: merged.clashes };
  }
  return { kind: "failed", state, message: "ほかの人が続けて保存しているので、まだ保存できていません。少し待ってから、もう一度「保存」を押してください" };
}
