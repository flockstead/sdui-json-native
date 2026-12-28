// ほかの道具（CSS・React Native・SwiftUI・Jetpack Compose など）の名前で書いたキー・type に、sdui-json-native の名前を添える表と関数（
// release-keys.ts・release-types.ts から呼ぶ）。綴りの近さだけで勧めると、onClick に onLink、if に id を勧めてしまう。
//
// 表の値は、ある所だけで使う（button に無い text は勧めない）。どれも無ければ、綴りの近い名前を勧める。

type Names = Readonly<Record<string, readonly string[]>>;

/** ノード・props のキー（小文字）→ 正しい名前の候補（書ける所にある初めの 1 つを勧める）。 */
const KEYS: Names = {
  onclick: ["onTap"],
  onpress: ["onTap"],
  ontouch: ["onTap"],
  action: ["onTap"],
  onlongclick: ["onLongPress"],
  onchangetext: ["onChange"],
  onvaluechange: ["onChange"],
  oninput: ["onChange"],
  onload: ["onAppear"],
  onmount: ["onAppear"],
  onunmount: ["onDisappear"],
  if: ["visible"],
  when: ["visible"],
  show: ["visible"],
  isvisible: ["visible"],
  child: ["children"],
  renderitem: ["template"],
  itemtemplate: ["template"],
  label: ["title", "text"],
  text: ["title", "text"],
  content: ["text"],
  title: ["text", "label"],
  value: ["bind", "text"],
  checked: ["bind"],
  selected: ["bind", "accessibilitySelected"],
  ison: ["bind"],
  src: ["url"],
  source: ["url"],
  uri: ["url"],
  href: ["url"],
  data: ["items"],
  datasource: ["items"],
  hint: ["placeholder"],
  gap: ["spacing"],
  space: ["spacing"],
  paddingtop: ["padding"],
  paddingbottom: ["padding"],
  paddingleft: ["padding"],
  paddingright: ["padding"],
  paddinghorizontal: ["padding"],
  paddingvertical: ["padding"],
  backgroundcolor: ["background"],
  bgcolor: ["background"],
  // 部品で名前が違う色・位置の印。
  tint: ["color"],
  tintcolor: ["tint", "color"],
  accentcolor: ["tint", "color"],
  showsindicator: ["showsIndicators"],
  showlegend: ["showsLegend"],
  showgrid: ["showsGrid"],
  bg: ["background"],
  foregroundcolor: ["color"],
  textcolor: ["color"],
  fontcolor: ["color"],
  borderradius: ["cornerRadius"],
  radius: ["cornerRadius"],
  bordercolor: ["border"],
  borderwidth: ["border"],
  boxshadow: ["shadow"],
  elevation: ["shadow"],
  alignitems: ["alignment"],
  align: ["alignment", "textAlign"],
  crossaxisalignment: ["alignment"],
  textalignment: ["textAlign"],
  numberoflines: ["maxLines"],
  linelimit: ["maxLines"],
  resizemode: ["contentMode"],
  objectfit: ["contentMode"],
  scaletype: ["contentMode"],
  fit: ["contentMode"],
  mode: ["contentMode"],
  type: ["keyboard", "variant", "shape"],
  keyboardtype: ["keyboard"],
  securetextentry: ["secure"],
  returnkeytype: ["submitLabel"],
  flex: ["weight"],
  flexgrow: ["weight"],
  success: ["content"],
  failure: ["error"],
};

/** 言い換える名前が無い、文字の欄（textField）のキー（小文字）→ 書き方。 */
const FIELD_NOTES: Readonly<Record<string, string>> = Object.fromEntries([
  ...["label", "title"].map((key) => [key, "欄の名前は、上に text を置く。欄の中に薄く出すなら placeholder"]),
  ...["error", "errortext", "errormessage", "helpertext", "supportingtext"].map((key) => [key, "欄の下に text を置き、visible で出し分ける"]),
]);

