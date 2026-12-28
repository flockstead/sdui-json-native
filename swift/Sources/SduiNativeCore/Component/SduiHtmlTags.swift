/// タグの種類。
extension SduiHtml {
    /// 中を文字のまま読み、丸ごと捨てるタグ。
    static let raw: Set<String> = ["script", "style", "title", "textarea", "iframe", "noembed", "noframes", "xmp"]
    /// 中のタグごと捨てるタグ。
    static let dropped: Set<String> = [
        "svg", "math", "template", "object", "applet", "select", "datalist", "video", "audio", "canvas"
    ]
    /// 中身を持たないタグ（`br`・`hr`・`img` は別に読む）。
    static let void: Set<String> = [
        "meta", "link", "input", "wbr", "col", "area", "base", "embed", "param", "source", "track"
    ]
    /// 前後で段落を切るタグ。
    static let blocks: Set<String> = [
        "p", "div", "section", "article", "header", "footer", "main", "nav", "aside", "figure", "figcaption", "address", "blockquote",
        "ul", "ol", "li", "menu", "dl", "dt", "dd", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "hgroup", "fieldset", "legend", "form",
        "details", "summary", "center", "table", "caption", "thead", "tbody", "tfoot", "tr", "td", "th",
        "html", "head", "body"
    ]
    static let lists: Set<String> = ["ul", "ol", "menu"]

    /// 閉じを省けるタグ（`closes` の開いたままのものを閉じる）と、さかのぼって探すのをやめるタグ（`stops`）。
    static func implied(_ name: String) -> (closes: Set<String>, stops: Set<String>)? {
        switch name {
        case "li": (["li"], lists)
        case "dt", "dd": (["dt", "dd"], ["dl"])
        default: nil
        }
    }

    /// 表の区切りのタグ。
    static let sections: [String: SduiHtmlTableSection] = ["thead": .head, "tbody": .body, "tfoot": .foot]
    static let cellTags: Set<String> = ["td", "th", "caption"]
    static let rowTags = cellTags.union(["tr"])
    static let sectionTags = rowTags.union(sections.keys)
    static let tableOnly: Set<String> = ["table"]
    /// 表のタグでない閉じ・閉じの省略が、越えて探さないタグ（マスの中から外のタグを閉じない）。
    static let tableScope = cellTags.union(tableOnly)

    /// 表のタグなら、開いたときに閉じるタグ（いちばん内側の表の中の、開いたままのものを全部。`table` は何も閉じない）。ほかは `nil`。
    static func tableCloses(_ name: String) -> Set<String>? {
        switch name {
        case "table": []
        case "tr": rowTags
        case "td", "th", "caption": cellTags
        case "thead", "tbody", "tfoot": sectionTags
        default: nil
        }
    }

    static let headings: Set<String> = ["h1", "h2", "h3", "h4", "h5", "h6"]

    static func isHeading(_ name: String) -> Bool { headings.contains(name) }
}
