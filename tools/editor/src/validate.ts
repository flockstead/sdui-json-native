// 書き出す画面ドキュメントを sdui-json-native の JSON Schema（schema/sdui.schema.json）で検査する。
// スキーマは呼び出し側が渡す（ブラウザは Vite が取り込み、テストはファイルから読む）。

import { Ajv2020 } from "ajv/dist/2020.js";
import { isObject, type Json } from "./json.ts";
import { problemsOf, type SchemaProblem } from "./schema-message.ts";

export type { SchemaProblem };

export type DocumentValidator = (document: Json) => SchemaProblem[];

/** 同じスキーマの Ajv は 1 つを使い回す（画面・店の共通のコンポーネント・アプリの設定で、共通の形を 2 度作らない）。 */
const compilers = new WeakMap<object, Ajv2020>();

/** 検査関数を作るのは重い（遅いパソコンで 1 秒ほど）ので、初めて検査するときに作る。 */
function compiled(schema: Json, def: string): () => ReturnType<Ajv2020["getSchema"]> {
  let made: { validate: ReturnType<Ajv2020["getSchema"]> } | null = null;
  return () => {
    if (made !== null) return made.validate;
    if (!isObject(schema) || typeof schema.$id !== "string") return undefined;
    let ajv = compilers.get(schema);
    if (ajv === undefined) {
      ajv = new Ajv2020({ allErrors: true, strict: false, verbose: true });
      ajv.addSchema(schema);
      compilers.set(schema, ajv);
    }
    made = { validate: ajv.getSchema(`${schema.$id}#/$defs/${def}`) };
    return made.validate;
  };
}

export function createValidator(schema: Json): DocumentValidator {
  if (!isObject(schema) || typeof schema.$id !== "string") {
    return () => [{ path: "", message: "スキーマを読めない（$id が無い）" }];
  }
  const check = compiled(schema, "document");
  return (document) => {
    const validate = check();
    if (validate === undefined) return [{ path: "", message: "スキーマに $defs/document が無い" }];
    // ルートがノード単体の JSON は、body だけのドキュメントとして読む（仕様の 1 節）。
    const single = isObject(document) && !Object.hasOwn(document, "body") && Object.hasOwn(document, "type");
    const target = single ? { body: document } : document;
    // 検査は $ref をたどる再帰なので、入れ子の深い画面（読み込んだファイル・貼り付けた JSON）ではスタックが尽きる。
    // 投げると描く途中でエディタごと落ちるので、問題として返す。
    let valid: boolean;
    try {
      valid = validate(target) as boolean;
    } catch (error) {
      if (error instanceof RangeError) return [{ path: "", message: "入れ子が深すぎて検査できない" }];
      throw error;
    }
    if (valid) return [];
    return problemsOf(validate.errors ?? []).map((problem) => ({
      ...problem,
      // ノード単体の JSON では、包んだ body の分を場所から外す（書き出す JSON の場所で見せる）。
      path: single ? problem.path.replace(/^\/body/, "") : problem.path,
    }));
  };
}

/** アプリの骨格（仕様 18 節。スキーマの `$defs/app`）を検査する。[def] を変えると、ほかの `$defs` の形（部品の束・テーマ）を検査する。 */
export function createAppValidator(schema: Json, def: "app" | "componentLibrary" | "theme" = "app"): DocumentValidator {
  if (!isObject(schema) || typeof schema.$id !== "string") {
    return () => [{ path: "", message: "スキーマを読めない（$id が無い）" }];
  }
  const check = compiled(schema, def);
  return (app) => {
    const validate = check();
    if (validate === undefined) return [{ path: "", message: `スキーマに $defs/${def} が無い` }];
    if (validate(app) as boolean) return [];
    return problemsOf(validate.errors ?? []);
  };
}

/** 公開の前の検査（release-gate.ts）で使うスキーマの検査の組。スキーマから作れない所（Workers）は、前もって作った関数を渡す。 */
export interface ReleaseValidators {
  document: DocumentValidator;
  app: DocumentValidator;
  componentLibrary: DocumentValidator;
  theme: DocumentValidator;
}

/** スキーマから、公開の前の検査で使う組を作る（ブラウザ・Node）。 */
export function createReleaseValidators(schema: Json): ReleaseValidators {
  return {
    document: createValidator(schema),
    app: createAppValidator(schema, "app"),
    componentLibrary: createAppValidator(schema, "componentLibrary"),
    theme: createAppValidator(schema, "theme"),
  };
}

/** 部品の束（仕様 1.6 節。スキーマの `$defs/componentLibrary`）を検査する。 */
export function createLibraryValidator(schema: Json): DocumentValidator {
  return createAppValidator(schema, "componentLibrary");
}
