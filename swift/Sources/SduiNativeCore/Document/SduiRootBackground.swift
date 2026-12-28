extension SduiDocument {
    /// 画面のいちばん外のノードの背景の色。アプリが、バーや余白を画面の地の色に合わせるときに使います（仕様 15 節）。
    ///
    /// テーマの既定のスタイルと `props.style` も重ねて読みます。見た目は、画面の `appearance` → テーマの `appearance` →
    /// `scheme`（端末の今の見た目）の順に決めます。式で書いた背景は評価せず、グラデーションは 1 色に決まらないので、どちらも `nil` です。
    public func rootBackground(theme: SduiTheme?, scheme: SduiColorScheme) -> SduiColor? {
        let shown = navigation?.appearance.fixedScheme ?? theme?.colorScheme(system: scheme) ?? scheme
        let theme = theme?.resolved(for: shown)
        // 読めない値は、描くときにレンダラが報告する。ここで報告すると二重になる。
        let props = SduiStyle.expand(body.props.objectValue ?? [:], type: body.type, location: "body.props", theme: theme, report: nil)
        return SduiStyle.resolve(props, location: "body.props", theme: theme, report: nil).background
    }
}
