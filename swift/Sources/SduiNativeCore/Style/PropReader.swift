/// `props` の値を読み、読めなければ `invalidProp` を報告する。キーは正規化せず、コードポイントの並びで比べる。
struct PropReader {
    let props: [String: JsonValue]
    let location: String
    /// トークン（`@color/…` など）を値に置き換えるテーマ。無ければトークンはすべて読めない。
    var theme: SduiTheme? = nil
    /// 読めないときに報告する種類（テーマそのものを読むときは `invalidTheme`）。
    var code: SduiIssue.Code = .invalidProp
    var report: SduiIssueReporter?
    /// `items`・`key` から作った項目を使い回す場所（`list`・`grid`・`pager`）。無ければ毎回作る。
    var entrySlot: SduiListEntryCache.Slot? = nil

    static let lengthExpected = "a length from 0 to 10000"
    static let colorExpected = "#RGB, #RGBA, #RRGGBB or #RRGGBBAA"
    static let lengthOrTokenExpected = "a length from 0 to 10000 or a @space/ or @radius/ token defined in the theme"
    static let colorOrTokenExpected = "#RGB, #RGBA, #RRGGBB, #RRGGBBAA or a @color/ token defined in the theme"
    static let paddingKeys = ["top", "bottom", "start", "end", "horizontal", "vertical"]
    static let cornerKeys = ["topStart", "topEnd", "bottomStart", "bottomEnd"]

    /// `null` と、キーが無いものは `nil`（報告しない）。読めなければ報告して `nil`。
    func read<T>(_ key: String, _ expected: String, _ parse: (JsonValue) -> T?) -> T? {
        // ほとんどのキーは書かれていない。報告の場所の文字列は、値があるときだけ作る（ノードごと・キーごとに呼ぶため）。
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        return read(value, at: "\(location).\(key)", expected, parse)
    }

    /// キーが書かれていて、`null` でないか。
    func isWritten(_ key: String) -> Bool { props.exactValue(forKey: key).map { !$0.isNull } ?? false }

    func read<T>(_ value: JsonValue?, at location: String, _ expected: String, _ parse: (JsonValue) -> T?) -> T? {
        guard let value, !value.isNull else { return nil }
        if let result = parse(value) { return result }
        // 値そのものは載せない（長さの数え方が両実装で違い、文面が揃わないため）。
        report?(SduiIssue(code, at: location, "expected \(expected)"))
        return nil
    }

    func number(_ key: String, _ expected: String, _ valid: (Double) -> Bool) -> Double? {
        read(key, expected) { value in value.numberValue.flatMap { valid($0) ? Self.unsigned($0) : nil } }
    }

    func length(_ key: String) -> Double? {
        read(key, Self.lengthOrTokenExpected, lengthOrToken)
    }

    /// 長さの数値か、テーマにある `@space/…`・`@radius/…`。
    func lengthOrToken(_ value: JsonValue) -> Double? {
        if let n = Self.length(value) { return n }
        return SduiToken.parse(value).flatMap { theme?.lengthToken($0) }
    }

    /// 色の文字列か、テーマにある `@color/…`。
    func colorOrToken(_ value: JsonValue) -> SduiColor? {
        if let token = SduiToken.parse(value) { return theme?.colorToken(token) }
        return value.stringValue.flatMap(SduiColor.parse)
    }

    /// -0 を 0 にそろえる（両実装の等価判定を揃えるため）。
    static func unsigned(_ n: Double) -> Double { n == 0 ? 0 : n }

    static func length(_ value: JsonValue) -> Double? {
        guard case let .number(n) = value, n >= 0, n <= SduiStyle.maxLength else { return nil }
        return unsigned(n)
    }

    static func isExactly(_ value: JsonValue, _ text: String) -> Bool {
        value.stringValue.map { sameText($0, text) } ?? false
    }

