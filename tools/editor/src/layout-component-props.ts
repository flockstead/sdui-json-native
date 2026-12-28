// Figma のコンポーネントのプロパティのうち、画面ドキュメントに書き出してよいもの（組み込みの部品の props と、書き出さないスタイルの名前）。
// 変換（convert.ts）が読む表と判定。スキーマとそろっているかは、テストが突き合わせる。

/**
 * 対応表に書かなくても変換する組み込みの部品と、Figma のプロパティから書ける props（仕様の 13 節・13.1 節）。
 * `list` などのスロットを持つもの、`text`・`image` のように Figma のノードから直接作るものは入れない。
 * 値は props の名前 → 値の型と、必須かどうか（無いと仕様どおりに描けないもの）と、文字列の値の決まり（列挙・日付・パス・色。
 * スキーマの `$defs/<type>Props` と同じ。合わなければ props に合わないものとして中身を展開する）。
 */
type PropSpec = { kind: "string" | "boolean"; required?: true; fits?: (value: string) => boolean };
const S: PropSpec = { kind: "string" };
const B: PropSpec = { kind: "boolean" };
const oneOf = (...values: string[]): PropSpec => ({ kind: "string", fits: (value) => values.includes(value) });
const pattern = (regex: RegExp): PropSpec => ({ kind: "string", fits: (value) => regex.test(value) });
/** state の下のパス（空の段・先頭や末尾の `.` は誤り。区切りは 256 まで。スキーマの statePath）。 */
const BIND: PropSpec = { kind: "string", required: true, fits: (value) => /^[^.]+(\.[^.]+){0,255}$/u.test(value) };
/** YYYY-MM-DD（スキーマの date）。 */
const DATE = pattern(/^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/);
/** #RGB・#RGBA・#RRGGBB・#RRGGBBAA か @color/名前（スキーマの colorValue）。 */
const COLOR = pattern(/^(?:@color\/[\s\S]+|#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8}))$/);
const BUILTIN_PROPS: ReadonlyMap<string, ReadonlyMap<string, PropSpec>> = new Map(
  Object.entries({
    button: { title: { kind: "string", required: true }, disabled: B },
    textField: {
      bind: BIND,
      placeholder: S,
      keyboard: oneOf("text", "email", "number", "decimal", "phone", "url"),
      contentType: oneOf(
        "name", "givenName", "familyName", "email", "username", "password", "newPassword", "oneTimeCode",
        "phone", "postalCode", "addressLine1", "addressLine2", "city", "region", "country", "creditCardNumber",
      ),
      secure: B,
      disabled: B,
      submitLabel: oneOf("done", "next", "send", "search", "go"),
      autocorrect: B,
      autocapitalize: oneOf("none", "words", "sentences", "characters"),
    },
    toggle: { bind: BIND, label: S, disabled: B, tint: COLOR, variant: oneOf("switch", "checkbox") },
    picker: { bind: BIND, placeholder: S, disabled: B },
    datePicker: {
      bind: BIND,
      placeholder: S,
      min: DATE,
      max: DATE,
      disabled: B,
      // y・M・d・E の並びと、'…' で囲んだ文字と、英字でない文字（スキーマの datePickerProps.format）。
      format: pattern(/^(?:[^A-Za-z']|y{1,4}(?!y)|M{1,4}(?!M)|d{1,2}(?!d)|E{1,4}(?!E)|'(?:[^']|'')*'(?!'))+$/),
      locale: pattern(/^(?:[Ee][Nn]|[Jj][Aa]|[Kk][Oo]|[Zz][Hh])(?![^_-])/),
    },
    map: { interactive: B, alt: S },
    calendar: {
      bind: BIND,
      range: B,
      min: DATE,
      max: DATE,
      weekStart: oneOf("sunday", "monday"),
      locale: pattern(/^(?:[Ee][Nn]|[Jj][Aa]|[Kk][Oo]|[Zz][Hh])(?![^_-])/),
      today: DATE,
      disabled: B,
      tint: COLOR,
    },
  }).map(([type, props]): [string, ReadonlyMap<string, PropSpec>] => [type, new Map(Object.entries(props))]),
);

/** 組み込みの部品の props のうち、Figma のプロパティから書けないもの（数・配列と、映す値の `value`。仕様 13.1 節）。 */
const UNWRITABLE_PROPS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["textField", new Set(["maxLength", "minRows", "maxRows"])],
  ["toggle", new Set(["value"])],
  ["picker", new Set(["options", "value", "valueKey", "labelKey"])],
  ["datePicker", new Set(["value"])],
  ["calendar", new Set(["disabledDates", "labels"])],
  ["map", new Set(["latitude", "longitude", "zoom", "pins"])],
]);

/**
 * スキーマの `$defs/<type>Props` と突き合わせるテストのために、[BUILTIN_PROPS] と [UNWRITABLE_PROPS] を返す。
 * `accepts` は、その props に文字列・真偽値の値を書き出すか。
 */
export function builtinPropRules(): { type: string; name: string; required: boolean; accepts: ((value: string | boolean) => boolean) | null }[] {
  const rules: { type: string; name: string; required: boolean; accepts: ((value: string | boolean) => boolean) | null }[] = [];
  for (const [type, props] of BUILTIN_PROPS) {
    for (const [name, spec] of props) {
      const accepts = (value: string | boolean) => typeof value === spec.kind && (typeof value !== "string" || spec.fits === undefined || spec.fits(value));
      rules.push({ type, name, required: spec.required === true, accepts });
    }
    for (const name of UNWRITABLE_PROPS.get(type) ?? []) rules.push({ type, name, required: false, accepts: null });
  }
  return rules;
}

/** 組み込みの部品の名前（`type` そのものか、先頭を大文字にしたもの。ほかは完全一致）→ `type`。 */
export const BUILTIN_BY_NAME: ReadonlyMap<string, string> = new Map(
  [...BUILTIN_PROPS.keys()].flatMap((type) => [
    [type, type],
    [type.charAt(0).toUpperCase() + type.slice(1), type],
  ]),
);

/**
 * どのコンポーネントにも書けるスタイルのキー（仕様の 12 節・15.1 節）。
 * コンポーネントのプロパティがこの名前だと、長さ・色として読まれて報告になるので書き出さない。
 */
export const STYLE_KEYS: ReadonlySet<string> = new Set([
  "padding",
  "width",
  "height",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "weight",
  "stackAlignment",
  "aspectRatio",
  "background",
  "cornerRadius",
  "border",
  "opacity",
  "shadow",
  "offset",
  "rotation",
  "blur",
  "material",
  "animation",
  "typography",
  "fontSize",
  "fontWeight",
  "color",
  "textAlign",
  "maxLines",
  "minimumScaleFactor",
  "textOverflow",
  "textScaling",
  "fontFamily",
  "italic",
  "lineHeight", "lineHeightMode",
  "letterSpacing",
  "textDecoration",
  "style",
  // 安全領域・読み上げ（仕様 12 節・12.1 節）。値の決まりがあるので、プロパティの値をそのまま書かない。
  "ignoresSafeArea",
  "backgroundIgnoresSafeArea",
  "accessibilityLabel",
  "accessibilityHint",
  "accessibilityHidden",
  "accessibilityHeading",
  "accessibilitySelected",
]);

/**
 * Figma のコンポーネントのプロパティ名から、末尾の「#123:4」（文字・真偽値のプロパティに付く、同じ名前を見分ける ID）だけを落とす。
 * バリアントの名前は ID 無しで届くので、`# of tabs`・`No#1` のような `#` はそのまま残す。
 */
export function propertyName(key: string): string {
  return key.replace(/#\d+:\d+$/, "");
}

/** 組み込みの部品のプロパティが props に合わないわけ（合えば undefined）。 */
export function builtinMismatch(type: string, properties: Record<string, string | boolean>): string | undefined {
  const allowed = BUILTIN_PROPS.get(type);
  if (allowed === undefined) return "props が分からない";
  const seen = new Set<string>();
  for (const [key, value] of Object.entries(properties)) {
    const name = propertyName(key);
    const spec = allowed.get(name);
    if (spec === undefined && UNWRITABLE_PROPS.get(type)?.has(name)) return `プロパティ「${name}」は${name === "value" ? "サーバの値を映す" : "数・配列の"} props で、Figma のプロパティからは書けない`;
    if (spec === undefined) return `プロパティ「${name}」が ${type} に無い`;
    // バリアントの値は文字列なので、bool の props をバリアントで作ると型が合わない。
    if (typeof value !== spec.kind) return `プロパティ「${name}」が${spec.kind === "boolean" ? "真偽値" : "文字列"}でない`;
    if (typeof value === "string" && spec.fits !== undefined && !spec.fits(value)) return `プロパティ「${name}」の値「${value}」が読めない`;
    seen.add(name);
  }
  for (const [name, spec] of allowed) {
    if (spec.required && !seen.has(name)) return `プロパティ「${name}」が無い`;
  }
  return undefined;
}
