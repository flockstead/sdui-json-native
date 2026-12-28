import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { mergeEdits } from "../src/merge-edits.ts";

const t = (text: string, more: Record<string, Json> = {}): Json => ({ type: "text", props: { text, fontSize: 16, fontWeight: "bold", ...more } });
const screen = (...children: Json[]): Json => ({ version: 1, body: { type: "column", children } });

/** 両方の向きで合わせて、同じ結果（衝突なし）になることを確かめる。 */
function merges(base: Json, mine: Json, theirs: Json, expected: Json): void {
  assert.deepEqual(mergeEdits(base, mine, theirs), { document: expected, clashes: 0 });
  assert.deepEqual(mergeEdits(base, theirs, mine), { document: expected, clashes: 0 });
}
const clashes = (base: Json, mine: Json, theirs: Json): void => {
  const merged = mergeEdits(base, mine, theirs);
  assert.ok(merged.clashes > 0, JSON.stringify(merged.document));
  assert.ok(mergeEdits(base, theirs, mine).clashes > 0);
};
const base = screen(t("春の特集"), t("🍣❤️"), t("か\u3099"));

test("別々の部品・別々の欄の変更は合わせる", () => {
  merges(base, screen(t("夏の特集"), t("🍣❤️"), t("か\u3099")), screen(t("春の特集"), t("🍣❤️"), t("終わり")), screen(t("夏の特集"), t("🍣❤️"), t("終わり")));
  merges(base, screen(t("夏の特集"), t("🍣❤️"), t("か\u3099")), screen(t("春の特集", { color: "#f00" }), t("🍣❤️"), t("か\u3099")), screen(t("夏の特集", { color: "#f00" }), t("🍣❤️"), t("か\u3099")));
  merges(base, base, screen(t("夏の特集")), screen(t("夏の特集")));
  merges(base, screen(t("同じ")), screen(t("同じ")), screen(t("同じ")));
});

test("片方が足す・消す・並べ替える間に、もう片方が別の部品を直しても合わせる", () => {
  const edited = screen(t("夏の特集"), t("🍣❤️"), t("か\u3099"));
  merges(base, edited, screen(t("帯"), t("春の特集"), t("🍣❤️"), t("か\u3099")), screen(t("帯"), t("夏の特集"), t("🍣❤️"), t("か\u3099")));
  merges(base, edited, screen(t("春の特集"), t("か\u3099")), screen(t("夏の特集"), t("か\u3099")));
  merges(base, edited, screen(t("春の特集"), t("か\u3099"), t("🍣❤️")), screen(t("夏の特集"), t("か\u3099"), t("🍣❤️")));
  merges(base, screen(t("春の特集"), t("か\u3099")), screen(t("春の特集"), t("🍣❤️"), t("か\u3099"), t("足した")), screen(t("春の特集"), t("か\u3099"), t("足した")));
});

test("同じ所に両方が足したら、どちらも残す（ほかの人の分が先）", () => {
  assert.deepEqual(mergeEdits(screen(), screen(t("自分")), screen(t("相手"))), { document: screen(t("相手"), t("自分")), clashes: 0 });
  assert.deepEqual(mergeEdits(base, screen(t("春の特集"), t("🍣❤️"), t("か\u3099"), t("同じ")), screen(t("春の特集"), t("🍣❤️"), t("か\u3099"), t("同じ"))).document, screen(t("春の特集"), t("🍣❤️"), t("か\u3099"), t("同じ")));
});

test("同じ欄を違う値にした・消した部品を直した・部品の種類を替えたら合わせない", () => {
  clashes(base, screen(t("夏の特集"), t("🍣❤️"), t("か\u3099")), screen(t("秋の特集"), t("🍣❤️"), t("か\u3099")));
  clashes(base, screen(t("夏の特集"), t("🍣❤️"), t("か\u3099")), screen(t("🍣❤️"), t("か\u3099")));
  clashes(base, screen(t("春の特集", { color: "#f00" }), t("🍣❤️"), t("か\u3099")), screen({ type: "button", props: { text: "春の特集" } }, t("🍣❤️"), t("か\u3099")));
  assert.deepEqual(mergeEdits(base, screen(t("夏の特集")), screen(t("秋の特集"))).document, screen(t("夏の特集")), "合わないときは手元のまま");
});

