import assert from "node:assert/strict";
import { test } from "node:test";
import type { HostingClient } from "../src/hosting-client.ts";
import type { Json } from "../src/json.ts";
import { withLocaleDates } from "../src/locale-dates.ts";
import { localizedDocument, sourceTexts } from "../src/locale-texts.ts";
import { changedTexts, changeTexts } from "../src/text-search.ts";
import { syncLanguage } from "../src/translate-load.ts";
import { EMPTY_TABLE, withTranslation } from "../src/translate.ts";

const picker = (props: Record<string, Json>): Json => ({ version: 1, body: { type: "column", children: [{ type: "datePicker", props: { bind: "day", ...props } }] } });

test("言語の版の日付の欄・カレンダーは、その言語の月・曜日で出す", () => {
  const calendar: Json = { type: "calendar", props: { bind: "c", locale: "ja" } };
  assert.deepEqual(withLocaleDates(calendar, "en-US"), { type: "calendar", props: { bind: "c", locale: "en" } });
  assert.deepEqual(withLocaleDates(calendar, "zh-TW"), { type: "calendar", props: { bind: "c", locale: "zh-Hant" } });
  // 名前を持たない言語は、アプリと同じ英語。
  assert.deepEqual(withLocaleDates(calendar, "fr"), { type: "calendar", props: { bind: "c", locale: "en" } });
  assert.equal(withLocaleDates(calendar, "ja-JP"), calendar);
  for (const locale of ["ko", "${env.locale}", null]) assert.deepEqual(withLocaleDates(picker({ locale }), "en"), picker({ locale }));
  assert.deepEqual(withLocaleDates({ type: "text", props: { locale: "ja" } }, "en"), { type: "text", props: { locale: "ja" } });
});

test("言語の版の日付の書き方は、年・月・日の字と順をその言語に合わせる", () => {
  const format = (value: string, locale: string) => {
    const document = withLocaleDates(picker({ locale: "ja", format: value }), locale) as { body: { children: Array<{ props: { format: string } }> } };
    return document.body.children[0]?.props.format;
  };
  assert.equal(format("M月d日(E)", "en"), "MMM d (E)");
  assert.equal(format("yyyy年M月d日", "en"), "MMM d, yyyy");
  assert.equal(format("yyyy年M月d日(EEE)", "en"), "MMM d, yyyy (EEE)");
  assert.equal(format("yyyy年M月", "en"), "MMM yyyy");
  assert.equal(format("yyyy/M/d", "en"), "yyyy/M/d");
  assert.equal(format("yyyy年M月d日", "ko"), "yyyy년M월d일");
  assert.equal(format("yyyy年M月d日", "zh-Hans"), "yyyy年M月d日");
});

test("訳を保存すると、日付の欄も合わせた言語の版を置く", async () => {
  const document: Json = picker({ locale: "ja", label: "来る日" });
  const resource = { base: "home", kind: "screen", document } as const;
  const saved: Json[] = [];
  const client = {
    saveLocale: async (_base: string, _locale: string, version: Json) => (saved.push(version), { ok: true, value: { draftHash: "h" } }),
    saveTranslations: async () => ({ ok: true, value: { draftHash: "t" } }),
  } as unknown as HostingClient;
  await syncLanguage(client, [resource], { locale: "en", versions: new Map(), table: withTranslation(EMPTY_TABLE, resource, "来る日", "Date"), tableHash: null });
  assert.deepEqual(saved, [picker({ locale: "en", label: "Date" })]);
});

test("閉じる前の確認のボタンも訳す", () => {
  const document: Json = { version: 1, navigation: { confirmLeave: { when: "${state.a}", title: "閉じますか", leave: "閉じる", stay: "戻る" } }, body: { type: "column", props: { stay: "x" } } };
  assert.deepEqual(sourceTexts(document), ["閉じますか", "閉じる", "戻る"]);
});

test("label の無い選択肢は、値を変えずに見える文字だけを訳す・置き換える", () => {
  const document = (options: Json): Json => ({ version: 1, body: { type: "picker", props: { bind: "p", options } } });
  const before = document([{ value: "すべて" }, { value: "a", label: "冬物" }, { value: 3 }]);
  assert.deepEqual(sourceTexts(before), ["すべて", "冬物"]);
  assert.deepEqual(localizedDocument(before, new Map([["すべて", "All"]])), document([{ value: "すべて", label: "All" }, { value: "a", label: "冬物" }, { value: 3 }]));
  const swap = (text: string) => text.replace("すべて", "全部");
  const places = new Set(changedTexts(before, swap).map((hit) => hit.at));
  assert.deepEqual(changeTexts(before, swap, places), document([{ value: "すべて", label: "全部" }, { value: "a", label: "冬物" }, { value: 3 }]));
  assert.deepEqual(sourceTexts({ version: 1, body: { type: "picker", props: { bind: "p", labelKey: "name", options: [{ value: "x", name: "名" }] } } }), []);
});

test("開く画面に渡す題も訳す（探す言葉・分類の印は訳さない）", () => {
  const tap = (params: Json, type = "navigate"): Json => ({ version: 1, body: { type: "button", props: { title: "見る" }, onTap: { type, route: "list", params } } });
  assert.deepEqual(sourceTexts(tap({ title: "トップス", category: "冬", q: "ニット" })), ["見る", "トップス"]);
  assert.deepEqual(sourceTexts(tap({ title: "トップス" }, "request")), ["見る"]);
  assert.deepEqual(localizedDocument(tap({ title: "トップス", category: "冬" }), new Map([["トップス", "Tops"]])), tap({ title: "Tops", category: "冬" }));
});
