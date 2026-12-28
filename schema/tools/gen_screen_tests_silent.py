"""gen_screen_tests.py の事例のうち、描画で走らないイベントを見るもの（ファイルの行数の決まりで分けた）。"""
from gen_screen_tests_inputs import PICKED, REORDER

HIT = [{"type": "toast", "message": "x"}]


def EV(id, name):
    return {"event": {"id": id, "name": name}}


def SILENT(name, rows):
    """(イベント, ノード, 走るか) の並びから、全部を順に起こし、走らないものだけが手順の失敗になる表を作る。"""
    nodes = [{**node, "id": f"n{i}", event: HIT} for i, (event, node, _) in enumerate(rows)]
    ran = sum(1 for row in rows if row[2])
    return {
        "name": name,
        "screen": {"state": {"a": 0, "open": True, "sort": None}, "body": {"type": "column", "children": nodes}},
        "test": {"steps": [EV(f"n{i}", row[0]) for i, row in enumerate(rows)] + [{"expect": {"actions": HIT * ran}}]},
        "expect": {"failures": [{"step": i, "check": "step", "target": f"n{i}"} for i, row in enumerate(rows) if not row[2]]},
    }


def FIELD(props, runs=False):
    return ("onSubmit", {"type": "textField", "props": {"bind": "a", **props}}, runs)


def TABLE(columns, bind, runs):
    return ("onChange", {"type": "table", "props": {"columns": columns, "rows": [], "bind": bind}}, runs)


SILENT_CASES = [
    {
        "name": "描画で走らないイベントは起こさない（枠を押せない部品の onTap、改行する入力欄の onSubmit、bind の無い pager の onChange、拡大できる絵の onTap、横の list の onRefresh。手順の失敗）",
        "screen": {"state": {"memo": "", "page": 0, "hide": True, "zoom": True}, "body": {"type": "column", "children": [
            {"type": "scroll", "id": "area", "children": [], "onTap": HIT, "onRefresh": HIT, "onAppear": HIT},
            {"type": "row", "id": "row", "children": [], "onTap": HIT, "onSubmit": HIT},
            {"type": "textField", "id": "memo", "props": {"bind": "memo", "minRows": 2}, "onSubmit": HIT, "onBlur": HIT},
            {"type": "textField", "id": "grow", "props": {"bind": "memo", "maxRows": 4, "submitLabel": "other"}, "onSubmit": HIT},
            {"type": "textField", "id": "send", "props": {"bind": "memo", "maxRows": 4, "submitLabel": "send"}, "onSubmit": HIT},
            {"type": "textField", "id": "pass", "props": {"bind": "memo", "maxRows": 4, "secure": "${state.hide}"}, "onSubmit": HIT},
            {"type": "textField", "id": "one", "props": {"bind": "memo", "maxRows": 101}, "onSubmit": HIT},
            {"type": "pager", "id": "free", "children": [], "onChange": HIT},
            {"type": "pager", "id": "bound", "props": {"bind": "page"}, "children": [], "onChange": HIT},
            {"type": "image", "id": "photo", "props": {"url": "a.png", "zoomable": "${state.zoom}"}, "onTap": HIT, "onLongPress": HIT},
            {"type": "list", "id": "side", "props": {"items": [], "axis": "horizontal"}, "template": {"type": "spacer"}, "onRefresh": HIT, "onEndReached": HIT},
            {"type": "ratingStars", "id": "custom", "onTap": HIT, "onSubmit": HIT},
        ]}},
        "test": {"steps": [
            {"tap": "area"}, EV("area", "onRefresh"), EV("area", "onAppear"),
            {"tap": "row"}, EV("row", "onSubmit"),
            EV("memo", "onSubmit"), EV("memo", "onBlur"), EV("grow", "onSubmit"), EV("send", "onSubmit"), EV("pass", "onSubmit"), EV("one", "onSubmit"),
            EV("free", "onChange"), EV("bound", "onChange"),
            {"tap": "photo"}, EV("photo", "onLongPress"),
            EV("side", "onRefresh"), EV("side", "onEndReached"),
            {"tap": "custom"}, EV("custom", "onSubmit"),
            {"expect": {"actions": [{"type": "toast", "message": "x"}] * 11}},
        ]},
        "expect": {"failures": [{"step": i, "check": "step", "target": t} for i, t in
                                [(0, "area"), (4, "row"), (5, "memo"), (7, "grow"), (11, "free"), (13, "photo"), (14, "photo"), (15, "side")]]},
    },
    SILENT("描画で走らないイベントの境目：行数の上限・小数・型違い・大小の逆転、文字の \"true\"、submitLabel の null", [
        FIELD({"maxRows": 100}), FIELD({"maxRows": 2.5}, True), FIELD({"maxRows": "4"}, True), FIELD({"minRows": 5, "maxRows": 2}), FIELD({"maxRows": 1}, True),
        FIELD({"maxRows": 2, "secure": "true"}), FIELD({"maxRows": 2, "submitLabel": None}),
        ("onTap", {"type": "image", "props": {"url": "a.png", "zoomable": "true"}}, True)]),
    SILENT("描画で走らないイベントの境目：書く先（bind）の読めない部品は使えない・開かない。sortable の列の無い table", [
        ("onSubmit", {"type": "textField", "props": {}}, False), ("onBlur", {"type": "textField", "props": {"bind": 1}}, False),
        ("onChange", {"type": "textField", "props": {"bind": ""}}, False), ("onChange", {"type": "toggle", "props": {"bind": "a..b"}}, False),
        ("onChange", {"type": "slider", "props": {"bind": "a"}}, True), ("onChange", {"type": "pager", "props": {"bind": None}, "children": []}, False),
        ("onDismiss", {"type": "panel", "children": []}, False), ("onDismiss", {"type": "panel", "props": {"bind": "open"}, "children": []}, True),
        ("onChange", {"type": "panel", "props": {"bind": "open"}, "children": []}, True),
        TABLE([{"title": "x", "sortable": True}], None, False), TABLE([{"title": "x", "sortable": True}], "sort", True),
        TABLE(["x", {"title": "y", "sortable": "true"}], "sort", False)]),
    SILENT("描画で走らないイベント：並べ替えられない list の onReorder（reorder が無い・読めない、横、見出しで区切る）", REORDER),
    SILENT("描画で走らないイベント：部品が違うもの、横の scroll の onRefresh", [
        (e, {"type": t, "props": {"bind": "a", **PICKED.get(t, {})}, "children": []}, t == right)
        for e, right in [("onDismiss", "panel"), ("onLink", "text"), ("onLink", "markdown"), ("onLink", "html"), ("onPinTap", "map"), ("onRowTap", "table"),
                         ("onEndReached", "grid"), ("onStartReached", "list"), ("onBlur", "textField"), ("onLongPress", "column"),
                         ("onDisappear", "row"), ("onTap", "stack")]
        for t in ["row" if e == "onDisappear" else right] + (["video"] if e != "onDisappear" else [])
    ] + [("onRefresh", {"type": "scroll", "props": {"axis": "horizontal"}, "children": []}, False),
         ("onRefresh", {"type": "scroll", "children": []}, True), ("onTap", {"type": "row", "children": [{"type": "spacer"}]}, True)]),
]
