// HTML の取り込みの読み取りのうち、回した要素（CSS の rotate・transform: rotate()）を回す前の形に戻してから読ませる部分。
// 回した要素の箱（getBoundingClientRect）は、回した後の絵を囲む大きさになり、中の子・文字の行の箱も同じように崩れる。
// 真ん中の位置を変えずに回転だけを外しておけば、箱も文字も回す前の大きさで読め、角度は `rotation` で書ける（rotation も枠の真ん中で回す）。
// html-snapshot.ts と同じく、文字列にしてページに渡すので、外の名前を使わない 1 つの関数に閉じる。

/** 回した要素の角度（度。時計回りが正。-180 より大きく 180 以下）を引く `angleOf` と、ページを元に戻す `restore`。 */
export interface Tilts {
  angleOf(el: Element): number | undefined;
  restore(): void;
}
export type TiltReader = (doc: Document) => Tilts;

export const straightenTilts: TiltReader = (doc) => {
  const view = doc.defaultView;
  const angles = new Map<Element, number>();
  const undo: Array<() => void> = [];
  const tilts: Tilts = {
    angleOf: (el) => angles.get(el),
    restore: () => {
      for (const back of undo.splice(0).reverse()) back();
    },
  };
  if (view === null || doc.body === null) return tilts;
  /** 描いた絵に、向きの分かるものがあるか。無ければ（単色の棒など）、直角に回したものは囲む箱がそのまま絵になる。 */
  const hasFacing = (el: HTMLElement): boolean => {
    if ((el.textContent ?? "").trim() !== "" || el.matches("img, video") || el.querySelector("img, video, input, select, textarea") !== null) return true;
    if (["::before", "::after"].some((pseudo) => !/^(?:none|normal|""|'')$/.test(view.getComputedStyle(el, pseudo).content))) return true;
    const s = view.getComputedStyle(el);
    return s.backgroundImage !== "none" || [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].some((w) => w !== s.borderTopWidth);
  };
  /** SVG だけのアイコンか。向きは取り込みが SVG の中身に書き写す（html-turn.ts）。 */
  const isIcon = (el: HTMLElement): boolean => {
    // 地・枠線のある箱は、箱ごと回す。
    const s = view.getComputedStyle(el);
    if (el.tagName !== "IMG" && (s.backgroundImage !== "none" || !/^(?:transparent|rgba\(.*,\s*0\))$/.test(s.backgroundColor) || Number.parseFloat(s.borderTopWidth) > 0)) return false;
    const drawn = el.querySelectorAll("svg, img");
    const svgImage = (img: Element): boolean => /^data:image\/svg|\.svg(?:[?#]|$)/i.test(img.getAttribute("src") ?? "");
    if (el.tagName === "IMG") return svgImage(el);
    return drawn.length > 0 && (el.textContent ?? "").trim() === "" && Array.from(drawn).every((d) => d.tagName.toLowerCase() === "svg" || svgImage(d));
  };
  // 先に全部を測ってから書き換える（書き換えるたびに描き直させない）。計算は親の座標の中で閉じるので、回した要素の入れ子でも順番によらない。
  const found: Array<{ el: HTMLElement; angle: number; matrix: string }> = [];
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>("*"))) {
    // SVG の中の要素は offsetWidth を持たない。描かれない要素は大きさが 0。
    if (!(el.offsetWidth > 0 && el.offsetHeight > 0)) continue;
    const s = view.getComputedStyle(el);
    const turn = s.getPropertyValue("rotate").trim();
    // 縦書きは、字の向きも書体で変わり、横書きの文字に写すので、外さずに知らせに回す（html-unsupported.ts）。
    if (s.writingMode !== "horizontal-tb") continue;
    if (s.display === "inline" || (s.transform === "none" && (turn === "none" || turn === ""))) continue;
    const m = s.transform === "none" ? [1, 0, 0, 1, 0, 0] : (/^matrix\(([^)]*)\)$/.exec(s.transform)?.[1]?.split(",").map(Number) ?? []);
    const own = turn === "none" || turn === "" ? 0 : Number(/^(-?[\d.e+-]+)deg$/.exec(turn)?.[1] ?? "NaN");
    const scale = s.getPropertyValue("scale").trim();
    const [sx, sy = sx] = scale === "none" || scale === "" ? [1] : scale.split(/\s+/).map(Number);
    // 3 次元の回転・拡大は読まない。
    if (m.length !== 6 || ![...m, own, sx, sy].every((v) => Number.isFinite(v))) continue;
    // rotate → scale → transform の順に掛ける（CSS Transforms 2）。
    const [cos, sin] = [Math.cos((own * Math.PI) / 180), Math.sin((own * Math.PI) / 180)];
    const [p, q, r, t, e, f] = [m[0]! * sx!, m[1]! * sy!, m[2]! * sx!, m[3]! * sy!, m[4]! * sx!, m[5]! * sy!];
    const [a, b, c, d] = [cos * p - sin * q, sin * p + cos * q, cos * r - sin * t, sin * r + cos * t];
    const size = Math.hypot(a, b);
    // 裏返し・ゆがみ・縦横で違う拡大の混ざったものは、角度 1 つでは書けない。
    if (size < 0.01 || Math.abs(a - d) > 0.01 * size || Math.abs(b + c) > 0.01 * size) continue;
    const angle = Math.round((Math.atan2(b, a) * 1800) / Math.PI) / 10;
    if (Math.abs(angle) < 0.5 || isIcon(el) || (angle % 90 === 0 && !hasFacing(el))) continue;
    // 真ん中（回す中心からの位置 x, y）が、回す前と同じ所に来るように動かす。
    const origin = s.transformOrigin.split(/\s+/).map((v) => Number.parseFloat(v));
    const [x, y] = [el.offsetWidth / 2 - (origin[0] ?? 0), el.offsetHeight / 2 - (origin[1] ?? 0)];
    const moveX = a * x + c * y - size * x + cos * e - sin * f;
    const moveY = b * x + d * y - size * y + sin * e + cos * f;
    const near = (value: number, to: number): number => (Math.abs(value - to) < 0.01 ? to : Math.round(value * 1000) / 1000);
    found.push({ el, angle, matrix: `matrix(${near(size, 1)}, 0, 0, ${near(size, 1)}, ${near(moveX, 0)}, ${near(moveY, 0)})` });
  }
  for (const { el, angle, matrix } of found) {
    const before = el.getAttribute("style");
    undo.push(() => (before === null ? el.removeAttribute("style") : el.setAttribute("style", before)));
    for (const [name, value] of [["transition", "none"], ["rotate", "none"], ["scale", "none"], ["transform", matrix]] as const) el.style.setProperty(name, value, "important");
    angles.set(el, angle);
  }
  return tilts;
};
