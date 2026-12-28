import Foundation

/// ``SduiNavigation`` の式を評価した、バーに描く値。Kotlin の `SduiNavigationBar` と同じ。
public struct SduiNavigationBar: Sendable, Hashable {
    /// バーのボタン（右側の ``items`` と左側の ``leadingItems``）。
    public struct Item: Sendable, Hashable {
        /// 同じ画面の中で一意の名前。
        public let id: String
        /// ボタンの文字。アイコンで描くときは読み上げに使う。
        public let label: String
        /// アイコンの名前（`share`・`heart.fill`）。`nil` なら文字で描く。
        public let icon: String?
        /// バッジ。`nil` は出さない、空文字は印（点）だけ、それ以外はその文字（タブの ``SduiAppTab/badge`` と同じ）。
        public let badge: String?
        /// 押したときに実行するアクション列。
        public let onTap: SduiActionList
        /// ``onTap`` の場所（`navigation.actions.<元の添字>.onTap`。左側のボタンは `navigation.leadingActions.…`）。`SduiActionRunner` に渡すと、実行時の報告がパースと同じ場所になる。
        public let onTapLocation: String

        init(
            id: String, label: String, icon: String? = nil, badge: String? = nil, onTap: SduiActionList = .empty, onTapLocation: String = ""
        ) {
            self.id = id
            self.label = label
            self.icon = icon
            self.badge = badge
            self.onTap = onTap
            self.onTapLocation = onTapLocation
        }
    }

    /// 題の代わりに出す画像（仕様 1.4 節の `titleImage`）。読み上げと、画像を出せないときの文字は ``SduiNavigationBar/title``。
    public struct TitleImage: Sendable, Hashable {
        /// 画像の高さの上限（pt / dp）。バーの高さは変えない。幅は高さと ``aspectRatio`` で決め、入らなければ比を保って縮める。
        public static let maxHeight: Double = 32

        /// 画像の URL（空でない）。取得はアプリが `image` の部品と同じ仕組みで行う。
        public let url: String
        /// 幅 ÷ 高さ（0 より大きい）。
        public let aspectRatio: Double

        init(url: String, aspectRatio: Double) {
            self.url = url
            self.aspectRatio = aspectRatio
        }
    }

    /// 画面のタイトル。`nil` なら出さない。
    public let title: String?
    public let bar: SduiNavigation.Bar
    public let back: SduiNavigation.Back
    /// バーの背景の出し方（`automatic` は OS・アプリの既定）。
    public let barStyle: SduiNavigation.BarStyle
    /// この画面を出している間の見た目（`light`・`dark`。`system` なら固定しない）。中の既定の色・バー・状態バーの文字を
    /// この見た目にする（仕様 1.4 節）。
    public let appearance: SduiAppearance
    /// タイトルの出し方（既定は `inline`）。
    public let titleDisplay: SduiNavigation.TitleDisplay
    /// 題の代わりに出す画像。`nil` なら題の文字を出す。
    public let titleImage: TitleImage?
    /// 題をバーの真ん中に置くか（`titleImage` が読めた画面。画像を出せずに題の文字を出すときも動かさない。仕様 1.4 節）。
    /// iOS の標準のバーは、いつも真ん中に置く。
    public let centersTitle: Bool
    /// バーの右側のボタン。
    public let items: [Item]
    /// バーの左側のボタン（戻る・閉じるボタンの後ろに、並びどおりに出す）。
    public let leadingItems: [Item]
    /// バーの検索欄。`nil` なら出さない。
    public let search: Search?
    /// 離れる前の確認。`nil` なら確かめずに離れる。
    public let confirmLeave: ConfirmLeave?
    /// 画面が `confirmLeave` を書いているか（描いている間に変わらない。レンダラが、確認の有無で画面を作り直さないために見る）。
    package let writesConfirmLeave: Bool

    /// 離れる前の確認（仕様 1.4 節の `confirmLeave`）。利用者の戻る操作（戻る・閉じるボタン、端から払う、シートを払う、
    /// Android の戻る操作）で画面を閉じる前に出す。`back` などのアクションは確かめない。
    public struct ConfirmLeave: Sendable, Hashable {
        /// 確認の題（空でない）。
        public let title: String
        /// 題の下の説明。`nil` なら出さない。
        public let message: String?
        /// 離れるボタンの文字（空でない）。
        public let leave: String
        /// とどまるボタンの文字（空でない）。
        public let stay: String

