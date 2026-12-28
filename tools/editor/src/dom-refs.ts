// 描いた要素を命令で動かす所（ダイアログを開く・ポップオーバーを出す・フォーカス・大きさを測る）を、effect でなく
// ref のコールバックにする。React 19 は ref のコールバックが片づけの関数を返せる。
import { useCallback, useRef, type RefCallback, type RefObject } from "react";

/** <dialog> を描いたらすぐ showModal で開く ref と、閉じるときなどに使う ref.current。enabled が false なら開かない。 */
export function useModalDialog(enabled = true): [RefObject<HTMLDialogElement | null>, RefCallback<HTMLDialogElement>] {
  const ref = useRef<HTMLDialogElement | null>(null);
  const attach = useCallback(
    (dialog: HTMLDialogElement | null) => {
      ref.current = dialog;
      if (enabled && dialog !== null && !dialog.open) dialog.showModal();
    },
    [enabled],
  );
  return [ref, attach];
}

/** ポップオーバーの要素を描いたらすぐ出し、中の最初の押せるボタンにフォーカスする。 */
export function showPopoverOnMount(menu: HTMLElement | null): void {
  if (menu === null) return;
  menu.showPopover();
  menu.querySelector<HTMLButtonElement>("button:enabled")?.focus();
}

/** 文字の欄を描いたらすぐフォーカスし、中を全部選ぶ（続けて打てば置き換わる）。 */
export function focusAndSelectOnMount(field: HTMLInputElement | HTMLTextAreaElement | null): void {
  focusAndSelect(field, { preventScroll: true });
}

/** 要素の中の大きさ（clientWidth・clientHeight）が変わるたびに onSize を呼ぶ ref。外したら見るのをやめる。 */
export function useSizeObserver(onSize: (size: { width: number; height: number }) => void): RefCallback<HTMLElement> {
  return useCallback(
    (element: HTMLElement | null) => {
      if (element === null) return;
      const observer = new ResizeObserver(() => onSize({ width: element.clientWidth, height: element.clientHeight }));
      observer.observe(element);
      return () => observer.disconnect();
    },
    [onSize],
  );
}

/** 描いたら（key を変えたら）、すぐ上の要素の中を頭まで戻す ref。 */
export function scrollParentToTop(element: HTMLElement | null): void {
  if (element?.parentElement) element.parentElement.scrollTop = 0;
}

/** 選び直した後に描かれる欄を待ってから [then] を呼ぶ。 */
export function afterPaint(then: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(then));
}

/** [area]（CSS の選び方）の中の、今打てる文字の欄。 */
function textFields(area: string): Array<HTMLInputElement | HTMLTextAreaElement> {
  return [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`${area} :is(textarea, input:not([type]), input[type="text"])`)].filter((field) => !field.disabled && field.checkVisibility());
}

/** [field] へカーソルを移し、続きを打てるように文字の終わりへ置く。 */
function focusAtEnd(field: HTMLInputElement | HTMLTextAreaElement | undefined): void {
  field?.focus();
  field?.setSelectionRange(field.value.length, field.value.length);
}

/** [field] へカーソルを移し、文字の欄なら中を全部選ぶ（続けて打てば置き換わる）。 */
export function focusAndSelect(field: HTMLElement | null | undefined, options?: FocusOptions): void {
  field?.focus(options);
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.select();
}

/** 右の欄の「内容」の、[shown] と同じ文字の欄（無ければ初めの文字の欄）へカーソルを移す。文字の欄が無く、置いた所ごとに決まる文字なら、その所へ移るボタンへ。[picks] なら、写真を選ぶボタンがあればそれを押す。選び直した後に描かれる欄を待つ。 */
export function focusContentField(shown: string | null, picks = false): void {
  afterPaint(() => {
    const button = picks ? document.querySelector<HTMLButtonElement>('section[aria-label="内容"] [data-pick="image"]:enabled') : null;
    if (button !== null) return button.click();
    const fields = textFields('section[aria-label="内容"]');
    const words = shown?.trim() ?? "";
    const field = fields.find(({ value }) => words !== "" && value.trim() === words) ?? fields[0];
    if (field === undefined) return document.querySelector<HTMLButtonElement>('section[aria-label="内容"] [data-placed]')?.focus();
    focusAtEnd(field);
  });
}

/** 右の欄の、文字 [shown] が入った欄へカーソルを移す（無ければ何もしない）。[tap] なら「タップしたとき」を開いて探す。選び直した後に描かれる欄を待つ。 */
export function focusFieldWith(shown: string, tap = false): void {
  afterPaint(() => {
    if (tap) {
      document.querySelector<HTMLElement>('.inspector [data-tab="prototype"]')?.click();
      return focusFieldWith(shown);
    }
    const words = shown.trim();
    focusAtEnd(textFields(".inspector").find(({ value }) => value.trim() === words));
  });
}

/** 選んだコンポーネントの引数 [key] の欄へカーソルを移す。選び直した後に描かれる欄を待つ。 */
export function focusArgField(key: string): void {
  afterPaint(() => {
    focusAndSelect(document.querySelector(`.inspector span[title="${CSS.escape(key)}"]`)?.parentElement?.querySelector<HTMLElement>("input, textarea"));
  });
}

