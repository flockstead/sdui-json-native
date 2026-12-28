"""gen_screen_tests.py の事例のうち、ノードの `let`（式に付けた名前。仕様 1.1 節）を見るもの（ファイルの行数の上限のために分けた）。"""


def _text(id_, text, **fields):
    return {"type": "text", "id": id_, "props": {"text": text}, **fields}


def _set(path, value):
    return {"type": "setState", "path": path, "value": value}


LET_CASES = [
    {
        "name": "let: 付けたノードの props・子孫・イベントから let.名前 で読む。state が変わると名前の値も変わり、値の型（数・null）はそのまま",
        "screen": {"state": {"price": 1200, "rate": 0.5, "log": None}, "body": {"type": "column", "children": [
            _text("own", "${let.sale} 円 が❤️", let={"sale": "${state.price * state.rate}"}),
            {"type": "column", "let": {"sale": "${state.price * state.rate}", "名前": "読まない", "none": None}, "children": [
                _text("child", "${let.sale + 1}・${let.none == null}"),
                {"type": "button", "id": "buy", "props": {"title": "${let.sale} 円で買う"}, "onTap": [_set("rate", 1), _set("log", "${let.sale}")]}]}]}},
        "test": {"steps": [
            {"expect": {"text": {"own": "600 円 が❤️", "child": "601・true", "buy": "600 円で買う"}}},
            {"tap": "buy"},
            {"expect": {"text": {"own": "1200 円 が❤️", "child": "1201・true", "buy": "1200 円で買う"}, "state": {"log": 600}}},
        ]},
        "expect": {"failures": []},
        "issues": ["invalidNode@body.children.1.let.名前"],
    },
    {
        "name": "let: 同じ名前は内側が優先し、内側の値の式は外側の同じ名前を読む（自分と同じ名前だけ）。ほかの並べた名前は、外側に同じ名前があっても並べた値を読む。外側のほかの名前はそのまま見える",
        "screen": {"state": {"n": 2}, "body": {"type": "column", "let": {"a": "${state.n}", "b": "外"}, "children": [
            {"type": "column", "let": {"a": "${let.a * 10}", "c": "${let.a}", "d": "${let.c}"}, "children": [
                _text("inner", "${let.a}・${let.b}・${let.c}・${let.d}")]},
            _text("outer", "${let.a}・${let.b}・${let.c}")]}},
        "test": {"steps": [{"expect": {"text": {"inner": "20・外・20・20", "outer": "2・外・"}}}]},
        "expect": {"failures": []},
    },
    {
        "name": "let: 自分の visible は外側の範囲で評価する（自分の名前は見えず、外側の同じ名前を読む）。子の visible からは見える",
        "screen": {"body": {"type": "column", "let": {"on": True}, "children": [
            _text("self", "x", visible="${let.on}", let={"on": False}),
            _text("own-only", "x", visible="${let.mine}", let={"mine": True}),
            {"type": "column", "let": {"on": False}, "children": [_text("child", "x", visible="${let.on}")]}]}},
        "test": {"steps": [{"expect": {"visible": ["self"], "hidden": ["own-only", "child"]}}]},
        "expect": {"failures": []},
    },
    {
        "name": "let: list の template では項目ごとに評価する。項目のイベントも同じ名前を読む",
        "screen": {"state": {"items": [{"price": 100, "off": 10}, {"price": 200, "off": 50}], "log": None},
                   "body": {"type": "list", "props": {"items": "${state.items}"}, "template": {
                       "type": "column", "let": {"sale": "${item.price - item.off}"}, "children": [
                           _text("sale", "${index}: ${let.sale}"),
                           {"type": "button", "id": "pick", "props": {"title": "選ぶ"}, "onTap": [_set("log", "${let.sale}")]}]}}},
        "test": {"steps": [
            {"expect": {"text": {"sale[0]": "0: 90", "sale[1]": "1: 150"}}},
            {"tap": "pick[1]"},
            {"expect": {"state": {"log": 150}}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "let: 部品の中からは使う所の名前が見えない（args で渡す）。部品の中身のルートの let は args を読む。部品を使うノードに書いた let は報告して読まない",
        "screen": {"components": {"card": {"args": {"price": 0}, "body": {
                       "type": "column", "let": {"tax": "${args.price * 0.1}"}, "children": [_text("t", "${let.tax}・${let.out == null}")]}}},
                   "body": {"type": "column", "let": {"out": 1000}, "children": [
                       {"type": "@component/card", "id": "a", "args": {"price": "${let.out}"}}]}},
        "test": {"steps": [{"expect": {"text": {"a/t": "100・true"}}}]},
        "expect": {"failures": []},
    },
    {
        "name": "let: 名前付きのアクション（call）の中からは見えない（args で渡す）。request の onSuccess の中からは見える",
        "screen": {"state": {"a": 1, "b": 1}, "actions": {"save": {"args": {"v": 0}, "do": [_set("a", "${args.v}"), _set("b", "${let.v}")]}},
                   "body": {"type": "column", "let": {"v": 7}, "children": [
                       {"type": "button", "id": "call", "props": {"title": "x"}, "onTap": [{"type": "call", "name": "save", "args": {"v": "${let.v}"}}]},
                       {"type": "button", "id": "send", "props": {"title": "x"}, "onTap": [
                           {"type": "request", "request": {"path": "/x", "v": "${let.v}"}, "onSuccess": [_set("b", "${let.v + result.n}")]}]}]}},
        "test": {"given": {"fetch": [{"ok": {"n": 1}}]}, "steps": [
            {"tap": "call"},
            {"expect": {"state": {"a": 7, "b": None}}},
            {"tap": "send"},
            {"expect": {"state": {"b": 8}, "requests": [{"path": "/x", "v": 7}]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "let: オブジェクトの名前は中のパスも読める。取得したデータに付けた名前は、読み込む前は null",
        "screen": {"data": {"item": {"request": {"path": "/item"}}},
                   "body": {"type": "column", "let": {"p": "${data.item.value.product}"}, "children": [
                       _text("t", "${let.p.name ?? '…'}")]}},
        "test": {"given": {"data": {"item": {"status": "success", "value": {"product": {"name": "がばん"}}, "error": None}}}, "steps": [
            {"expect": {"text": {"t": "がばん"}}}]},
        "expect": {"failures": []},
    },
    {
        "name": "text の spans（部分ごとに装飾した文字）は、部分の文字をつないで比べる。text は使わず、読めない部分は空文字、1000 個より後ろは描かない",
        "screen": {"state": {"q": "デニム", "n": 3, "a": [{"text": ""}] * 5, "last": {"text": "超"}}, "body": {
            "type": "column",
            # 空の部分 5 つを倍々にして、1000 個と「超」を並べる。
            "let": {"b": "${concat(state.a, state.a)}", "c": "${concat(let.b, let.b)}", "d": "${concat(let.c, let.c)}", "e": "${concat(let.d, let.d)}",
                    "f": "${concat(let.e, let.e)}", "g": "${concat(let.f, let.f)}", "h": "${concat(let.g, let.g)}",
                    "all": "${append(concat(concat(let.h, let.g), let.d), state.last)}"},
            "children": [
            {"type": "text", "id": "cap", "props": {"spans": "${slice(let.all, 1)}"}},
            {"type": "text", "id": "over", "props": {"spans": "${let.all}"}},
            {"type": "text", "id": "hit", "props": {"text": "使わない", "spans": [
                {"text": "ワイド"}, {"text": "${state.q}", "fontWeight": "bold"}, {"text": "が❤️"}, {"text": "${state.n}"}, {"text": True}]}},
            {"type": "text", "id": "odd", "props": {"spans": [{"color": "#FF0000"}, {"text": None}, {"text": ["x"]}, "y", None, {"text": "z"}]}},
            {"type": "text", "id": "none", "props": {"spans": []}},
            {"type": "text", "id": "unset", "props": {"text": "そのまま", "spans": None}},
            {"type": "button", "id": "other", "props": {"title": "ボタン", "spans": [{"text": "x"}]}},
        ]}},
        "test": {"steps": [{"expect": {"text": {
            "cap": "超", "over": "", "hit": "ワイドデニムが❤️3true", "odd": "z", "none": "", "unset": "そのまま", "other": "ボタン"}}}]},
        "issues": ["invalidProp@body.children.3.props.spans.2.text", "invalidProp@body.children.3.props.spans.3"],
        "expect": {"failures": []},
    },
]