        init(title: String, message: String? = nil, leave: String, stay: String) {
            self.title = title
            self.message = message
            self.leave = leave
            self.stay = stay
        }
    }

    /// バーの検索欄（仕様 1.4 節の `search`）。入力は ``bind`` に書き、その後で ``onChange`` を実行する（`textField` と同じ）。
    public struct Search: Sendable, Hashable {
        /// 報告・アクションの場所の頭（`navigation.search`）。`onChange` は `navigation.search.onChange` の場所・ゲートで実行する。
        public static let location = "navigation.search"

        /// 入力を書く Store のパス（`state.` から始まる）。
        public let bind: JsonPath
        /// 今の欄の文字（``bind`` の値）。
        public let text: String
        /// 空のときに出す文字。
        public let placeholder: String
        /// 入力のたびに（``bind`` に書いた後で）実行するアクション列。
        public let onChange: SduiActionList
        /// キーボードの確定キー（検索）で実行するアクション列。
        public let onSubmit: SduiActionList
        /// 打ち消し（iOS のキャンセル、Android の ←）で、欄を空にした後に実行するアクション列。
        public let onCancel: SduiActionList

        init(
            bind: JsonPath, text: String = "", placeholder: String = "",
            onChange: SduiActionList = .empty, onSubmit: SduiActionList = .empty, onCancel: SduiActionList = .empty
        ) {
            self.bind = bind
            self.text = text
            self.placeholder = placeholder
            self.onChange = onChange
            self.onSubmit = onSubmit
            self.onCancel = onCancel
        }

        /// `bind` の値から欄の文字を作ります。文字列はそのまま、`null` は空、数値・bool は `${}` の埋め込みと同じ形。
        /// 配列・オブジェクトは `nil`（``SduiNavigation/resolve(in:report:)`` は報告して空にする）。
        public static func text(of value: JsonValue) -> String? {
            switch value {
            case .null: return ""
            case let .string(s): return s
            case .array, .object: return nil
            default: return SduiTemplate.embed(value)
            }
        }

        /// 欄に打たれた `input` を ``bind`` に書くか。今の文字 `current`（`bind` の今の値を ``text(of:)`` にしたもの）と同じ
        /// （コードポイントの並びで比べる）なら `nil`（書かず、`onChange` も実行しない）。それ以外は `input` をそのまま書く
        /// （正規化・前後の空白の除去はしない）。
        public static func edit(_ input: String, current: String) -> String? {
            sameText(input, current) ? nil : input
        }
    }

    /// ルートの背景で状態バーの帯を塗る画面か（仕様 1.4 節）。上のバーを隠し（`bar: hidden`）、透かさない（`barStyle` が
    /// `transparent`・`scrollEdge` でない）画面。中の縦のスクロールを安全領域の上の線で切るのは、バーを隠した画面すべて
    /// （`barStyle` によらない。iOS は `SduiView` が切る）。
    public var paintsStatusBarBand: Bool {
        bar == .hidden && barStyle != .transparent && barStyle != .scrollEdge
    }

    init(
        title: String? = nil, bar: SduiNavigation.Bar = .visible, back: SduiNavigation.Back = .auto,
        barStyle: SduiNavigation.BarStyle = .automatic, appearance: SduiAppearance = .system,
        titleDisplay: SduiNavigation.TitleDisplay = .inline, titleImage: TitleImage? = nil,
        centersTitle: Bool = false, items: [Item] = [], leadingItems: [Item] = [], search: Search? = nil,
        confirmLeave: ConfirmLeave? = nil, writesConfirmLeave: Bool = false
    ) {
        self.title = title
        self.bar = bar
        self.back = back
        self.barStyle = barStyle
        self.appearance = appearance
        self.titleDisplay = titleDisplay
        self.titleImage = titleImage
        self.centersTitle = centersTitle
        self.items = items
        self.leadingItems = leadingItems
        self.search = search
        self.confirmLeave = confirmLeave
        self.writesConfirmLeave = writesConfirmLeave
    }
}
