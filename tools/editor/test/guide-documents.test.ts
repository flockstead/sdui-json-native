// README と導入のガイドに載せた画面の JSON が、そのまま写して使えること（公開の前の検査と、状態をたどる検査を通る）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkForRelease } from "../src/release-gate.ts";
import { createReleaseValidators } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validators = createReleaseValidators(JSON.parse(readFileSync(join(repo, "schema", "sdui.schema.json"), "utf8")) as Json);

/** ガイドの画面が読む API の応答と、遷移先の画面。 */
const contract: Json = {
  responses: [
    { match: { endpoint: "products" }, sample: { items: [{ id: "p-1", name: "リネンのシャツ", price: 4900 }] } },
    { match: { endpoint: "product" }, sample: { id: "p-1", name: "深煎りブレンド", price: 680, imageUrl: "https://images.example/coffee.jpg" } },
    { match: { endpoint: "cart.add" }, sample: { count: 1 } },
  ],
};
const target: Json = { version: 1, body: { type: "text", props: { text: "${env.route.id}" } } };
const targets = ["product", "reviews", "menu"].map((name) => ({ name, document: target }));

/** ```json の囲みのうち、画面ドキュメント（version と body がある）だけ。JSON として読めなければここで落ちる。 */
function documentsIn(path: string): Json[] {
  const text = readFileSync(join(repo, path), "utf8");
  return [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)]
    .map((match) => match[1] as string)
    .filter((body) => body.includes('"version"') && body.includes('"body"'))
    .map((body) => JSON.parse(body) as Json);
}

for (const [path, count] of [["README.md", 1], ["README.en.md", 1], ["docs/guide/getting-started.md", 1], ["docs/guide/getting-started.en.md", 1], ["docs/guide/writing-screens.md", 10], ["docs/guide/complete-example.md", 1]] as const) {
  test(`${path} の画面は検査を通る`, async () => {
    const documents = documentsIn(path);
    assert.equal(documents.length, count);
    const screens = [...documents.map((document, i) => ({ name: `screen-${i}`, document })), ...targets];
    const report = await checkForRelease({ screens, contract }, { validators, explore: {} });
    assert.deepEqual(report.issues, []);
  });
}

for (const [path, count] of [["docs/guide/complete-example.md", 3], ["docs/guide/small-app.md", 4]] as const) {
  test(`${path} のコードは、見本のアプリでビルドして動かしているものと同じ`, () => {
    const text = readFileSync(join(repo, path), "utf8");
    const blocks = [...text.matchAll(/^<!-- (examples\/\S+) -->\n```\w+\n([\s\S]*?)^```/gm)];
    assert.equal(blocks.length, count);
    // Kotlin の package は、写す人が自分のものを書くので載せない。
    for (const [, source, code] of blocks) assert.equal(code, readFileSync(join(repo, source as string), "utf8").replace(/^package .*\n\n/, ""), source);
  });
}

test("2 画面の小さなアプリの画面は、行き先・部品・読む値まで検査を通る", async () => {
  const documents = documentsIn("docs/guide/small-app.md");
  assert.equal(documents.length, 2);
  const bean = { id: "b-1", name: "深煎りブレンド", price: 680, stars: 5, note: "苦みが強く、牛乳に合います。" };
  const contract: Json = { responses: [{ match: { endpoint: "beans" }, sample: { items: [bean] } }, { match: { endpoint: "bean" }, sample: bean }] };
  const screens = ["beans", "bean"].map((name, i) => ({ name, document: documents[i] as Json }));
  const report = await checkForRelease({ screens, contract }, { validators, explore: {}, check: { components: new Set(["myapp.stars"]) } });
  assert.deepEqual(report.issues, []);
});

test("検査のガイドに載せた画面のテストは、導入ガイドの hello.json で通る", async () => {
  const guide = readFileSync(join(repo, "docs/guide/check-screens.md"), "utf8");
  const files = [...guide.matchAll(/^```json\n([\s\S]*?)^```/gm)].map((match) => JSON.parse(match[1] as string) as { screen?: string; tests?: Json[] }).filter((file) => file.tests !== undefined);
  assert.equal(files.length, 1);
  const file = files[0] as { screen: string; tests: Json[] };
  assert.equal(file.screen, "hello");
  const [document] = documentsIn("docs/guide/getting-started.md");
  const report = await checkForRelease({ screens: [{ name: "hello", document: document as Json }], tests: [{ screen: "hello", document: file as unknown as Json }] }, { validators });
  assert.deepEqual(report.issues, []);
  assert.deepEqual(report.tests, { passed: file.tests.length, failed: 0 });
});

test("導入ガイドの app/build.gradle.kts の版は、ライブラリをビルドしている版と同じ", () => {
  const toml = readFileSync(join(repo, "kotlin/gradle/libs.versions.toml"), "utf8");
  const version = (name: string) => new RegExp(`^${name} = "(.+)"$`, "m").exec(toml)?.[1] ?? `${name} の版が無い`;
  for (const path of ["docs/guide/getting-started.md", "docs/guide/getting-started.en.md"]) {
    const text = readFileSync(join(repo, path), "utf8");
    for (const line of [
      `id("com.android.application") version "${version("agp")}"`,
      `id("org.jetbrains.kotlin.plugin.compose") version "${version("kotlin")}"`,
      `androidx.compose:compose-bom:${version("compose-bom")}"`,
      `androidx.activity:activity-compose:${version("activity")}"`,
    ]) assert.ok(text.includes(line), `${path} に ${line} が無い`);
  }
  const serialization = `id("org.jetbrains.kotlin.plugin.serialization") version "${version("kotlin")}"`;
  assert.ok(readFileSync(join(repo, "docs/guide/app-responsibilities.md"), "utf8").includes(serialization), serialization);
});
