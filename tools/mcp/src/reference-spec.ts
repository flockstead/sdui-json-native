// 仕様 docs/spec を節・表の行ごとに読む。MCP に触らない。

import { fail, ok, type Result } from "../../editor/src/result.ts";
import type { ReferenceSources, SpecFile } from "./reference-sources.ts";

/** 1 つの節の本文の上限（文字）。これより長い節は切って、続きを小さい節で読ませる。 */
export const MAX_SECTION_CHARS = 40_000;

export interface SpecSection {
  /** 節の番号（「13.1」）。番号の無い見出しは見出しの文字。 */
  id: string;
  title: string;
  level: number;
  /** 本文の行の範囲（見出しの行から、次の同じか上の段の見出しの前まで）。 */
  start: number;
  end: number;
}

/** 仕様の見出しを並べる。コードの囲みの中の # は見出しにしない。 */
export function specSections(text: string): SpecSection[] {
  const lines = text.split("\n");
  const sections: SpecSection[] = [];
  // 開いた囲みの記号（``` か ~~~）。同じ記号の行で閉じる。
  let fence: string | null = null;
  lines.forEach((line, index) => {
    const mark = /^\s*(```|~~~)/.exec(line)?.[1];
    if (mark !== undefined && (fence === null || fence === mark)) {
      fence = fence === null ? mark : null;
      return;
    }
    if (fence !== null) return;
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    if (match === null) return;
    const title = (match[2] ?? "").trim();
    const number = /^(\d+(?:\.\d+)*)\.?\s/.exec(title)?.[1];
    sections.push({ id: number ?? title, title, level: (match[1] ?? "#").length, start: index, end: lines.length });
  });
  sections.forEach((section, i) => {
    const next = sections.slice(i + 1).find((s) => s.level <= section.level);
    if (next !== undefined) section.end = next.start;
  });
  return sections;
}

/** 探すときの形にそろえる（NFKC・大文字小文字を区別しない。ロケールに依らない）。 */
function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

export type SpecRead = Result<
  | { file: SpecFile; sections: Array<{ id: string; title: string; level: number }> }
  | { file: SpecFile; id: string; title: string; text: string; truncated: boolean; subsections: Array<{ id: string; title: string }> }
>;

/** 仕様の節を読む。section が無ければ見出しの一覧。番号が合う節、無ければ見出しに言葉を含む最初の節。 */
export function readSpec(sources: ReferenceSources, file: SpecFile, section: string | undefined): SpecRead {
  const text = sources.specs[file];
  const sections = specSections(text);
  if (section === undefined || section.trim() === "") {
    return ok({ file, sections: sections.map(({ id, title, level }) => ({ id, title, level })) });
  }
  const wanted = fold(section.trim().replace(/\.$/, ""));
  const found = sections.find((s) => fold(s.id) === wanted) ?? sections.find((s) => fold(s.title).includes(wanted));
  if (found === undefined) return fail(`${file} に「${section}」の節が無い（section を省くと見出しの一覧）`);
  const body = text.split("\n").slice(found.start, found.end).join("\n");
  const truncated = body.length > MAX_SECTION_CHARS;
  // 切るときは行の切れ目で切る（絵文字・語の途中で切らない）。
  const lineEnd = body.lastIndexOf("\n", MAX_SECTION_CHARS);
  const cut = !truncated ? body.length : lineEnd > 0 ? lineEnd : MAX_SECTION_CHARS;
  const subsections = sections.filter((s) => s.start > found.start && s.start < found.end && s.level === found.level + 1).map(({ id, title }) => ({ id, title }));
  return ok({ file, id: found.id, title: found.title, text: body.slice(0, cut), truncated, subsections });
}

/** 仕様の表の 1 行。 */
// interface でなく type にする（interface は添字のシグネチャを持たないので Json に入らない）。
export type SpecRow = {
  section: string;
  /** 表の見出しの行。 */
  header: string;
  row: string;
};

/**
 * 仕様（schema-v1）の表で、1 つ目の欄が `name`（関数なら `name(…)`）の行を集める。sectionPrefixes の節の中だけを見る
 * （`toggle` は部品と関数の両方にあるので、部品は 13・14 節、関数は 5.4 節に絞る）。
 */
export function specRows(sources: ReferenceSources, name: string, sectionPrefixes: readonly string[]): SpecRow[] {
  const text = sources.specs["schema-v1"];
  const lines = text.split("\n");
  const sections = specSections(text);
  const rows: SpecRow[] = [];
  let header: string | null = null;
  lines.forEach((line, index) => {
    if (!line.startsWith("|")) {
      header = null;
      return;
    }
    if (header === null) {
      header = line;
      return;
    }
    // 区切りの行（|---|・|:--:| など）。
    if (/^\|[\s:|-]+$/.test(line)) return;
    // 1 つ目の欄には名前がいくつか並ぶことがある（`lowercase(s)` / `uppercase(s)`、`copy`・`haptic`・…）。
    const first = line.split("|")[1] ?? "";
    const keys = [...first.matchAll(/`([^`(]+)/g)].map((m) => m[1]?.trim());
    if (!keys.includes(name)) return;
    // 行が入っている節のうち、番号の付いた一番深い節（番号の無い #### の中の行は、その上の番号で絞る）。
    const section = sections.filter((s) => s.start <= index && index < s.end && /^\d/.test(s.id)).at(-1);
    if (section === undefined || !sectionPrefixes.some((p) => section.id === p || section.id.startsWith(`${p}.`))) return;
    rows.push({ section: section.id, header, row: line });
  });
  return rows;
}

/** 見出しに `name` を書いた節（「14.3 `pager`」など）。 */
export function specSectionsNaming(sources: ReferenceSources, name: string): Array<{ id: string; title: string }> {
  return specSections(sources.specs["schema-v1"])
    .filter((s) => s.title.includes(`\`${name}\``))
    .map(({ id, title }) => ({ id, title }));
}

// ---- 見本 ----