/** 式の関数（小文字）→ 同じことの書き方。どれも組み込みに無い名前。 */
const FUNCTIONS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(["count", "size", "len"].map((name) => [name, "数えるなら length(a)"])),
  ...Object.fromEntries(["find", "first"].map((name) => [name, "初めの 1 つは a[0]。条件で探すなら filter(a, 'id', x)[0]"])),
  last: "最後の 1 つは a[length(a) - 1]",
  map: "項目ごとに描くなら list・column の items と template。1 つの値だけの並びは pluck(a, 'id')、文字にまとめるなら join(a, '、', 'name')",
  includes: "含むかは contains(a, x)",
  ...Object.fromEntries(["findindex", "indexof", "position"].map((name) => [name, "何番目かは indexOf(a, x)（0 から。無ければ -1）。条件で探すなら indexOf(pluck(a, 'id'), x)"])),
  has: "含むかは contains(a, x)",
  startswith: "前の部分が同じかは matches(s, 'abc.*')",
  endswith: "後ろの部分が同じかは matches(s, '.*abc')",
  search: "言葉で絞るなら filter(a, 'name', 'contains', x)",
  push: "後ろに足すなら append(a, x)",
  add: "後ろに足すなら append(a, x)",
  sort: "並べ替えるなら sortBy(a, 'price')",
  ...Object.fromEntries(["tofixed", "fixed"].map((name) => [name, "桁をそろえて出すなら formatNumber(x, 1)（結果は文字）。計算に使う数は round(x, 1)"])),
  ...Object.fromEntries(["now", "today", "date"].map((name) => [name, "今の時刻は env.now（数）。日付の文字は formatDate(env.now, 'M/d', 'ja', env.timeZone)"])),
  ...Object.fromEntries(["string", "str", "tostring", "text"].map((name) => [name, "「計 ${x} 点」のように、前後の文字と一緒に書けば文字になる"])),
  ...Object.fromEntries(["number", "int", "parseint", "parsefloat", "tonumeric"].map((name) => [name, "数にするなら toNumber(x)"])),
  ...Object.fromEntries(["format", "currency"].map((name) => [name, "数は formatNumber(x)、金額は formatCurrency(x, 'JPY')、日付は formatDate(x, 'M/d')"])),
  mod: "余りは a % b",
  not: "否定は !a",
  and: "かつは a && b",
  or: "または は a || b",
  ...Object.fromEntries(["encodeuricomponent", "urlencode", "encodeuri"].map((name) => [name, "URL に入れるなら encodeURL(x)"])),
  if: "出し分けは 条件 ? a : b",
  coalesce: "無いときの値は a ?? b",
  default: "無いときの値は a ?? b",
};

/** 組み込みに無い関数の名前に添える手がかり。無ければ綴りの近い名前、それも無ければ空。 */
export function functionHint(name: string, known: ReadonlySet<string>): string {
  const note = Object.hasOwn(FUNCTIONS, name.toLowerCase()) ? FUNCTIONS[name.toLowerCase()] : undefined;
  if (note !== undefined) return `（${note}）`;
  // 短い名前は、2 文字違えば別の名前（get と t、json と join）。
  return name.length <= 4 ? "" : suggestion(name, known);
}

/** 1 つの名前に置き換えられないキー（小文字）→ 書き方。 */
const NOTES: Readonly<Record<string, string>> = {
  justifycontent: "両端に離すなら、間に spacer を置くか、片方の width を fill にする。column なら height",
  horizontalarrangement: "間を空けるなら spacing。両端に離すなら、間に spacer を置く",
  hidden: "隠すなら visible を false にする。type と同じ段に書く",
  ishidden: "隠すなら visible を false にする。type と同じ段に書く",
  ...Object.fromEntries(
    ["margin", "marginTop", "marginBottom", "marginLeft", "marginRight", "marginHorizontal", "marginVertical"].map((key) => [
      key.toLowerCase(),
      "外側の余白は無い。並べる親の spacing・padding で空ける。背景も枠も無い部品なら padding でもよい",
    ]),
  ),
};

/** アクションのキー（小文字）→ 正しい名前の候補。 */
const ACTION_KEYS: Names = {
  id: ["target"],
  to: ["route"],
  screen: ["route"],
  destination: ["route"],
  page: ["route"],
  key: ["path"],
  name: ["path", "route"],
  field: ["path"],
  query: ["params"],
  args: ["params"],
  href: ["url"],
  link: ["url"],
  text: ["message"],
  content: ["text", "message"],
  body: ["message"],
};

/** 部品の type（小文字）→ 正しい名前。 */
const COMPONENTS: Names = {
  vstack: ["column"],
  lazyvstack: ["list"],
  view: ["column"],
  div: ["column"],
  container: ["column"],
  hstack: ["row"],
  zstack: ["stack"],
  box: ["stack"],
  label: ["text"],
  span: ["text"],
  p: ["text"],
  img: ["image"],
  asyncimage: ["image"],
  input: ["textField"],
  textinput: ["textField"],
  outlinedtextfield: ["textField"],
  switch: ["toggle"],
  checkbox: ["toggle"],
  select: ["picker"],
  dropdown: ["picker"],
  scrollview: ["scroll"],
  listview: ["list"],
  flatlist: ["list"],
  foreach: ["list"],
  lazycolumn: ["list"],
  lazyrow: ["list"],
  gridview: ["grid"],
  lazyvgrid: ["grid"],
  carousel: ["pager"],
  tabview: ["pager"],
  viewpager: ["pager"],
  spinner: ["progress"],
  progressview: ["progress"],
  activityindicator: ["progress"],
  loading: ["progress"],
  tabs: ["pager"],
  card: ["column"],
  separator: ["divider"],
  hr: ["divider"],
  drawer: ["panel"],
  bottomsheet: ["panel"],
};

