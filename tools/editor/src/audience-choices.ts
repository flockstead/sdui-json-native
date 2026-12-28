// だれに出すかで部品を出し分ける条件（右の「いつ出すか・だれに出すか」）。アプリがその様子を式の `env` で渡すとき（embed.ts の `login`・
// `bought`）だけ選べる。React に触れない。

interface AudienceChoice {
  /** 式の中身（period.ts の rest）。 */
  rest: string;
  label: string;
}
type Pair = readonly [AudienceChoice, AudienceChoice];

/** ログインしているか（`env.loggedIn`。渡されるまでは、していない人とみなす）。 */
export const LOGIN_CHOICES: Pair = [
  { rest: "env.loggedIn == true", label: "ログインしている人にだけ" },
  { rest: "env.loggedIn != true", label: "ログインしていない人にだけ" },
];

/** 買ったことがあるか（`env.bought`。分からないあいだ（null）は、どちらの人にも出さない）。 */
export const BOUGHT_CHOICES: Pair = [
  { rest: "env.bought == false", label: "まだ買ったことがない人にだけ" },
  { rest: "env.bought == true", label: "買ったことがある人にだけ" },
];

/** アプリが渡す様子（embed.ts の EmbedConfig。埋め込みでなければ null）から、選べる条件を並べる。 */
export function audienceChoices(app: { login?: true; bought?: true } | null): AudienceChoice[] {
  return [...(app?.login === true ? LOGIN_CHOICES : []), ...(app?.bought === true ? BOUGHT_CHOICES : [])];
}

/** だれに出すかの条件の呼び名。ほかの条件なら null。 */
export function audienceWords(rest: string | null | undefined): string | null {
  return [...LOGIN_CHOICES, ...BOUGHT_CHOICES].find((choice) => choice.rest === rest)?.label ?? null;
}
