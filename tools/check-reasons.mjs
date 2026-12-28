// tools/ の src で、理由があるときだけ使う書き方に、すぐ上の行の理由のコメントが付いているかを見る。
// 一度なくした書き方が、後から足したコードで戻っていたため。oxlint に無い決まりだけをここに置く。`pnpm run lint` で回す。
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** 書き方と、代わりに使うもの。 */
const RULES = [
  [/(?<![\w.])use(Layout|Insertion)?Effect\(/, "描くときに導く・押したときの処理にするか、useWindowEvent・useLoad・useLatest・dom-refs.ts を使う"],
  [/\bas unknown as\b/, "型の宣言を直す"],
  [/"(error|failed)" in /, "結果は Result（editor/src/result.ts）にして ok で分ける"],
  [/typeof [\w.]+ === "object".*!Array\.isArray\(/, "isObject・isRecord（editor/src/json.ts）を使う"],
];
/** isObject・isRecord の定義がある所。 */
const DEFINITIONS = "tools/editor/src/json.ts";

const root = join(import.meta.dirname, "..");
const isComment = (line) => /^\s*(\/\/|\/?\*)/.test(line);

/** 理由の無い所（1 始まりの行の番号と、代わりに使うもの）。 */
export function missingReasons(source) {
  const lines = source.split("\n");
  return lines.flatMap((line, i) => {
    if (isComment(line) || (i > 0 && isComment(lines[i - 1]))) return [];
    return RULES.filter(([pattern]) => pattern.test(line)).map(([, instead]) => ({ line: i + 1, instead }));
  });
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const files = globSync("tools/*/src/**/*.{ts,tsx}", { cwd: root }).filter((file) => !file.includes("/generated/") && file !== DEFINITIONS);
  const found = files.flatMap((file) => missingReasons(readFileSync(join(root, file), "utf8")).map(({ line, instead }) => `${file}:${line} ${instead}。要るなら、すぐ上の行に理由をコメントで書く`));
  for (const text of found) console.error(text);
  if (files.length === 0) console.error("調べるファイルが見つからない");
  process.exitCode = found.length > 0 || files.length === 0 ? 1 : 0;
}
