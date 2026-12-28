#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// `datePicker`（仕様 13.1 節）。横に広がり、選んでいる日（`format` の書式、無ければ `"YYYY-MM-DD"`。どの日も選んでいなければ `placeholder` を薄く）を先頭に、暦の印を末尾に置く。
/// 押すと暦の形の `DatePicker` をシートで出し、日が選ばれたらコアの `DatePicker.select` で書くかを決めて書いて閉じる。
/// 日付と `Date` の変換は ``SduiDateConversion``（端末の暦の設定を使わず、いつもグレゴリオ暦）。
struct SduiDatePickerView: View {
    /// 読み上げる欄の名前（`accessibilityLabel`。無ければ出ている文字を読む）。
    let name: String?
    let picker: SduiComponent.DatePicker
    let date: SduiDate?
    /// 選ばれたときの今の値。描き直しを待たずに Store から読み直す。
    let latest: () -> JsonValue
    let textStyle: SduiTextStyle
    let commit: (String) -> Void
    @State private var presented = false

    var body: some View {
        let text = date.map(picker.display) ?? picker.placeholder
        SwiftUI.Button { presented = true } label: {
            SduiOpenerLabel(text: text, placeholder: date == nil, textStyle: textStyle, symbol: "calendar")
        }
        .buttonStyle(.plain)
        .modifier(SduiInputName(name: name, text: text))
        .disabled(!enabled)
        // 選べないときに薄くするのは SduiNodeView（背景・枠線を含めて。dimsWhenDisabled）。
        .sheet(isPresented: $presented) {
            SduiDateSheet(picker: picker, initial: picker.openingDay(value: date, today: SduiDateConversion.today())) { chosen in
                presented = false
                if let chosen, let text = picker.select(chosen, current: latest()) { commit(text) }
            }
        }
        // 開いたまま選べなくなったら閉じる。
        .onChange(of: enabled) { if !$0 { presented = false } }
        .modifier(SduiClosesWhenLeft(isPresented: $presented))
    }

    private var enabled: Bool { !picker.disabled && (picker.bind != nil || picker.showsValue) }
}

/// シートの中の暦。日を押すか、確定の印を押したら `choose` を呼ぶ（月をめくっただけでは呼ばない）。
/// 開いたときに選んである日（今日など）は押しても変わらないので、確定の印でそのまま選べるようにする（Android の OK と同じ）。
/// 閉じる印は選ばずに閉じる。`choose` に `nil` が来るのは暦の日を変換できなかったとき（閉じるだけで書かない）。
private struct SduiDateSheet: View {
    let picker: SduiComponent.DatePicker
    let choose: (SduiDate?) -> Void
    @State private var selection: Date
    /// 開いたときの暦。開いている間に端末のタイムゾーンが変わっても、選んだ日がずれないように持ち続ける。
    @State private var opened: Calendar
    @Environment(\.dismiss) private var dismiss

    init(picker: SduiComponent.DatePicker, initial: SduiDate, choose: @escaping (SduiDate?) -> Void) {
        self.picker = picker
        self.choose = choose
        let opened = SduiDateConversion.calendar
        _opened = State(initialValue: opened)
        _selection = State(initialValue: SduiDateConversion.date(initial, in: opened))
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                SwiftUI.Button { dismiss() } label: { Image(systemName: "xmark") }
                    .keyboardShortcut(.cancelAction)
                SwiftUI.Spacer()
                SwiftUI.Button { choose(SduiDateConversion.day(selection, in: opened)) } label: { Image(systemName: "checkmark") }
                    .keyboardShortcut(.defaultAction)
            }
            .buttonStyle(.borderless)
            .padding([.horizontal, .top])
            // 横向きの iPhone など、暦（約 330pt）が入りきらない高さでは、暦だけをスクロールさせる（閉じる印・確定の印は残す）。
            // 途中で回して作りが替わると、めくった月は選んである日の月に戻る（選んだ日は持ち続ける）。
            ViewThatFits(in: .vertical) {
                month
                ScrollView(.vertical) { month }
            }
        }
        // シートは暦より高いので、上にそろえる（放っておくと、閉じる印も暦も真ん中に浮く）。
        .frame(maxHeight: .infinity, alignment: .top)
        // 暦の高さ（約 360pt）は小さい iPhone の半分の高さを超えるので、いつも全体の高さで出す。
        .presentationDetents([.large])
    }

    /// 暦で日を選んだら、その場で書く（操作への反応なので `onChange` で値の変化を待たない）。同じ日を選び直したときは書かない（前の `onChange` と同じ）。
    private var picked: Binding<Date> {
        Binding(
            get: { selection },
            set: { value in
                guard value != selection else { return }
                selection = value
                choose(SduiDateConversion.day(value, in: opened))
            }
        )
    }

    private var month: some View {
        calendar
            .datePickerStyle(.graphical)
            .labelsHidden()
            .environment(\.calendar, opened)
            .environment(\.timeZone, opened.timeZone)
            .padding()
    }

    @ViewBuilder
    private var calendar: some View {
        // 選べる範囲はコアが決める（1582-10-15 より前は端末の暦がユリウス暦なので選ばせない。両端の大小もそろえてある）。
        let range = picker.pickableRange
        let lower = SduiDateConversion.date(range.lowerBound, in: opened)
        let upper = SduiDateConversion.date(range.upperBound, in: opened)
        if lower <= upper {
            SwiftUI.DatePicker("", selection: picked, in: lower...upper, displayedComponents: .date)
        } else {
            // 変換に失敗して大小が逆になったときも落とさない（範囲なしで出し、書くときにコアが範囲に収める）。
            SwiftUI.DatePicker("", selection: picked, displayedComponents: .date)
        }
    }
}

/// `SduiDate` と `Date` の変換（端末のタイムゾーンのグレゴリオ暦の正午。日の境目・夏時間の切り替えでずれないように。Compose と同じ）。
/// 暦の部品はこのタイムゾーンで「今日」の印を付ける。UTC にすると、日本では朝 9 時まで前の日に付く。
enum SduiDateConversion {
    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar
    }

    static func date(_ day: SduiDate, in calendar: Calendar = SduiDateConversion.calendar) -> Date {
        let components = DateComponents(year: day.year, month: day.month, day: day.day, hour: 12)
        // 年・月・日は SduiDate が範囲を保証しているので、作れないことはない。作れなければ今にする（落とさない）。
        return calendar.date(from: components) ?? Date()
    }

    static func day(_ date: Date, in calendar: Calendar = SduiDateConversion.calendar) -> SduiDate? {
        let c = calendar.dateComponents([.era, .year, .month, .day], from: date)
        // 紀元前（era 0）の年は SduiDate に無い。
        guard c.era == 1, let year = c.year, let month = c.month, let day = c.day else { return nil }
        return SduiDate(year: year, month: month, day: day)
    }

    /// 端末の今日（端末のタイムゾーン・グレゴリオ暦）。どの日も選んでいないときに、暦を開く初めの日。
    static func today() -> SduiDate? { day(Date()) }
}
#endif
