// 右のパネル（デザイン）の「中身」の欄：部品の種類ごとの欄の表と、数の欄の範囲・単位。React に触れない。

import { isExpression, isObject, type Json, type JsonObject } from "./json.ts";
import { isLength } from "./panel-size.ts";

/** JSON と違う数え方で見せる単位。 */
export type Unit = "percent" | "seconds";

const UNIT_SIZE: Readonly<Record<Unit, number>> = { percent: 0.01, seconds: 1000 };
/** 掛け算・割り算で付く端数（0.07 × 100 = 7.000000000000001）を落とす。 */
const tidy = (value: number): number => Number(value.toPrecision(12));

/** JSON の値を、欄に見せる数にする（0.3 → 30 %、4000 → 4 秒）。数でない値（式など）はそのまま。 */
export function toShown(unit: Unit | undefined, value: Json | undefined): Json | undefined {
  return unit === undefined || typeof value !== "number" ? value : tidy(value / UNIT_SIZE[unit]);
}

/** 欄に打った数を、JSON の値に戻す（30 % → 0.3、4 秒 → 4000）。 */
export function fromShown(unit: Unit | undefined, value: Json | undefined): Json | undefined {
  return unit === undefined || typeof value !== "number" ? value : tidy(value * UNIT_SIZE[unit]);
}

/** 内容の欄 1 つ。kind は欄の形。 */
export interface ContentField {
  key: string;
  label: string;
  /**
   * text は打った文字列のまま、value は JSON として読む（配列・数。`${式}` は文字列のまま）。rows は入力欄の行数（1〜100 の整数か式）。
   * rich は何行も書ける欄に、太字・斜体・取り消し線・コード・リンクの記法を書くボタンを添える（押すと format を markdown にする。13.6 節）。
   * markdown はそれに、見出し・箇条書きのボタンを足す（13.7 節）。
   */
  kind: "text" | "icon" | "multiline" | "markdown" | "rich" | "number" | "rows" | "value" | "bool" | "color" | { options: ReadonlyArray<readonly [string, string]> };
  /** スキーマで必須（空にしても消さない）。 */
  required?: boolean;
  /** bool の欄で、書いていないときに入っているか（既定が true のもの・ほかの値で決まるもの）。無ければ切。 */
  on?: (props: JsonObject) => boolean;
  /** 埋め込み先の選び手で選べる値（写真の URL など。親が持つときだけ「選ぶ」を出す。embed.ts の PickKind）。 */
  pick?: "image" | "video" | "product" | "collection";
  /** 運営の人がふだん触らない、仕組みの欄（置き場所・見分けるキー・スクロールの様子など）。「くわしい設定」に畳む。 */
  advanced?: boolean;
  /** 効くが、めったに変えない欄（決まった見た目で足りるもの・決まった用のときだけのもの）。advanced と同じ所に、先に並べて畳む。関数なら、今の props で決まる。 */
  rare?: boolean | ((props: JsonObject) => boolean);
  /** 並べる物・マス目の一覧より上に出す欄（一覧が長いと、下にある欄が見つからない）。 */
  first?: boolean;
  /** number の欄で、長さ（0〜10000・@space/…）でなく数の範囲を持つもの（スキーマの minimum・maximum・exclusiveMinimum・integer）。 */
  range?: NumberRange;
  /** 選ぶ欄で、書いていないときの選択肢（仕様の既定）。「標準」を別に並べず、これを選んだものとして見せる。 */
  base?: string;
  /** 数の欄で、書いていないときの値（仕様の既定）。空の欄に薄く出す。見せる数え方（unit）で書く。 */
  empty?: string;
  /** 数の欄を、JSON と違う数え方で見せる（percent は 0〜1 の割合を %、seconds はミリ秒を秒）。 */
  unit?: Unit;
  /** ほかの値しだいで効く欄が、今効くか（Markdown のときだけの色など）。効かず、値も書いていなければ出さない。無ければいつも出す。 */
  shown?: (props: JsonObject) => boolean;
}

/** 文字を Markdown として読むか（式で決まるものは、読むことがあるとみなす）。 */
const readsMarkdown = (props: JsonObject): boolean => props.format === "markdown" || (typeof props.format === "string" && props.format.includes("${"));