test("片方が動かした部品を、もう片方が直したら、動かした先で直す", () => {
  merges(base, screen(t("🍣❤️"), t("春の特集"), t("か\u3099")), screen(t("夏の特集"), t("🍣❤️"), t("か\u3099")), screen(t("🍣❤️"), t("夏の特集"), t("か\u3099")));
});

test("キーの足し引き・null・__proto__ も扱う", () => {
  merges({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 2, c: null }, { a: 1, c: null });
  clashes({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 3 });
  const odd = JSON.parse('{"__proto__":{"x":1},"a":0}') as Json;
  assert.equal(JSON.stringify(mergeEdits({ a: 0 }, { a: 1 }, odd).document), '{"a":1,"__proto__":{"x":1}}');
});

const boxes = (...lists: Json[][]): Json => ({ type: "column", children: lists.map((children) => ({ type: "row", children })) });

test("2 人が同じ部品を別の所へ動かしたら合わせない（二重にしない）。片方だけが動かした・写したなら合わせる", () => {
  const from = boxes([t("❤️"), t("A")], [t("B")], [t("C")]);
  clashes(from, boxes([t("A")], [t("B"), t("❤️")], [t("C")]), boxes([t("A")], [t("B")], [t("C"), t("❤️")]));
  merges(from, boxes([t("A")], [t("B"), t("❤️")], [t("C")]), boxes([t("❤️"), t("A")], [t("B")], [t("C", { color: "#f00" })]), boxes([t("A")], [t("B"), t("❤️")], [t("C", { color: "#f00" })]));
  merges(from, boxes([t("❤️"), t("A")], [t("B"), t("❤️")], [t("C")]), boxes([t("❤️"), t("A")], [t("B")], [t("C"), t("新")]), boxes([t("❤️"), t("A")], [t("B"), t("❤️")], [t("C"), t("新")]));
  // 動かした上に、それぞれ直した。
  clashes(screen(t("X"), t("A"), t("B")), screen(t("A"), t("X", { color: "#f00" }), t("B")), screen(t("A"), t("B"), t("X", { color: "#00f" })));
  // 置いたばかりの同じ部品を別々の所に足したのは、二重ではない。
  merges(from, boxes([t("❤️"), t("A")], [t("B"), t("テキスト")], [t("C")]), boxes([t("❤️"), t("A")], [t("B")], [t("C"), t("テキスト")]), boxes([t("❤️"), t("A")], [t("B"), t("テキスト")], [t("C"), t("テキスト")]));
});

test("取り消しの段に当てるときは、重なった所だけほかの人の分を残し、足された部品を消さない", () => {
  const stepped = (from: Json, mine: Json, theirs: Json) => mergeEdits(from, mine, theirs, { keep: "theirs" }).document;
  // 自分が X を足し、ほかの人が X を直して D を足した後で、X を足す前の段。
  assert.deepEqual(stepped(screen(t("B"), t("X")), screen(t("B")), screen(t("B"), t("X", { color: "#00f" }), t("D"))), screen(t("B"), t("X", { color: "#00f" }), t("D")));
  // 自分が X の色を変え、ほかの人も変えて D を足した。
  assert.deepEqual(stepped(screen(t("X", { color: "#f00" }), t("B")), screen(t("X"), t("B")), screen(t("X", { color: "#00f" }), t("B"), t("D"))), screen(t("X", { color: "#00f" }), t("B"), t("D")));
  // 重なっていなければ、自分の分だけ戻る。
  assert.deepEqual(stepped(screen(t("B"), t("X")), screen(t("B")), screen(t("B"), t("X"), t("D"))), screen(t("B"), t("D")));
});