    /// 値が、中身の大きさを頼む `"hug"` か。
    func hugs(_ key: String) -> Bool {
        props[key].map { Self.isExactly($0, "hug") } ?? false
    }

    /// `hug` は、このキーに `"hug"` も書けるか（報告の文だけを変える。読むのは ``hugs(_:)``）。
    func size(_ key: String, hug: Bool = false) -> SduiSize? {
        guard isWritten(key) else { return nil }
        let expected = hug ? "\(Self.lengthOrTokenExpected), \"fill\" or \"hug\"" : "\(Self.lengthOrTokenExpected) or \"fill\""
        return read(key, expected) { value in
            if Self.isExactly(value, "fill") { return .fill }
            return lengthOrToken(value).map(SduiSize.fixed)
        }
    }

    func color(_ key: String) -> SduiColor? {
        read(key, Self.colorOrTokenExpected, colorOrToken)
    }

    func padding(_ key: String) -> SduiEdgeInsets? {
        read(key, "a length or {top, bottom, start, end, horizontal, vertical}") { value -> SduiEdgeInsets? in
            if let all = lengthOrToken(value) { return SduiEdgeInsets(top: all, start: all, bottom: all, end: all) }
            guard let object = value.objectValue else { return nil }
            reportUnknownKeys(object, at: "\(location).\(key)", known: Self.paddingKeys, "unknown padding key")
            func side(_ name: String) -> Double? {
                read(object.exactValue(forKey: name), at: "\(location).\(key).\(name)", Self.lengthOrTokenExpected, lengthOrToken)
            }
            let top = side("top"), bottom = side("bottom"), start = side("start"), end = side("end")
            let horizontal = side("horizontal"), vertical = side("vertical")
            return SduiEdgeInsets(
                top: top ?? vertical ?? 0,
                start: start ?? horizontal ?? 0,
                bottom: bottom ?? vertical ?? 0,
                end: end ?? horizontal ?? 0
            )
        }
    }

    /// 角丸（`cornerRadius`）。長さ（トークンも）なら 4 つの角に同じ値、オブジェクトなら角ごと（書かない角は 0。読めない角は
    /// その角に報告して 0）。
    func corners(_ key: String) -> SduiCornerRadii? {
        read(key, "a length or {topStart, topEnd, bottomStart, bottomEnd}") { value -> SduiCornerRadii? in
            if let all = lengthOrToken(value) { return SduiCornerRadii(all: all) }
            guard let object = value.objectValue else { return nil }
            reportUnknownKeys(object, at: "\(location).\(key)", known: Self.cornerKeys, "unknown cornerRadius key")
            func corner(_ name: String) -> Double {
                read(object.exactValue(forKey: name), at: "\(location).\(key).\(name)", Self.lengthOrTokenExpected, lengthOrToken) ?? 0
            }
            return SduiCornerRadii(
                topStart: corner("topStart"), topEnd: corner("topEnd"), bottomStart: corner("bottomStart"), bottomEnd: corner("bottomEnd")
            )
        }
    }

    /// `key` の値が、長さ（トークンも）として読めるか（報告はしない）。
    func isUniformLength(_ key: String) -> Bool {
        props.exactValue(forKey: key).flatMap(lengthOrToken) != nil
    }

    func border(_ key: String) -> SduiBorder? {
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        let at = "\(location).\(key)"
        guard let object = value.objectValue else {
            report?(SduiIssue(code, at: at, "expected {width, color}"))
            return nil
        }
        reportUnknownKeys(object, at: at, known: ["width", "color"], "unknown border key")
        let width = read(object.exactValue(forKey: "width"), at: "\(at).width", Self.lengthOrTokenExpected, lengthOrToken) ?? 1
        let rawColor = object.exactValue(forKey: "color")
        guard let color = read(rawColor, at: "\(at).color", Self.colorOrTokenExpected, colorOrToken) else {
            // 色の書き誤りは .color で報告済み。色が無い（null も含む）ときだけ border に報告する。
            if rawColor?.isNull ?? true {
                report?(SduiIssue(code, at: at, "border needs a color"))
            }
            return nil
        }
        return SduiBorder(width: width, color: color)
    }

