// 画面の JSON Schema の検査（テスト用。スキーマを読むのは 1 か所にする）。
import { readFileSync } from "node:fs";
import type { Json } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

export const schema = JSON.parse(readFileSync(new URL("../../../schema/sdui.schema.json", import.meta.url), "utf8")) as Json;
export const validate = createValidator(schema);