/** 数を小さくした乱択：衝突なしと答えたら、どちらかが足した・直した値は必ず残り、両方が残した値は消えない。 */
test("乱択：合わせたと答えたら、どちらの変更も消えていない", () => {
  let seed = 7;
  const random = (n: number): number => ((seed = (seed * 1103515245 + 12345) % 2147483648), Math.floor(seed / 65536) % n);
  let merged = 0;
  for (let round = 0; round < 3000; round++) {
    const from = Array.from({ length: random(5) }, (_, i) => `b${i}`);
    const edit = (who: string): string[] => {
      const next = [...from];
      for (let k = random(3); k > 0; k--) {
        const i = random(next.length + 1);
        const kind = random(3);
        if (kind === 0) next.splice(i, 0, `${who}${round}-${k}`);
        else if (kind === 1) next.splice(i, 1);
        else if (i < next.length) next[i] = `${who}${round}-${k}`;
      }
      return next;
    };
    const [mine, theirs] = [edit("m"), edit("t")];
    const result = mergeEdits(from, mine, theirs);
    if (result.clashes > 0) continue;
    merged += 1;
    const out = result.document as string[];
    const label = JSON.stringify({ from, mine, theirs, out });
    for (const item of [...mine, ...theirs]) if (!from.includes(item)) assert.equal(out.filter((x) => x === item).length, 1, label);
    for (const item of from) assert.equal(out.includes(item), mine.includes(item) && theirs.includes(item), label);
  }
  assert.ok(merged > 1000, String(merged));
});

// 乱数の確かめ（save-random.test.ts）で見つかり、短くした並び。
test("動かして直した部品を、もう片方も同じ欄で直していたら、黙ってどちらかを捨てない", () => {
  const from = boxes([t("A"), t("B")], [t("C")]);
  clashes(from, boxes([t("B")], [t("C"), t("A", { color: "#00f" })]), boxes([t("A", { color: "#f00" }), t("B")], [t("C")]));
});

test("箱から箱へ動かして、箱の中身がたまたま入れ替わっても、もう片方が足した部品は同じ箱に残る", () => {
  const [head, one] = [t("見出し"), t("A")];
  const box = (...children: Json[]): Json => ({ type: "column", children });
  const page = (...children: Json[]): Json => ({ version: 1, body: { type: "column", children } });
  const top = box(head);
  const from = page(top, box(one), box());
  // エディタの操作は、変えない部品をそのまま使い回す。
  const mine = page(top, box(), box(one));
  const steps = [{ document: from, single: true }, { document: mine, single: true }];
  const theirs = page(box(t("見出し")), box(t("A"), t("B")), box());
  assert.deepEqual(mergeEdits(from, mine, theirs, { steps }), { document: page(top, box(t("B")), box(one)), clashes: 0 });
});

test("ほかの人が箱を空にして隣の空の箱に足しても、自分が足した部品は隣の箱へ移らない", () => {
  const from = boxes([t("A")], [t("B"), t("C")], []);
  merges(from, boxes([t("A")], [t("B"), t("C")], [t("自分")]), boxes([t("A")], [], []), boxes([t("A")], [], [t("自分")]));
  const { document, clashes: count } = mergeEdits(from, boxes([t("A")], [t("B"), t("C")], [t("自分")]), boxes([t("A")], [], [t("相手")]));
  assert.deepEqual([document, count], [boxes([t("A")], [], [t("相手"), t("自分")]), 0]);
});

test("同じ所に足したものの一部だけが同じなら、合わせずに聞く（取り消しで戻した部品と複製で 3 つになる）", () => {
  clashes(screen(t("B")), screen(t("A"), t("B")), screen(t("A"), t("A"), t("B")));
  merges(screen(t("B")), screen(t("A"), t("B")), screen(t("A"), t("B")), screen(t("A"), t("B")));
});

const picks = (from: Json, mine: Json, theirs: Json): Array<Json | null> =>
  (["mine", "theirs"] as const).map((keep) => {
    const merged = mergeEdits(from, mine, theirs, { keep });
    return merged.clashes > 0 && merged.spots === undefined ? null : merged.document;
  });

