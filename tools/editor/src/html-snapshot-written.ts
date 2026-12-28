// HTML の取り込みの読み取りのうち、CSS に書いた幅の決め方（決まった px か割合か、メディアクエリで変わる grid の列の数など）。
// 描いた幅の計算済みのスタイルには出ないので、CSS に書いた値とスタイルシートの規則を読む。
// html-snapshot.ts と同じく、文字列にしてページに渡すので、外の名前を使わない 1 つの関数に閉じる。
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** ページの要素ごとの、CSS に書いた幅の決め方の読み手。書いていなければ・読めなければ undefined。 */
export type WrittenReader = (doc: Document) => (el: Element) => SnapshotBox["written"];

export const readWritten: WrittenReader = (doc) => {
  const view = doc.defaultView;
  if (view === null) return () => undefined;
  // grid の列を決める規則と、それが効く画面の幅（min-width・max-width だけのメディアクエリ）。書いた順。
  // 同じ幅の n 列でないものの count は 0。別のサーバのスタイルシートは読めないので飛ばす。
  type Widths = { from: number; to: number };
  const columnRules: Array<Widths & { selector: string; count: number; important: boolean; layer: string }> = [];
  const mediaWidths = (query: string, outer: Widths): Widths | null => {
    const out = { ...outer };
    if (query.trim() === "") return out;
    for (const part of query.trim().split(" and ")) {
      if (/^(?:only )?(?:screen|all)$/.test(part)) continue;
      const found = /^\((?:(min|max)-width:|width (>=|<=))\s*([\d.]+)(px|r?em)\)$/.exec(part);
      if (found === null) return null;
      const at = Number.parseFloat(found[3]!) * (found[4] === "px" ? 1 : 16);
      if (found[1] === "min" || found[2] === ">=") out.from = Math.max(out.from, at);
      else out.to = Math.min(out.to, at);
    }
    return out;
  };
  const supported = (condition: string): boolean => {
    try {
      return (view as Window & typeof globalThis).CSS.supports(condition);
    } catch {
      return false;
    }
  };
  type Rule = CSSRule & { media?: MediaList; conditionText?: string; name?: string; selectorText?: string; style?: CSSStyleDeclaration; cssRules?: CSSRuleList };
  const readRules = (owner: { cssRules: CSSRuleList }, widths: Widths, layer: string, outer: string | null, depth: number): void => {
    let rules: Rule[] = [];
    try {
      rules = Array.from(owner.cssRules) as Rule[];
    } catch {
      return;
    }
    for (const rule of rules) {
      const at = rule.media === undefined ? widths : mediaWidths(rule.media.mediaText, widths);
      // 入れ物の大きさで変わる規則（@container）は、画面の幅では決まらないので読まない。
      if (at === null || "containerName" in rule) continue;
      if (rule.media === undefined && rule.conditionText !== undefined && !supported(rule.conditionText)) continue;
      // 規則の中に入れ子で書いたセレクタ（& を含む）は読まない。入れ子の @media の中の宣言は、外のセレクタのもの。
      if (rule.selectorText !== undefined && outer !== null) continue;
      const selector = rule.selectorText ?? outer;
      const columns = rule.style?.getPropertyValue("grid-template-columns").trim() ?? "";
      if (selector !== null && columns !== "") {
        const repeated = /^repeat\((\d+),\s*(?:minmax\([^,()]+,\s*[\d.]+fr\)|[\d.]+fr)\)$/.exec(columns);
        const count = repeated !== null ? Number.parseInt(repeated[1]!, 10) : /^1fr(?: 1fr)*$/.test(columns) ? columns.split(" ").length : columns === "none" ? 1 : 0;
        columnRules.push({ ...at, selector, count, important: rule.style!.getPropertyPriority("grid-template-columns") !== "", layer });
      }
      // 名前の無い @layer は、1 つずつ別の層。
      const inside = rule.constructor.name === "CSSLayerBlockRule" ? `${layer}/${rule.name || `#${columnRules.length}`}` : layer;
      if (rule.cssRules !== undefined && depth < 8) readRules(rule as { cssRules: CSSRuleList }, at, inside, selector, depth + 1);
    }
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    const widths = sheet.disabled ? null : mediaWidths(sheet.media.mediaText, { from: 0, to: Number.POSITIVE_INFINITY });
    if (widths !== null) readRules(sheet, widths, "", null, 0);
  }
  /** `selector` のうち `el` に当たるものの詳細度（大きいほど勝つ）。当たらなければ null、数えられない書き方（:is など）は NaN。 */
  const weightOf = (el: Element, selector: string): number | null => {
    try {
      if (!el.matches(selector)) return null;
      const plain = selector.replace(/\\./g, "_");
      if (/:(?:is|not|where|has|nth-)/.test(plain)) return Number.NaN;
      const parts = /[("']/.test(plain) || selector.includes("\\,") ? [selector] : selector.split(",");
      return Math.max(
        ...parts.filter((part) => el.matches(part)).map((part) => {
          const bare = part.replace(/\\./g, "_");
          const count = (pattern: RegExp): number => (bare.match(pattern) ?? []).length;
          return count(/#[\w-]+/g) * 1e6 + count(/\.[\w-]+|\[[^\]]*\]|(?<!:):[a-z][\w-]*/g) * 1e3 + count(/(?:^|[\s>+~])[a-z][\w-]*|::[\w-]+/gi);
        }),
      );
    } catch {
      return null;
    }
  };
  /**
   * grid（計算済みのスタイル `parent`）の子 `el` の入る列の決め方と、列にちょうど入っているか。残りを割合で分ける列（1fr 2fr・repeat(2, 1fr)・
   * minmax(0, 1fr)）の無い grid・何列にもまたがる子は undefined。
   */
  const trackOf = (el: Element, parent: CSSStyleDeclaration): { track: "fraction" | "fixed" | "content"; full: boolean } | undefined => {
    const text = String(el.parentElement!.computedStyleMap().get("grid-template-columns") ?? "");
    const plain = text.replace(/repeat\((\d+), ((?:[^()]|\([^()]*\))*)\)/g, (_, count: string, tracks: string) => `${tracks} `.repeat(Math.min(100, Number(count))));
    const written = plain.match(/[\w-]+\([^)]*\)|[^\s(]+/g) ?? [];
    const drawn = parent.gridTemplateColumns.split(" ").map(Number.parseFloat);
    const shares = written.map((track) => /([\d.]+)fr\)?$/.exec(track)?.[1]);
    if (written.length !== drawn.length || shares.every((s) => s === undefined)) return undefined;
    const width = (el as HTMLElement).offsetWidth;
    const holder = el.parentElement as HTMLElement;
    let left = holder.getBoundingClientRect().left + holder.clientLeft + (Number.parseFloat(parent.paddingLeft) || 0);
    const at = el.getBoundingClientRect().left;
    for (const [i, track] of drawn.entries()) {
      if (at >= left - 1 && at + width <= left + track + 1) {
        const kind = shares[i] !== undefined ? "fraction" : /^[\d.]+px$/.test(written[i]!) ? "fixed" : /^(?:auto|max-content|min-content|fit-content\(.*\))$/.test(written[i]!) ? "content" : undefined;
        return kind === undefined ? undefined : { track: kind, full: Math.abs(track - width) < 1 };
      }
      left += track + (Number.parseFloat(parent.columnGap) || 0);
    }
    return undefined;
  };
  /** 今の幅より広い画面での、grid の列の数（列の数が変わりうる幅ごと。狭い順）。読めなければ空。 */
  const wider = (el: Element): Array<{ width: number; count: number }> => {
    // style 属性に書いた列は、どの幅でも規則に勝つ。
    if ((el as HTMLElement).style?.getPropertyValue("grid-template-columns")) return [];
    const rules = columnRules.flatMap((rule) => {
      const weight = weightOf(el, rule.selector);
      return weight === null ? [] : [{ ...rule, weight }];
    });
    // 勝ち負けを決められないもの（!important・層の違う規則・数えられない詳細度）が混じれば、読まない。
    if (rules.length > 1 && (rules.some((rule) => rule.important || Number.isNaN(rule.weight)) || new Set(rules.map((rule) => rule.layer)).size > 1)) return [];
    const edges = rules.flatMap((rule) => [rule.from, Math.floor(rule.to) + 1]).filter((width) => width > view.innerWidth && Number.isFinite(width));
    const out: Array<{ width: number; count: number }> = [];
    for (const width of [...new Set(edges)].sort((a, b) => a - b)) {
      const live = rules.filter((rule) => rule.from <= width && width <= rule.to);
      const best = Math.max(...live.map((rule) => rule.weight));
      const count = live.filter((rule) => rule.weight === best).at(-1)?.count ?? 1;
      // 読めない列（200px 1fr など）になる幅から先は、同じ幅の列では書けない。
      if (count === 0) break;
      out.push({ width, count });
    }
    return out;
  };
  /** 左右の余白と枠線の和（px）。 */
  const edgesOf = (own: CSSStyleDeclaration): number => [own.paddingLeft, own.paddingRight, own.borderLeftWidth, own.borderRightWidth].reduce((n, text) => n + (Number.parseFloat(text) || 0), 0);
  /**
   * 計算した px でなく、CSS に書いた幅の決め方。描いた幅だけでは、決まった幅（150px）と割合の幅（calc(50% - 4px)）、auto の左右の margin と
   * px の margin を見分けられない。読めないブラウザ（computedStyleMap が無い）では付けない。
   */
  return (el) => {
    if (typeof el.computedStyleMap !== "function") return undefined;
    const map = el.computedStyleMap();
    const value = (name: string): string => String(map.get(name) ?? "");
    const parent = el.parentElement === null ? null : view.getComputedStyle(el.parentElement);
    const inRow = parent !== null && parent.display.endsWith("flex") && !parent.flexDirection.startsWith("column");
    const inGrid = parent !== null && parent.display.endsWith("grid"); // % はマスの幅に対する割合
    const basis = inRow ? value("flex-basis") : "auto";
    const width = basis === "auto" || basis === "content" || basis === "" ? value("width") : basis;
    const out: NonNullable<SnapshotBox["written"]> = {};
    if (/^[\d.]+px$/.test(width)) out.width = "fixed";
    else if (width.includes("%") && !inGrid) out.width = "ratio";
    const own = view.getComputedStyle(el);
    const cell = inGrid ? trackOf(el, parent) : undefined;
    if (cell !== undefined) out.track = cell.track;
    // flex: 1 1 0・grid の fr の列も、親の幅の割合で決まる（flex: 1 は flex-basis が 0% なので上で当たる）。
    if ((inRow && Number.parseFloat(own.flexGrow) > 0 && /^0(px)?$/.test(basis)) || ((width === "auto" || width === "100%") && cell?.track === "fraction" && cell.full)) out.width = "ratio";
    if (value("margin-left") === "auto" && value("margin-right") === "auto" && /^[\d.]+px$/.test(own.maxWidth)) {
      out.centerLimit = Math.round((Number.parseFloat(own.maxWidth) + (own.boxSizing === "border-box" ? 0 : edgesOf(own))) * 100) / 100;
    }
    if (value("margin-left") === "auto" && value("margin-right") === "auto" && out.width === "fixed") out.centered = true;
    // 幅を書かず、左右に同じ余白（auto でない margin）を書いた箱。描いた px では、真ん中に置いた箱（margin: 0 auto）と見分けられない。
    if (width === "auto" && value("margin-left") !== "auto" && value("margin-right") !== "auto" && Number.parseFloat(own.marginLeft) > 0 && own.marginLeft === own.marginRight) out.inset = true;
    if (own.display.endsWith("grid")) {
      const auto = /^repeat\(auto-fi(?:t|ll), minmax\((?:min\(100%, ([\d.]+)px\)|min\(([\d.]+)px, 100%\)|([\d.]+)px), [\d.]+fr\)\)$/.exec(value("grid-template-columns"));
      if (auto !== null) out.minColumn = Number.parseFloat(auto[1] ?? auto[2] ?? auto[3] ?? "");
      else {
        const more = wider(el);
        if (more.length > 0) out.columnsAt = more;
      }
    } else if (inRow && parent.flexWrap === "wrap" && Number.parseFloat(own.flexGrow) > 0 && /^[\d.]+px$/.test(basis)) {
      const size = Number.parseFloat(basis) + (own.boxSizing === "border-box" ? 0 : edgesOf(own));
      if (size >= 1) out.minColumn = Math.round(size * 100) / 100;
    }
    return Object.keys(out).length === 0 ? undefined : out;
  };
};