/** 手順を足すメニュー [menu] と並ぶ [index] 番目の手順の、初めの欄へカーソルを移し、中を全部選ぶ（続けて打てば置き換わる）。足した手順が描かれるのを待つ。 */
export function focusStepField(menu: HTMLElement, index: number): void {
  afterPaint(() => {
    focusAndSelect(menu.parentElement?.querySelectorAll(":scope > [data-step]")[index]?.querySelector<HTMLElement>("input, textarea, select"));
  });
}

/** 右の欄の「並べるもの」の、[index] 件目の写真 [key] を選ぶ窓を開く（店の写真を選べない所なら、その欄へカーソルを移す）。選び直した後に描かれる欄を待つ。 */
export function focusItemField(index: number, key: string): void {
  afterPaint(() => {
    const cell = document.querySelector(`section[aria-label="内容"] [data-item-field="${CSS.escape(`${index} ${key}`)}"]`);
    const button = cell?.querySelector<HTMLButtonElement>('[data-pick="image"]:enabled');
    const field = cell?.querySelector("input");
    cell?.scrollIntoView({ block: "nearest" });
    if (button != null) button.click();
    else field?.focus();
  });
}

/** 左の一覧の欄 [selector] へカーソルを移す（一覧に切り替えて、欄を描いた後に）。 */
export function focusLeft(selector: string): void {
  afterPaint(() => document.querySelector<HTMLInputElement>(selector)?.focus());
}

/** 縮めて（[scale] 倍で）描いた絵 [frame] の中のスクロールだけを動かして、[part] を見せる（scrollIntoView は、埋め込んだ先のページまで動かす）。 */
export function revealInPicture(frame: HTMLElement, part: Element, scale: number): void {
  for (let el = part.parentElement; el !== null && el !== frame; el = el.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(el);
    const [outer, inner] = [el.getBoundingClientRect(), part.getBoundingClientRect()];
    if (/auto|scroll/.test(overflowY) && (inner.top < outer.top || inner.bottom > outer.bottom)) el.scrollTop += (inner.top - outer.top) / scale - 80;
    if (/auto|scroll/.test(overflowX) && (inner.left < outer.left || inner.right > outer.right)) el.scrollLeft += (inner.left - outer.left) / scale - 16;
  }
}

/** キャンバスの画面の中のスクロールだけを動かして、並べた件 [item] を見せる ref（もう見えていれば動かさない）。 */
export function revealItem(item: HTMLElement | null): void {
  const frame = item?.closest<HTMLElement>(".react-flow__node");
  if (item === null || frame == null || item.offsetWidth === 0) return;
  revealInPicture(frame, item, item.getBoundingClientRect().width / item.offsetWidth);
}

/** 右の欄だけを動かして、[element] を欄の真ん中に出す（scrollIntoView は、埋め込んだ先の管理画面まで動かす）。 */
export function scrollInPanel(element: HTMLElement): void {
  const panel = element.closest<HTMLElement>(".inspector");
  if (panel === null) return;
  const [inner, outer] = [element.getBoundingClientRect(), panel.getBoundingClientRect()];
  if (inner.top >= outer.top && inner.bottom <= outer.bottom) return;
  panel.scrollTop += inner.top + inner.height / 2 - (outer.top + outer.height / 2);
}

/** 右の欄の「画面の上の帯」の、[key] の欄（`title`・`image`・`actions 0` など）を見える所へ動かし、[edit] ならカーソルも移す。選び直した後に描かれる欄を待つ。 */
export function showBarField(key: string, edit: boolean): void {
  afterPaint(() => {
    const row = document.querySelector<HTMLElement>(`.inspector [data-bar-field="${CSS.escape(key)}"]`);
    if (row === null) return;
    for (let fold = row.closest("details"); fold !== null; fold = fold.parentElement?.closest("details") ?? null) fold.open = true;
    scrollInPanel(row);
    if (edit) focusAndSelectOnMount(row.querySelector("input"));
  });
}

/** キャンバスの部品 [element] が描いている、並べたものの件の番号（いちばん内側の一覧のもの）。一覧の中でなければ null。 */
export function shownItem(element: HTMLElement): number | null {
  const index = element.closest<HTMLElement>("[data-item-index]")?.dataset.itemIndex;
  return index === undefined ? null : Number(index);
}

/** キャンバスに描いた部品 [paths]（画面 [screen] の中）。描いていないものは入らない。 */
export function drawnParts(screen: string, paths: readonly unknown[]): HTMLElement[] {
  const canvas = document.querySelector(`.react-flow__node[data-id="${CSS.escape(screen)}"]`);
  return paths.flatMap((path) => canvas?.querySelector<HTMLElement>(`[data-path='${CSS.escape(JSON.stringify(path))}']`) ?? []).filter((part) => part.offsetWidth > 0 || part.offsetHeight > 0);
}

/** キャンバスに描いた部品 [paths]（画面 [screen] の中）の大きさ。いくつもあれば、幅も高さもいちばん大きいもの。描いていなければ null。 */
export function drawnSize(screen: string, paths: readonly unknown[]): { width: number; height: number } | null {
  const parts = drawnParts(screen, paths);
  // offset* は、キャンバスの拡大・縮小の前の大きさ。
  return parts.length === 0 ? null : { width: Math.max(...parts.map((part) => part.offsetWidth)), height: Math.max(...parts.map((part) => part.offsetHeight)) };
}