test("重なった所だけどちらかにすると、ほかの所は両方の変更が残る", () => {
  const [mine, theirs] = [screen(t("夏の特集"), t("🍣❤️", { color: "#f00" }), t("か\u3099")), screen(t("秋の特集"), t("🍣❤️"), t("か\u3099"), t("足した"))];
  const both = (title: string): Json => screen(t(title), t("🍣❤️", { color: "#f00" }), t("か\u3099"), t("足した"));
  assert.deepEqual(picks(base, mine, theirs), [both("夏の特集"), both("秋の特集")]);
  assert.deepEqual(mergeEdits(base, mine, theirs).spots?.map(({ field, mine: a, theirs: b }) => [field, a, b]), [["props.text", "夏の特集", "秋の特集"]]);
  // 片方が消し、もう片方が直した。
  const photo: Json = { type: "image", props: { url: "https://example.com/a.png" } };
  const gone = screen(t("🍣❤️"), t("か\u3099"), photo);
  assert.deepEqual(picks(base, screen(t("夏の特集"), t("🍣❤️"), t("か\u3099")), gone), [screen(t("夏の特集"), t("🍣❤️"), t("か\u3099"), photo), gone]);
});

test("丸ごと書き直した部品は、消して足したように見えても、選ばなかったほうを残さない", () => {
  const plain = (text: string): Json => ({ type: "text", props: { text } });
  const [from, mine, theirs] = [screen(plain("見出し"), plain("本文")), screen(plain("春の見出し"), plain("自分の本文")), screen(plain("夏の見出し"), plain("本文"), plain("相手の写真"))];
  const both = (title: string): Json => screen(plain(title), plain("自分の本文"), plain("相手の写真"));
  assert.deepEqual(picks(from, mine, theirs), [both("春の見出し"), both("夏の見出し")]);
  assert.deepEqual(picks(from, theirs, mine), [both("夏の見出し"), both("春の見出し")]);
});

test("別々の所へ動かしたときは、重なった所だけでは選べない（どちらかの部品が消える）", () => {
  const from = boxes([t("❤️"), t("A")], [t("B")], [t("C")]);
  assert.deepEqual(picks(from, boxes([t("A")], [t("B"), t("❤️")], [t("C")]), boxes([t("A")], [t("B")], [t("C"), t("❤️")])), [null, null]);
});

test("でたらめに直しても、重なった所だけを選んだときに、選ばなかった所のほかは何も消えない", () => {
  let seed = 163;
  const r = (n: number): number => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return (seed >>> 8) % n;
  };
  const words = (value: unknown): string[] => [...JSON.stringify(value ?? null).matchAll(/[mt]\d+w/g)].map(([word]) => word);
  let picked = 0;
  for (let run = 0; run < 3000; run++) {
    const from = boxes(...Array.from({ length: 1 + r(3) }, (_, i) => Array.from({ length: 1 + r(3) }, (_, k) => t(`元${i}-${k}`))));
    let count = 0;
    const edited = (who: "m" | "t"): Json => {
      const page = JSON.parse(JSON.stringify(from)) as { children: Array<{ children: Json[] }> };
      for (let n = 1 + r(3); n > 0; n--) {
        const list = (page.children[r(page.children.length)] as { children: Json[] }).children;
        const at = r(list.length + 1);
        const word = `${who}${count++}w`;
        const target = list[at] as { props: Record<string, Json> } | undefined;
        // oxlint-disable-next-line no-dupe-else-if -- r は呼ぶたびに別の数を返す。
        if (target === undefined || r(4) === 0) list.splice(at, 0, t(word));
        else if (r(4) === 0) list.splice(at, 1);
        else target.props[r(2) === 0 ? "text" : "color"] = word;
      }
      return page as unknown as Json;
    };
    const [mine, theirs] = [edited("m"), edited("t")];
    for (const keep of ["mine", "theirs"] as const) {
      const merged = mergeEdits(from, mine, theirs, { keep });
      if (merged.spots === undefined) continue;
      picked++;
      const now = words(merged.document);
      const story = JSON.stringify({ from, mine, theirs, merged });
      assert.equal(new Set(now).size, now.length, `二重 ${story}`);
      const [chosen, other] = keep === "mine" ? [mine, theirs] : [theirs, mine];
      for (const word of words(chosen)) assert.ok(now.includes(word), `選んだ方の ${word} が無い ${story}`);
      const lost = merged.spots.flatMap((spot) => words(keep === "mine" ? spot.theirs : spot.mine));
      for (const word of words(other)) assert.ok(now.includes(word) || lost.includes(word), `見せずに ${word} を消した ${story}`);
    }
  }
  assert.ok(picked > 200, `選べたのは ${picked} 回`);
});
