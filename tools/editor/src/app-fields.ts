// お客さんが使っているアプリ（のライブラリの版）で効く設定だけを、右の欄に出すための判定。古いアプリは知らない設定を黙って読み飛ばすので、
// 欄を出すと、エディタでは傾いて見えるのに、アプリでは傾かない。もう書いてある設定の欄は、直せるように出す。React に触れない。

import { oldPropName } from "./old-names.ts";
import type { ContentField } from "./panel-content.ts";
import { type Json, type JsonObject, unset } from "./json.ts";
import { unsupportedFeatures } from "./release-library.ts";

const seen = new Map<string, boolean>();

function works(library: string | undefined, key: string, document: () => Json): boolean {
  if (library === undefined) return true;
  const id = `${library} ${key}`;
  const known = seen.get(id);
  if (known !== undefined) return known;
  // 版が読めなければ、効くとみなす（公開の窓の知らせと同じ）。
  const found = (unsupportedFeatures(document(), library)?.length ?? 0) === 0;
  seen.set(id, found);
  return found;
}

/** 部品 [type] の設定 [key] に [value] を書くと、アプリの版 [library] で効くか。 */
export const propWorks = (library: string | undefined, type: string, key: string, value: Json = 1): boolean =>
  works(library, `${type} ${key} ${JSON.stringify(value)}`, () => ({ version: 1, body: { type, props: { [key]: value } } }));

/** 部品の欄 [key] を出すか。効かなくても、もう書いてあれば出す。 */
export const showsField = (library: string | undefined, type: string, props: JsonObject, key: string, value?: Json): boolean => !unset(props[key]) || propWorks(library, type, key, value);

/** 画面の上の帯の設定 [key] が、アプリの版 [library] で効くか。 */
export const barWorks = (library: string | undefined, key: string): boolean => works(library, `navigation ${key}`, () => ({ version: 1, navigation: { [key]: { a: 1 } }, body: { type: "column" } }));

/** 「内容」の欄のうち、アプリで効くもの。選ぶ欄は、効かない選択肢（今選んでいるものは除く）も外す。名前だけが替わった欄は、前の名前で書けるので残す。 */
export function workingFields(library: string | undefined, type: string, props: JsonObject, fields: readonly ContentField[]): ContentField[] {
  return fields.flatMap((field) => {
    if (oldPropName(type, field.key) !== undefined) return [field];
    if (typeof field.kind !== "object") return showsField(library, type, props, field.key) ? [field] : [];
    const options = field.kind.options.filter(([value]) => value === props[field.key] || propWorks(library, type, field.key, value));
    return options.length === field.kind.options.length ? [field] : options.length === 0 ? [] : [{ ...field, kind: { options } }];
  });
}