    /// `{color, blur, x, y}`。どのキーも省略でき、省略・`null`・読めない値（報告する）は既定値（``SduiShadow``）。
    func shadow(_ key: String) -> SduiShadow? {
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        let at = "\(location).\(key)"
        guard let object = value.objectValue else {
            report?(SduiIssue(code, at: at, "expected {color, blur, x, y}"))
            return nil
        }
        reportUnknownKeys(object, at: at, known: ["color", "blur", "x", "y"], "unknown shadow key")
        func number(_ name: String, _ expected: String, _ valid: (Double) -> Bool) -> Double? {
            read(object.exactValue(forKey: name), at: "\(at).\(name)", expected) { v in
                v.numberValue.flatMap { valid($0) ? Self.unsigned($0) : nil }
            }
        }
        var shadow = SduiShadow()
        if let color = read(object.exactValue(forKey: "color"), at: "\(at).color", Self.colorOrTokenExpected, colorOrToken) {
            shadow.color = color
        }
        if let blur = number("blur", "a number from 0 to 100", { $0 >= 0 && $0 <= SduiShadow.maxBlur }) { shadow.blur = blur }
        let offset = "a number from -1000 to 1000"
        if let x = number("x", offset, { abs($0) <= SduiShadow.maxOffset }) { shadow.x = x }
        if let y = number("y", offset, { abs($0) <= SduiShadow.maxOffset }) { shadow.y = y }
        return shadow
    }

    /// 描く位置のずらし（`offset`）。オブジェクトでなければ報告して `nil`。書かない・`null` の軸は 0、読めない軸は報告して 0。
    func offset(_ key: String) -> SduiOffset? {
        guard let value = props.exactValue(forKey: key), !value.isNull else { return nil }
        let at = "\(location).\(key)"
        guard let object = value.objectValue else {
            report?(SduiIssue(code, at: at, "expected {x, y}"))
            return nil
        }
        reportUnknownKeys(object, at: at, known: ["x", "y"], "unknown offset key")
        func axis(_ name: String) -> Double {
            read(object.exactValue(forKey: name), at: "\(at).\(name)", "a number from -1000 to 1000") { v in
                v.numberValue.flatMap { abs($0) <= SduiOffset.maxValue ? Self.unsigned($0) : nil }
            } ?? 0
        }
        return SduiOffset(x: axis("x"), y: axis("y"))
    }

    /// `stack` の中の置き場所を割合で書いたもの（`stackAlignment` の `{x, y}`）。オブジェクトでなければ `nil`（名前は `choice` で読む）。
    /// 書かない・`null` の向きは 0.5（真ん中）、読めない向きは報告して 0.5。
    func stackPoint(_ key: String) -> SduiStackPoint? {
        guard let object = props.exactValue(forKey: key)?.objectValue else { return nil }
        let at = "\(location).\(key)"
        reportUnknownKeys(object, at: at, known: ["x", "y"], "unknown stack alignment key")
        func axis(_ name: String) -> Double {
            read(object.exactValue(forKey: name), at: "\(at).\(name)", "a number from 0 to 1") { v in
                v.numberValue.flatMap { (0 ... 1).contains($0) ? Self.unsigned($0) : nil }
            } ?? 0.5
        }
        return SduiStackPoint(x: axis("x"), y: axis("y"))
    }

    /// 知らないキーを報告する。キーはコードポイントの並びで比べ、UTF-16 の順に報告する。
    func reportUnknownKeys(_ object: [String: JsonValue], at: String, known: [String], _ message: String) {
        for name in object.keys.sorted(by: JsonValue.utf16Less)
        where !known.contains(where: { sameText($0, name) }) {
            report?(SduiIssue(code, at: "\(at).\(name)", message))
        }
    }
}
