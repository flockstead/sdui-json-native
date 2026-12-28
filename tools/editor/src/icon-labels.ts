// 標準のアイコンの日本語の呼び名（選ぶときの説明と、探す言葉）。名前は JSON に書く英語のまま。React に触れない。

import { matchesQuery } from "./part-words.ts";

const LABELS: Readonly<Record<string, string>> = {
  airplane: "飛行機", attach: "添付・クリップ", bag: "買い物袋", beach: "海・ビーチ", bed: "ベッド・宿", bell: "ベル・お知らせ", bookmark: "しおり・保存", box: "箱・荷物",
  calendar: "カレンダー・日付", camera: "カメラ", car: "車", cart: "カート", cast: "画面を映す", chart: "グラフ", chat: "チャット・吹き出し", check: "チェック", checkCircle: "丸いチェック・完了",
  chevronBack: "矢印・戻る", chevronDown: "矢印・下", chevronForward: "矢印・進む", chevronUp: "矢印・上", circle: "丸・選んでいない印", clock: "時計・時間", close: "閉じる・バツ", comment: "コメント", compose: "書く・投稿",
  copy: "コピー", creditCard: "クレジットカード・支払い", cup: "カップ・コーヒー", darkMode: "月・ダーク", download: "ダウンロード", edit: "鉛筆・編集", external: "外部リンク 外のページを開く", eye: "目・見る",
  filter: "絞り込み", fullscreen: "全画面", gift: "ギフト・プレゼント", globe: "地球・言語", grid: "升目", heart: "ハート・お気に入り", help: "はてな・ヘルプ", history: "履歴", home: "家・ホーム",
  info: "お知らせ・情報", lightMode: "太陽・ライト", link: "リンク", list: "リスト", location: "場所・ピン", lock: "鍵", logout: "ログアウト", luggage: "スーツケース・旅行", mail: "メール", map: "地図",
  menu: "メニュー・三本線", mic: "マイク", minus: "マイナス・減らす", more: "その他・縦の点", moreHorizontal: "その他・横の点", movie: "映画・動画", mute: "消音", pause: "一時停止", people: "人たち・グループ",
  percent: "パーセント・割引", person: "人・アカウント", personAdd: "人を足す", personCircle: "丸い人・アカウント", phone: "電話", photo: "写真", play: "再生", plus: "プラス・足す", plusCircle: "丸いプラス・足す",
  qrCode: "QR コード", radioSelected: "選んだ丸・ラジオボタン", receipt: "レシート・注文", refresh: "更新・回る矢印", repost: "再投稿", restaurant: "食事・レストラン", ruler: "ものさし・サイズ", search: "虫めがね・検索", send: "送る・紙飛行機",
  settings: "歯車・設定", share: "共有・シェア", shipping: "トラック・配送", simCard: "SIM カード", sort: "並べ替え", sparkles: "きらきら・新着", star: "星・評価", starHalf: "半分の星", stop: "停止", store: "店",
  tag: "値札・タグ", takeout: "持ち帰り", thumbDown: "よくない", thumbUp: "いいね", ticket: "チケット・クーポン", train: "電車", trash: "ゴミ箱・消す", tshirt: "T シャツ・服", tv: "テレビ", volume: "音量", warning: "注意・警告",
};

/** 探すときだけ使う、ほかの言い方。 */
const WORDS: Readonly<Record<string, string>> = {
  bag: "バッグ かばん 買い物かご 買う", bell: "通知 告知", cart: "買い物かご 買う", chart: "売上 統計", chat: "問い合わせ 相談", check: "ok 済み", chevronBack: "左矢印", chevronDown: "下矢印", chevronForward: "右矢印", chevronUp: "上矢印",
  comment: "口コミ レビュー", creditCard: "お金 決済", cup: "飲み物 カフェ", darkMode: "夜", download: "保存 アプリ", edit: "ペン 書く", external: "外部リンク ウェブ web", gift: "贈り物 特典", globe: "ウェブ web 海外", grid: "グリッド 一覧",
  eye: "表示", filter: "フィルター", heart: "好き", help: "質問 よくある質問", home: "住まい", info: "インフォメーション", lightMode: "昼 天気", list: "一覧 箇条書き", lock: "ロック 安全", mail: "手紙 封筒 問い合わせ", mic: "音声", person: "ユーザー マイページ プロフィール ログイン 会員",
  people: "家族 スタッフ", personCircle: "ユーザー マイページ プロフィール ログイン 会員", photo: "画像", plus: "追加", plusCircle: "追加", receipt: "書類 明細 領収書", refresh: "リロード 交換", restaurant: "食べ物 料理", ruler: "定規 寸法", search: "虫眼鏡",
  shipping: "お届け 送料", sparkles: "おすすめ 人気 新作", star: "レビュー 口コミ ポイント 人気 ランク", store: "店舗 お店 ショップ", tag: "セール 値段 価格", ticket: "割引", trash: "削除", tshirt: "ファッション 洋服", volume: "音 スピーカー", warning: "びっくり",
};

/** アイコンの呼び名（`heart.fill` は「ハート・お気に入り（塗り）」）。知らない名前はそのまま。 */
export function iconLabel(name: string): string {
  const filled = name.endsWith(".fill");
  const base = filled ? name.slice(0, -".fill".length) : name;
  const label = Object.hasOwn(LABELS, base) ? LABELS[base] : undefined;
  return label === undefined ? name : filled ? `${label}（塗り）` : label;
}

/** 呼び名・ほかの言い方・名前に言葉を含むもの（空なら全部）。違いを見ないものは部品を探すときと同じで、空白の有無（「Tシャツ」と「T シャツ」）も見ない。 */
export function findIcons(names: readonly string[], query: string): string[] {
  return names.filter((name) => matchesQuery(`${name} ${iconLabel(name)} ${WORDS[name.replace(/\.fill$/, "")] ?? ""}`, query));
}
