// 言語の版の日付の出し方（1 か所で決める）。日付を選ぶ欄とカレンダーは、置いたときに `locale: "ja"` が入るので、文字だけ訳すと
// 英語の画面にも「12月」「金」が残る。訳の一覧には出ない設定なので、言語の版を作るときに、その言語へ合わせる。

import { dateLanguage, type DateLanguage } from "./date-words.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";

/** 日付の書き方の「年・月・日」を、その言語の順と字に替える（中国語は同じ字で通じるので、そのまま）。 */
function dateFormat(format: string, language: DateLanguage): string {
  if (language === "ko") return format.replaceAll("年", "년").replaceAll("月", "월").replaceAll("日", "일");
  if (language !== "en") return format;
  return format
    .replace(/(y+)年\s*M+月\s*(d+)日/, "MMM $2, $1")
    .replace(/(y+)年\s*M+月/, "MMM $1")
    .replace(/M+月\s*(d+)日/, "MMM $1")
    .replace(/(?<=[dy])(?=\()/, " ");
}

function localizedProps(props: JsonObject, language: DateLanguage): JsonObject {
  const next: JsonObject = { ...props, locale: language };
  if (typeof props.format === "string" && !props.format.includes("${")) next.format = dateFormat(props.format, language);
  return next;
}

/** 日本語と決めて書いてある日付の欄・カレンダーを、[locale] の月・曜日で出す写し。式で決めているもの・ほかの言語を選んであるものは変えない。 */
export function withLocaleDates(document: Json, locale: string): Json {
  const language = dateLanguage(locale);
  if (language === "ja") return document;
  const walk = (value: Json): Json => {
    if (Array.isArray(value)) return value.map(walk);
    if (!isObject(value)) return value;
    const next: JsonObject = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, walk(child)]));
    const dated = value.type === "datePicker" || value.type === "calendar";
    if (dated && isObject(next.props) && next.props.locale === "ja") next.props = localizedProps(next.props, language);
    return next;
  };
  return walk(document);
}
