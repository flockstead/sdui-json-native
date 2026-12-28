// HTML の取り込みの、画像・リンクの URL の読み方（純粋な関数）。

/** scheme を省いた URL（`//host/path`）は https として読む（配信されるページはふつう https）。それ以外はそのまま。 */
export function withScheme(url: string): string {
  return url.startsWith("//") ? `https:${url}` : url;
}

/**
 * 相対の URL（`/images/a.jpg`・`img/a.png`・`?v=1`）を、ページの URL `base`（http・https）から絶対 URL にする。
 * scheme の付いた URL・`#…` だけのリンク（ページの中への移動）・空はそのまま。`base` が無い・読めないときもそのまま（呼ぶ側が捨てて知らせる）。
 */
export function absoluteUrl(url: string, base: string | undefined): string {
  const schemed = withScheme(url.trim());
  if (schemed === "" || schemed.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(schemed) || base === undefined || !/^https?:\/\//i.test(base)) return schemed;
  try {
    return new URL(schemed, base).href;
  } catch {
    return schemed;
  }
}

/** scheme の無い相対の URL か（`#…` だけのリンクと空は除く）。 */
export function isRelativeUrl(url: string): boolean {
  const v = withScheme(url.trim());
  return v !== "" && !v.startsWith("#") && !/^[a-z][a-z0-9+.-]*:/i.test(v);
}
