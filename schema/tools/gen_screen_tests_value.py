"""gen_screen_tests.py の事例のうち、`value` で値を映す入力（仕様 13.1 節「サーバの値を映す」）を見るもの（ファイルの行数の上限のために分けた）。"""


def _set(path, value):
    return {"type": "setState", "path": path, "value": value}


def _ready(value):
    return {"status": "success", "value": value, "error": None}


VALUE_CASES = [
    {
        "name": "value: 取得した値を映すスイッチ。入れた値は onChange の ${value} で読め、送って取り直す。state には書かない",
        "screen": {"data": {"settings": {"request": {"path": "/settings"}}}, "state": {}, "body": {
            "type": "toggle", "id": "push", "props": {"label": "通知🔔", "value": "${data.settings.value.push}"},
            "onChange": [{"type": "request", "request": {"path": "/push", "on": "${value}"},
                          "onSuccess": [_set("sent", "${value}"), {"type": "reload", "source": "settings"}]}]}},
        "test": {"given": {"data": {"settings": _ready({"push": False})}, "fetch": [{"ok": None}, {"ok": {"push": True}}]}, "steps": [
            {"input": {"id": "push", "value": True}},
            {"expect": {"state": {"sent": True, "push": None}, "requests": [{"path": "/push", "on": True}]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "value: 今出ている値と同じ値は何もしない。null のスイッチはオフ、slider は初めの位置と同じ",
        "screen": {"state": {"on": True, "none": None, "log": []}, "body": {"type": "column", "children": [
            {"type": "toggle", "id": "a", "props": {"value": "${state.on}"}, "onChange": [_set("log", "a")]},
            {"type": "toggle", "id": "b", "props": {"value": "${state.none}"}, "onChange": [_set("log", "b")]},
            {"type": "slider", "id": "c", "props": {"value": "${state.none}", "max": 10}, "onChange": [_set("log", "c")]},
            {"type": "picker", "id": "d", "props": {"value": "${state.none}", "options": [{"value": "が"}]}, "onChange": [_set("log", "${value}")]}]}},
        "test": {"steps": [
            {"input": {"id": "a", "value": True}}, {"input": {"id": "b", "value": False}}, {"input": {"id": "c", "value": 0}},
            {"expect": {"state": {"log": []}}},
            {"input": {"id": "d", "value": "が"}},
            {"expect": {"state": {"log": "が", "none": None}}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "value: list の項目ごとに映し、onChange は item と value の両方を読む。onChange の外の value は null",
        "screen": {"state": {"items": [{"id": 1, "on": False}, {"id": 2, "on": True}], "log": None}, "body": {
            "type": "list", "props": {"items": "${state.items}", "key": "id"}, "template": {"type": "column", "children": [
                {"type": "toggle", "id": "t", "props": {"value": "${item.on}"}, "onChange": [_set("log", "${item.id}:${value}")]},
                {"type": "text", "id": "out", "props": {"text": "[${value}]"}}]}}},
        "test": {"steps": [
            {"input": {"id": "t[1]", "value": False}},
            {"expect": {"state": {"log": "2:false"}, "text": {"out[0]": "[]"}}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "value: 名前付きのアクション（call）の中からは見えない（args で渡す）",
        "screen": {"state": {"on": False, "a": 1, "b": 1},
                   "actions": {"save": {"args": {"v": 0}, "do": [_set("a", "${args.v}"), _set("b", "${value}")]}},
                   "body": {"type": "toggle", "id": "t", "props": {"value": "${state.on}"},
                            "onChange": [{"type": "call", "name": "save", "args": {"v": "${value}"}}]}},
        "test": {"steps": [{"input": {"id": "t", "value": True}}, {"expect": {"state": {"a": True, "b": None, "on": False}}}]},
        "expect": {"failures": []},
    },
    {
        "name": "setData は data.<名前> の値を替え、success・error null にする（取得も記録もしない）。同じ列の後ろと、次の手順から見える",
        "screen": {"data": {"cart": {"request": {"path": "/cart"}}}, "state": {"seen": None}, "body": {"type": "column", "children": [
            {"type": "text", "id": "count", "props": {"text": "${data.cart.status}：${data.cart.value.count}点🛒"}},
            {"type": "text", "id": "failed", "props": {"text": "${data.cart.error.message}"}, "visible": "${data.cart.error != null}"},
            {"type": "button", "id": "add", "props": {"title": "入れる"}, "onTap": [
                {"type": "request", "request": {"path": "/cart/add"}, "onSuccess": [
                    {"type": "setData", "source": "cart", "value": "${result.cart}"}, _set("seen", "${data.cart.value.count}")]}]}]}},
        "test": {"given": {"data": {"cart": {"status": "error", "value": None, "error": {"message": "圏外です", "data": None}}},
                           "fetch": [{"ok": {"cart": {"count": 2}}}]}, "steps": [
            {"expect": {"text": {"count": "error：点🛒"}, "visible": ["failed"]}},
            {"tap": "add"},
            {"expect": {"text": {"count": "success：2点🛒"}, "hidden": ["failed"], "state": {"seen": 2}, "actions": [], "issues": []}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "setData は、その場所から見える data にだけ書く（画面の data・given.data・手順のノードと先祖の data）。見えない名前は、書かずに actionNotHandled を報告して続ける",
        "screen": {"data": {"cart": {"request": {"path": "/cart"}}}, "state": {"after": 0}, "body": {"type": "column", "children": [
            {"type": "text", "id": "t", "props": {"text": "${data.cart.value}・${data.given.value}"}},
            {"type": "column", "data": {"node": {"request": {"path": "/n"}}}, "children": [
                {"type": "text", "id": "n", "props": {"text": "${data.node.value ?? 'なし'}"}},
                {"type": "button", "id": "ok", "props": {"title": "書く"}, "onTap": [
                    {"type": "setData", "source": "node", "value": "が"}, {"type": "setData", "source": "cart", "value": 2},
                    {"type": "setData", "source": "given", "value": "❤️"}]},
                {"type": "button", "id": "open", "props": {"title": "開く"}, "onTap": [
                    {"type": "navigate", "route": "x", "onResult": [{"type": "setData", "source": "node", "value": "${result}"}, _set("after", 1)]}]}]},
            {"type": "button", "id": "typo", "props": {"title": "間違い"}, "onTap": [
                {"type": "setData", "source": "crat", "value": 1}, _set("after", 2)]},
            {"type": "button", "id": "out", "props": {"title": "外"}, "onTap": [
                {"type": "setData", "source": "node", "value": 9}, _set("after", 3)]}]}},
        "test": {"given": {"data": {"given": {"status": "success", "value": 1, "error": None}}, "actions": {"navigate": {"handled": "結果"}}}, "steps": [
            {"tap": "out"},
            {"expect": {"text": {"n": "なし"}, "state": {"after": 3}, "issues": ["actionNotHandled"]}},
            {"tap": "ok"},
            {"expect": {"text": {"t": "2・❤️", "n": "が"}, "issues": ["actionNotHandled"]}},
            {"tap": "out"},
            {"tap": "typo"},
            {"tap": "open"},
            {"expect": {"text": {"n": "が"}, "state": {"after": 1}, "issues": ["actionNotHandled", "actionNotHandled", "actionNotHandled", "actionNotHandled"]}},
        ]},
        "expect": {"failures": []},
    },
    {
        "name": "value: onChange の無い入力は見せるだけで、入れると手順の失敗",
        "screen": {"state": {"on": True}, "body": {"type": "toggle", "id": "t", "props": {"value": "${state.on}"}}},
        "test": {"steps": [{"input": {"id": "t", "value": False}}]},
        "expect": {"failures": [{"step": 0, "check": "step", "target": "t"}]},
    },
    {
        "name": "value: bind があれば bind を使う（value は無いのと同じ）。bind が null なら value を使う",
        "screen": {"state": {"on": False, "log": None}, "body": {"type": "column", "children": [
            {"type": "toggle", "id": "both", "props": {"bind": "on", "value": None}, "onChange": [_set("log", "${value == null}")]},
            {"type": "datePicker", "id": "day", "props": {"bind": None, "value": "2026-12-24"}, "onChange": [_set("log", "${value}")]}]}},
        "test": {"steps": [
            {"input": {"id": "both", "value": True}},
            {"expect": {"state": {"on": True, "log": True}}},
            {"input": {"id": "day", "value": "2026-12-25"}},
            {"expect": {"state": {"log": "2026-12-25"}}},
        ]},
        "expect": {"failures": []},
    },
]