/** 文字の中にリンク・コードの記号があるか（式で決まるものは、あることがあるとみなす）。無ければ、その色の欄は出さない。 */
const holds = (marks: RegExp) => (props: JsonObject): boolean => typeof props.text !== "string" || props.text.includes("${") || marks.test(props.text);
const hasLinkMark = holds(/\]\(|</);
const hasCodeMark = holds(/`|</);

/** 書いた値が文字のとき、その文字か（式で決まるものは、そうなることがあるとみなす）。 */
const mayBe = (value: Json | undefined, ...names: string[]): boolean => typeof value === "string" && (names.includes(value) || value.includes("${"));
/** 書いていて、切・0 でない（式は、入ることがあるとみなす）。 */
const isGiven = (value: Json | undefined): boolean => value !== undefined && value !== null && value !== false && value !== 0;
/** グラフの中に、その形で描く系列があるか（系列ごとの形が無ければ、グラフの形。既定は棒）。 */
const draws = (...shapes: string[]) => (props: JsonObject): boolean => {
  const whole = props.variant ?? "bar";
  if (mayBe(whole, "pie", "donut") && !mayBe(whole)) return false;
  const series = Array.isArray(props.series) ? props.series : [{}];
  return series.some((one) => mayBe((isObject(one) ? one.variant : undefined) ?? whole, ...shapes));
};
const hasAxes = (props: JsonObject): boolean => props.variant !== "pie" && props.variant !== "donut";
const isVertical = (props: JsonObject): boolean => props.axis !== "horizontal";

/** bool の欄が入っているか（書いていなければ既定）。式などの読めない値は切。 */
export function isOn(field: ContentField, props: JsonObject): boolean {
  const value = props[field.key];
  return value === undefined || value === null ? field.on?.(props) === true : value === true;
}

/** 数の欄の範囲。min・max は端を含み、above は端を含まない下限。 */
export interface NumberRange {
  min?: number;
  above?: number;
  max?: number;
  integer?: boolean;
}

/** slider の min・max（-1e15〜1e15。負の数も書ける）。 */
const SLIDER_BOUND: NumberRange = { min: -1e15, max: 1e15 };
/** scrollThreshold（0〜100000）。 */
const SCROLL_THRESHOLD: NumberRange = { min: 0, max: 100000 };
/** list・grid の endThreshold・startThreshold（1〜100 の整数）。 */
const END_THRESHOLD: NumberRange = { min: 1, max: 100, integer: true };
/** grid の minColumnWidth（1 以上の長さ）。 */
const COLUMN_WIDTH: NumberRange = { min: 1, max: 10000 };

/** markdown・html の、文字のほかの欄。 */
const MARKUP: readonly ContentField[] = [
  { key: "spacing", label: "段落の間隔", kind: "number" },
  { key: "linkColor", label: "リンクの色", kind: "color", shown: hasLinkMark },
  { key: "codeBackground", label: "コードの背景", kind: "color", advanced: true, shown: hasCodeMark },
];

const CONTENT: Readonly<Record<string, readonly ContentField[]>> = {
  text: [
    { key: "text", label: "文字", kind: "rich" },
    { key: "format", label: "読み方", kind: { options: [["plain", "そのまま"], ["markdown", "Markdown（太字・リンクなど）"]] }, base: "plain" },
    { key: "linkColor", label: "リンクの色", kind: "color", shown: (props) => readsMarkdown(props) && hasLinkMark(props) },
    { key: "codeBackground", label: "コードの背景", advanced: true, kind: "color", shown: (props) => readsMarkdown(props) && hasCodeMark(props) },
  ],
  markdown: [
    { key: "text", label: "Markdown の文字", kind: "markdown" },
    ...MARKUP,
  ],
  html: [
    { key: "text", label: "HTML の文字", kind: "multiline" },
    ...MARKUP,
  ],
  button: [
    { key: "title", label: "ラベル", kind: "multiline" },
    { key: "disabled", label: "押せなくする", kind: "bool" },
  ],
  image: [
    { key: "url", label: "画像の URL", kind: "text", required: true, pick: "image" },
    { key: "contentMode", label: "合わせ方", kind: { options: [["fit", "全体を入れる"], ["fill", "枠を埋める"]] }, base: "fit" },
    { key: "alt", label: "写真の説明（読み上げに使う）", kind: "text" },
    { key: "zoomable", label: "ピンチで拡大できる", kind: "bool" },
  ],
  video: [
    { key: "url", label: "動画の URL", kind: "text", required: true, pick: "video" },
    { key: "poster", label: "再生前の画像の URL", kind: "text", pick: "image" },
    { key: "autoplay", label: "見えたら自動で再生（音なし）", kind: "bool" },
    { key: "loop", label: "繰り返す", kind: "bool" },
    { key: "muted", label: "音を消す", kind: "bool", on: (props) => props.autoplay === true },
    { key: "controls", label: "再生の操作を出す", kind: "bool", on: () => true },
    { key: "contentMode", label: "合わせ方", kind: { options: [["fit", "全体を入れる"], ["fill", "枠を埋める"]] }, base: "fit" },
    { key: "alt", label: "動画の説明（読み上げに使う）", kind: "text" },
  ],
  map: [
    // 真ん中は、内容の欄の「地図の真ん中」（ItemListEditor.tsx）で 1 つにまとめて直す。ここは式で決めるとき用。
    { key: "latitude", label: "真ん中の緯度", kind: "number", range: { min: -90, max: 90 }, advanced: true },
    { key: "longitude", label: "真ん中の経度", kind: "number", range: { min: -180, max: 180 }, advanced: true },
    { key: "zoom", label: "縮尺（0〜20。大きいほど近くに寄る）", kind: "number", range: { min: 0, max: 20 } },
    { key: "interactive", rare: true, label: "指で動かせる", kind: "bool", on: () => true },
    { key: "alt", label: "読み上げの説明", kind: "text" },
  ],
  icon: [
    // 組み込みの名前（home・search・heart.fill など）のほか、アプリが登録した名前も書けるので、選択肢にしない。
    { key: "name", label: "アイコン", kind: "icon", required: true },
    { key: "size", label: "大きさ", kind: "number" },
    { key: "color", label: "色", kind: "color" },
    { key: "alt", label: "アイコンの説明（読み上げに使う）", kind: "text" },
  ],
  textField: [
    { key: "placeholder", label: "空のときの文字", kind: "text" },
    { key: "bind", label: "入れた値の置き場所", kind: "text", required: true, advanced: true },
    {
      key: "keyboard",
      label: "キーボード",
      kind: { options: [["text", "ふつう"], ["email", "メール"], ["number", "数字"], ["decimal", "小数"], ["phone", "電話"], ["url", "URL"]] },
      base: "text",
    },
    { key: "secure", rare: true, label: "伏せ字にする", kind: "bool" },
    { key: "maxLength", rare: true, label: "打てる文字の数（空なら制限なし）", kind: "number", range: { min: 1, max: 10000, integer: true } },
    { key: "minRows", label: "はじめの高さ（行の数）", kind: "rows", empty: "1" },
    { key: "maxRows", label: "長い文のとき、何行まで広がるか（2 以上にすると改行できる）", kind: "rows" },
    {
      key: "submitLabel",
      rare: true,
      label: "キーボードの決定ボタン",
      kind: { options: [["done", "完了"], ["next", "次へ"], ["send", "送信"], ["search", "検索"], ["go", "移動"]] },
    },
    // autocorrect は出さない（bool の入力は「指定なし」と false を分けられない。詳細で書く）。
    {
      key: "autocapitalize",
      advanced: true,
      label: "自動の大文字（空なら欄の種類で決める）",
      kind: { options: [["none", "しない"], ["words", "単語の頭"], ["sentences", "文の頭"], ["characters", "全部"]] },
    },
    { key: "disabled", rare: true, label: "入力できなくする", kind: "bool" },
  ],
  toggle: [
    { key: "label", label: "ラベル", kind: "text" },
    { key: "bind", label: "オン・オフの置き場所", kind: "text", required: true, advanced: true },
    { key: "variant", label: "見た目", kind: { options: [["switch", "スイッチ"], ["checkbox", "チェックボックス"]] }, base: "switch" },
    { key: "tint", label: "オンの色", kind: "color" },
    { key: "disabled", rare: true, label: "切り替えられなくする", kind: "bool" },
  ],
  panel: [
    { key: "bind", label: "開いているかの置き場所（true の間だけ開く）", kind: "text", required: true, advanced: true },
    { key: "edge", label: "出てくる方向", kind: { options: [["bottom", "下（シート）"], ["start", "左（引き出し）"], ["end", "右（引き出し）"]] }, base: "bottom" },
  ],
  picker: [
    { key: "placeholder", label: "選ぶ前の文字", kind: "text" },
    { key: "bind", label: "選んだ値の置き場所", kind: "text", required: true, advanced: true },
    { key: "valueKey", label: "選択肢の値のキー（id など）", kind: "text", advanced: true },
    { key: "labelKey", label: "選択肢の文字のキー（name など）", kind: "text", advanced: true },
    { key: "disabled", rare: true, label: "選べなくする", kind: "bool" },
  ],
  datePicker: [
    { key: "placeholder", label: "選ぶ前の文字", kind: "text" },
    { key: "bind", label: "選んだ日の置き場所", kind: "text", required: true, advanced: true },
    { key: "disabled", rare: true, label: "選べなくする", kind: "bool" },
  ],
  calendar: [
    { key: "bind", label: "選んだ日の置き場所", kind: "text", required: true, advanced: true },
    { key: "range", label: "期間（始まり〜終わり）を選ぶ", kind: "bool" },
    { key: "weekStart", rare: true, label: "週の始まり", kind: { options: [["sunday", "日曜"], ["monday", "月曜"]] }, base: "sunday" },
    { key: "locale", label: "月・曜日の言語", kind: { options: [["en", "英語"], ["ja", "日本語"], ["zh-Hant", "中国語（繁体字）"], ["zh-Hans", "中国語（簡体字）"], ["ko", "韓国語"]] }, base: "en" },
    { key: "tint", label: "選んだ日の色", kind: "color" },
    { key: "disabled", rare: true, label: "選べなくする", kind: "bool" },
  ],
  slider: [
    { key: "bind", label: "選んだ値の置き場所", kind: "text", required: true, advanced: true },
    { key: "min", label: "最小", kind: "number", empty: "0", range: SLIDER_BOUND },
    { key: "max", label: "最大", kind: "number", empty: "1", range: SLIDER_BOUND },
    { key: "step", label: "いくつずつ動かすか（空ならなめらか）", kind: "number", range: { above: 0 } },
    { key: "range", label: "範囲（下限〜上限）を選ぶ", kind: "bool" },
    { key: "tint", label: "選んだ所の色", kind: "color" },
    { key: "disabled", rare: true, label: "動かせなくする", kind: "bool" },
  ],
  divider: [
    { key: "thickness", label: "太さ", kind: "number" },
    { key: "color", label: "色", kind: "color" },
  ],
  progress: [
    { key: "value", label: "どこまで進んだか（%。空なら、終わりの決まっていない動き続ける形）", kind: "number", range: { min: 0, max: 1 }, unit: "percent" },
    { key: "shape", label: "形", kind: { options: [["bar", "バー"], ["circle", "円"]] }, base: "bar" },
    { key: "color", label: "進んだ所の色", kind: "color" },
    { key: "trackColor", label: "残りの所の色", kind: "color" },
  ],
  skeleton: [
    { key: "shape", label: "形", kind: { options: [["text", "文字の行"], ["rect", "箱"], ["circle", "丸"]] }, base: "text" },
    { key: "lines", label: "行の数（文字の行のとき。1〜20）", kind: "number", range: { min: 1, max: 20, integer: true }, shown: (props) => mayBe(props.shape ?? "text", "text") },
    { key: "color", label: "色", kind: "color" },
  ],
  firstFit: [{ key: "axis", label: "どちら向きに収まるかを見る", kind: { options: [["horizontal", "横（幅）"], ["vertical", "縦（高さ）"]] }, base: "horizontal" }],
  marquee: [
    { key: "speed", label: "速さ（1 秒に進む量）", kind: "number", empty: "30", range: { above: 0, max: 1000 } },
    { key: "direction", label: "流れる向き", kind: { options: [["start", "先頭へ（左へ）"], ["end", "末尾へ（右へ）"]] }, base: "start" },
    { key: "spacing", label: "間隔", kind: "number" },
    { key: "alignment", label: "中の物の縦のそろえ方", kind: { options: [["start", "上"], ["center", "中央"], ["end", "下"]] }, base: "center" },
  ],
  qrCode: [
    { key: "value", label: "QR コードに入れる文字や URL（空なら何も描かない）", kind: "text" },
    { key: "errorCorrection", label: "汚れても読める強さ（上げるほど模様が細かくなる）", kind: { options: [["low", "低（約 7%）"], ["medium", "中（約 15%）"], ["quartile", "やや高（約 25%）"], ["high", "高（約 30%）"]] }, base: "medium" },
    { key: "color", label: "模様の色（空なら黒）", kind: "color" },
  ],
  barcode: [
    { key: "value", label: "バーコードに入れる番号（英数字と記号 80 文字まで。空なら何も描かない）", kind: "text" },
    { key: "color", label: "線の色（空なら黒）", kind: "color" },
  ],
  table: [
    { key: "columns", label: "列の見出し（左から順に。例: [\"サイズ\", \"着丈\"]）", kind: "value", required: true },
    { key: "rows", label: "行（上から順に、1 行ずつ左からのセル。例: [[\"S\", 66], [\"M\", 69]]。色や ✓ を付けるセルは {\"text\": \"¥980\", \"color\": \"#D00\"}・{\"icon\": \"check\", \"alt\": \"あり\"}）", kind: "value" },
    { key: "header", label: "見出しの行を出す", kind: "bool", on: () => true },
    { key: "headerColor", rare: true, label: "見出しの文字の色", kind: "color", shown: (props) => props.header !== false },
    { key: "headerBackground", rare: true, label: "見出しの行の色", kind: "color", shown: (props) => props.header !== false },
    { key: "rowHeader", label: "左の列を見出しにする（太字にする）", kind: "bool" },
    { key: "frozenColumns", rare: true, label: "横に収まらないとき、左から止めておく列の数（表が横にスクロールする。空なら止めずに折り返す）", kind: "number", range: { min: 0, max: 11, integer: true } },
    { key: "frozenBackground", rare: true, label: "止めた列の後ろの色（空なら画面と同じ）", kind: "color", shown: (props) => isGiven(props.frozenColumns) },
    { key: "striped", label: "1 行おきに塗る", kind: "bool" },
    { key: "gridLines", rare: true, label: "区切りの線", kind: { options: [["rows", "行の間"], ["all", "行と列の間"], ["none", "引かない"]] }, base: "rows" },
    { key: "stripeColor", label: "1 行おきに塗る色", kind: "color", shown: (props) => isGiven(props.striped) },
    { key: "dividerColor", rare: true, label: "線の色", kind: "color", shown: (props) => props.gridLines !== "none" },
    { key: "cellPadding", rare: true, label: "セルの内側の余白（空なら横 12・縦 8）", kind: "number" },
    { key: "bind", label: "並べ替えの置き場所（列に \"sortable\": true を書くと、見出しを押して並べ替えられる）", kind: "text", advanced: true },
  ],
  chart: [
    { key: "variant", first: true, label: "グラフの形", kind: { options: [["bar", "棒"], ["line", "折れ線"], ["area", "面"], ["pie", "円"], ["donut", "ドーナツ"]] }, base: "bar" },
    { key: "items", label: "項目（例: [{\"月\": \"1月\", \"売上\": 120}]。届いたデータの配列も使える）", kind: "value", required: true },
    { key: "label", label: "項目の名前を書いた所（例: 月）", kind: "text" },
    { key: "series", label: "グラフにする値（例: [{\"name\": \"売上\", \"value\": \"売上\"}]。\"variant\": \"line\" を足した値は棒の上に線で重ねる）", kind: "value", required: true },
    { key: "stacked", label: "積み上げる", kind: "bool", shown: (props) => hasAxes(props) && !(Array.isArray(props.series) && props.series.length < 2) },
    { key: "gradient", rare: true, label: "棒・面をグラデーションで塗る", kind: "bool", shown: draws("bar", "area") },
    { key: "curve", label: "線のつなぎ方", kind: { options: [["linear", "まっすぐ"], ["smooth", "なめらか"]] }, base: "linear", shown: draws("line", "area") },
    { key: "tooltip", rare: true, label: "押すと値を吹き出しで出す", kind: "bool" },
    { key: "animate", rare: true, label: "出たときに伸ばして描く", kind: "bool" },
    { key: "min", label: "縦の目盛りの下の端（空なら自動）", kind: "number", range: {}, advanced: true },
    { key: "max", label: "縦の目盛りの上の端（空なら自動）", kind: "number", range: {}, advanced: true },
    { key: "showsLegend", label: "色の説明（凡例）を出す", kind: "bool", on: (props) => props.variant === "pie" || props.variant === "donut" || (Array.isArray(props.series) && props.series.length > 1) },
    { key: "showsGrid", rare: true, label: "目盛りの横線を出す", kind: "bool", on: () => true, shown: hasAxes },
    { key: "valuePrefix", label: "数の前に付ける文字（例: ¥）", kind: "text" },
    { key: "valueSuffix", label: "数の後ろに付ける文字（例: 円・%）", kind: "text" },
    { key: "alt", rare: true, label: "読み上げの説明（空なら数を読み上げる）", kind: "text" },
  ],
  confetti: [
    { key: "count", label: "紙の枚数（1〜300）", kind: "number", empty: "100", range: { min: 1, max: 300, integer: true } },
    { key: "origin", label: "出す所", kind: { options: [["bottom", "下から打ち上げる"], ["top", "上から降らせる"]] }, base: "bottom" },
    { key: "duration", label: "続く時間（秒。1〜10）", kind: "number", unit: "seconds", empty: "4", range: { min: 1000, max: 10000 } },
    { key: "delay", rare: true, label: "舞い始めるまで待つ時間（秒。10 まで）", kind: "number", unit: "seconds", empty: "0", range: { min: 0, max: 10000 } },
    { key: "seed", label: "舞い方の番号（同じなら同じ舞い方）", kind: "number", range: { min: 0, max: 4294967295, integer: true }, advanced: true },
    { key: "trigger", label: "変わると舞わせ直す値", kind: "value", advanced: true },
  ],
  spacer: [{ key: "minLength", label: "いちばん小さい長さ", kind: "number" }],
  scroll: [
    { key: "axis", label: "向き", kind: { options: [["vertical", "縦"], ["horizontal", "横"]] }, base: "vertical" },
    { key: "showsIndicators", rare: true, label: "スクロールバーを出す", kind: "bool", on: () => true },
    { key: "alignment", label: "中の物のそろえ方（横に並べるなら縦の位置、縦に並べるなら横の位置）", kind: { options: [["start", "先頭（上・左）"], ["center", "中央"], ["end", "末尾（下・右）"]] }, base: "start" },
    { key: "scrollState", label: "スクロールの様子を書く先（state の下の名前）", kind: "text", advanced: true },
    { key: "scrollThreshold", label: "潜ったとみなす量", kind: "number", empty: "0", range: SCROLL_THRESHOLD, advanced: true },
  ],
  list: [
    { key: "items", label: "並べるもの（商品の一覧など）", kind: "value", required: true, advanced: true },
    { key: "key", label: "行を見分けるキー", kind: "text", advanced: true },
    { key: "axis", first: true, label: "向き", kind: { options: [["vertical", "縦"], ["horizontal", "横"]] }, base: "vertical" },
    { key: "spacing", first: true, label: "間隔", kind: "number" },
    { key: "endThreshold", label: "末尾の何個前で続きを読むか", kind: "number", empty: "5", range: END_THRESHOLD, advanced: true },
    { key: "startThreshold", label: "先頭の何個前で前のページを読むか", kind: "number", empty: "5", range: END_THRESHOLD, advanced: true },
    { key: "anchor", rare: true, label: "並べ始める端（縦だけ）", kind: { options: [["top", "上から"], ["bottom", "下から（チャット）"]] }, base: "top", shown: isVertical },
    { key: "section", label: "見出しで区切る値（縦だけ）", kind: "text", advanced: true, shown: isVertical },
    { key: "scrollState", label: "スクロールの様子を書く先（state の下の名前）", kind: "text", advanced: true },
    { key: "scrollThreshold", label: "潜ったとみなす量", kind: "number", empty: "0", range: SCROLL_THRESHOLD, advanced: true },
  ],
  grid: [
    { key: "items", label: "並べるもの（商品の一覧など）", kind: "value", required: true, advanced: true },
    { key: "key", label: "行を見分けるキー", kind: "text", advanced: true },
    // 1 列の最小の幅を書くと、ふつうは列の数を使わないので、その隣（畳む所）へ移す。
    { key: "columns", first: true, rare: (props) => isGiven(props.minColumnWidth), label: "列の数", kind: "number", range: { min: 1, max: 12, integer: true } },
    { key: "minColumnWidth", rare: true, label: "1 列の最小の幅（書くと、広い端末で列が増える）", kind: "number", range: COLUMN_WIDTH },
    { key: "spacing", first: true, label: "間隔", kind: "number" },
    { key: "endThreshold", label: "末尾の何個前で続きを読むか", kind: "number", empty: "5", range: END_THRESHOLD, advanced: true },
    { key: "startThreshold", label: "先頭の何個前で前のページを読むか", kind: "number", empty: "5", range: END_THRESHOLD, advanced: true },
    { key: "scrollState", label: "スクロールの様子を書く先（state の下の名前）", kind: "text", advanced: true },
    { key: "scrollThreshold", label: "潜ったとみなす量", kind: "number", empty: "0", range: SCROLL_THRESHOLD, advanced: true },
  ],
  pager: [
    { key: "items", label: "並べるもの（商品の一覧など）", kind: "value", required: true, advanced: true },
    { key: "key", label: "ページを見分けるキー", kind: "text", advanced: true },
    { key: "bind", label: "今のページの置き場所", kind: "text", advanced: true },
    { key: "showsIndicators", label: "ページの点を出す", kind: "bool", on: () => true },
    { key: "indicatorActiveColor", rare: true, label: "今のページの点の色", kind: "color", shown: (props) => props.showsIndicators !== false },
    { key: "indicatorColor", rare: true, label: "ほかのページの点の色", kind: "color", shown: (props) => props.showsIndicators !== false },
  ],
  swipeCards: [
    { key: "items", label: "並べるもの（商品の一覧など）", kind: "value", required: true, advanced: true },
    { key: "key", label: "カードを見分けるキー", kind: "text", advanced: true },
    { key: "bind", label: "払った枚数の置き場所", kind: "text", advanced: true },
    { key: "visibleCount", label: "重ねて見せる枚数（1〜5）", kind: "number", empty: "3", range: { min: 1, max: 5, integer: true } },
    { key: "threshold", rare: true, label: "どこまで払うと決まるか（カードの幅の %）", kind: "number", unit: "percent", empty: "30", range: { above: 0, max: 1 } },
    { key: "leftLabel", rare: true, label: "読み上げの「左へ払う」の名前", kind: "text" },
    { key: "rightLabel", rare: true, label: "読み上げの「右へ払う」の名前", kind: "text" },
  ],
};

/** その部品の内容の欄（無ければ空）。 */
export function contentFields(type: string): readonly ContentField[] {
  return Object.hasOwn(CONTENT, type) ? (CONTENT[type] as readonly ContentField[]) : [];
}

/** 縦に動く枠の中では、一覧は自分で動かないので効かない欄。 */
const OWN_SCROLL_KEYS: ReadonlySet<string> = new Set(["anchor", "scrollState", "scrollThreshold"]);

/** 今の props で出す欄（効かない欄は、値を書いてあるときだけ）。[scrolled] は、縦のスクロールと一緒に動くだけか。 */
export function shownFields(type: string, props: JsonObject, scrolled = false): ContentField[] {
  const idle = (key: string): boolean => scrolled && props.axis !== "horizontal" && OWN_SCROLL_KEYS.has(key);
  return contentFields(type).filter((field) => (!idle(field.key) && (field.shown === undefined || field.shown(props))) || (Object.hasOwn(props, field.key) && props[field.key] !== null));
}

/** 範囲の中の数か、式か。 */
export function inRange(range: NumberRange, value: Json | undefined): boolean {
  if (typeof value !== "number") return isExpression(value);
  if (!Number.isFinite(value)) return false;
  if (range.integer === true && !Number.isInteger(value)) return false;
  if (range.min !== undefined && value < range.min) return false;
  if (range.above !== undefined && value <= range.above) return false;
  return range.max === undefined || value <= range.max;
}

/** 数の内容の欄の門番。範囲を持つ欄はその範囲、持たない欄は長さ（isLength）。 */
export function numberGate(field: ContentField): (value: Json | undefined) => boolean {
  const range = field.range;
  return range === undefined ? isLength : (value) => inRange(range, value);
}