/** アクションの type（小文字）→ 正しい名前。 */
const ACTIONS: Names = {
  set: ["setState"],
  update: ["setState", "setData"],
  push: ["navigate"],
  goto: ["navigate"],
  open: ["openURL"],
  openlink: ["openURL"],
  goback: ["back"],
  pop: ["back"],
  dismiss: ["back"],
  close: ["back"],
  fetch: ["request"],
  http: ["request"],
  refresh: ["reload"],
  dialog: ["alert"],
  snackbar: ["toast"],
};

/** 編集の距離（綴り違いの候補を出すため。短い名前だけなので素直に数える）。 */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j] ?? 0;
      row[j] = Math.min(keep + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length] ?? 0;
}

/** 綴り違いの候補（編集の距離が 2 以下でいちばん近い名前）を「（x の書き間違い？）」で返す。無ければ空。 */
export function suggestion(name: string, known: ReadonlySet<string>): string {
  let best: string | null = null;
  let bestDistance = 3;
  for (const candidate of [...known].sort()) {
    const d = distance(name.toLowerCase(), candidate.toLowerCase());
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best ? `（${best} の書き間違い？）` : "";
}

function other(name: string, names: Names, known: ReadonlySet<string>): string | undefined {
  const key = name.toLowerCase();
  return Object.hasOwn(names, key) ? names[key]?.find((candidate) => candidate !== name && known.has(candidate)) : undefined;
}

/** 部品の type の候補（「（column のこと？）」か、綴りの近い名前）。無ければ空。 */
export function componentHint(type: string, known: ReadonlySet<string>): string {
  return typeHint(type, COMPONENTS, known);
}

/** アクションの type の候補。無ければ空。 */
export function actionHint(type: string, known: ReadonlySet<string>): string {
  if (/^(?:delay|wait|sleep|settimeout)$/i.test(type)) return "（待つアクションは無い。時刻が来たら走らせるなら、ノードの expiresAt と onExpire）";
  return typeHint(type, ACTIONS, known);
}

function typeHint(type: string, names: Names, known: ReadonlySet<string>): string {
  const name = other(type, names, known);
  return name === undefined ? suggestion(type, known) : `（${name} のこと？）`;
}

/** request に直に書いた、通信のキー（小文字）。 */
const REQUEST_KEYS: ReadonlySet<string> = new Set(["url", "endpoint", "method", "params", "body", "data", "query", "headers"]);

/** アクションのキーの候補。 */
export function actionKeyHint(key: string, known: ReadonlySet<string>): string {
  if (known.has("request") && REQUEST_KEYS.has(key.toLowerCase())) return '（request の中に書く。request の形はアプリの fetcher が決める。例: "request": { "endpoint": "orders" }）';
  const name = other(key, ACTION_KEYS, known);
  return name === undefined ? suggestion(key, known) : `（${name} のこと？）`;
}

/** ノードの中の、キーを書いた所。 */
export interface KeyPlace {
  /** 書いた所で使えるキー。 */
  here: ReadonlySet<string>;
  /** もう片方（props に書いたならノードの直下、直下に書いたなら props）で使えるキー。 */
  there: ReadonlySet<string>;
  /** もう片方の所の言い方（`props の中`・`props の外、type と同じ段`）。 */
  thereName: string;
}

/**
 * ノード・props の知らないキーの候補。書く所だけが違うなら所を、ほかの道具の名前なら正しい名前を、どちらでもなければ綴りの近い名前を言う。
 */
export function keyHint(key: string, place: KeyPlace): string {
  const lower = key.toLowerCase();
  if (Object.hasOwn(NOTES, lower)) return `（${NOTES[lower]}）`;
  const here = other(key, KEYS, place.here);
  if (here !== undefined) return `（${here} のこと？）`;
  // type・data はどのノードにもあるが、props に書いたものは別のつもり（入力の種類・並べる項目）なので、外へ出すようには勧めない。
  if (place.there.has(key) && key !== "type" && key !== "data") return `（${place.thereName}に書く）`;
  const there = other(key, KEYS, place.there);
  if (there !== undefined) return `（${there} のこと？ ${place.thereName}に書く）`;
  const near = suggestion(key, place.here);
  return near === "" && Object.hasOwn(FIELD_NOTES, lower) && (place.here.has("placeholder") || place.there.has("placeholder")) ? `（${FIELD_NOTES[lower]}）` : near;
}
