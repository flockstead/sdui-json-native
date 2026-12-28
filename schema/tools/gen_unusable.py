"""使えない部品が動かないことの表 schema/samples/screen-tests/unusable.json を作る（#1901）。

  python3 schema/tools/gen_unusable.py schema/samples/screen-tests/unusable.json

部品ごとに同じ手順を踏む：使えるときは値が入って `onChange` が走る → `disabled` を真にすると、値もイベントも動かない →
`disabled` が真偽値でなければ使える → 戻すとまた使える。続けて、`bind` が無い・文字列でない・動かせる範囲が無いときも動かないことを見る。
読み上げの名前や端末の操作を見る `schema/samples/spoken/table.json` と、部品の並びをそろえる。
"""
import json
import sys

ON_CHANGE = {"type": "track", "name": "onChange"}
RAN = [ON_CHANGE]

# 名前, type, props（bind と disabled を除く）, 初めの値, 入れる値（順に 3 つ）
INPUTS = [
    ("switch", "toggle", {"label": "通知"}, False, [True, False, True]),
    ("checkbox", "toggle", {"label": "同意する", "variant": "checkbox"}, False, [True, False, True]),
    ("picker", "picker", {"options": [{"value": "a", "label": "えー"}, {"value": "が", "label": "が"}]}, "a", ["が", "a", "が"]),
    ("datePicker", "datePicker", {"placeholder": "日付"}, None, ["2026-12-10", "2026-12-11", "2026-12-12"]),
    ("calendar", "calendar", {"today": "2027-02-01"}, None, ["2027-02-09", "2027-02-10", "2027-02-11"]),
    ("slider", "slider", {"min": 0, "max": 10, "step": 1}, 3, [4, 5, 6]),
    ("範囲の slider", "slider", {"min": 0, "max": 10, "step": 1, "range": True}, [2, 8], [[3, 8], [3, 7], [4, 7]]),
    ("textField", "textField", {"placeholder": "氏名"}, "", ["か\u3099", "❤️", "山田"]),
    ("複数行の textField", "textField", {"minRows": 3}, "良い", ["良い\n👨‍👩‍👧", "", "あ"]),
    ("伏せた textField", "textField", {"secure": True}, "1234", ["12345", "1", "9"]),
]


def step(id):
    return lambda n: {"step": n, "check": "step", "target": id}


def case(name, body, state, script, issues=()):
    """script は (手順, 失敗するなら対象の id) の並び。"""
    failures = [step(target)(n) for n, (_, target) in enumerate(script) if target]
    return {
        "name": name,
        "screen": {"version": 1, "state": state, "body": body},
        "test": {"steps": [s for s, _ in script]},
        "expect": {"failures": failures},
        **({"issues": list(issues)} if issues else {}),
    }


def off(value):
    """使えるかを切り替える（別のボタンが state を書く）。"""
    return ({"tap": f"off-{json.dumps(value)}"}, None)


def switches():
    return [
        {"type": "button", "id": f"off-{json.dumps(v)}", "props": {"title": json.dumps(v)}, "onTap": {"type": "setState", "path": "off", "value": v}}
        for v in (True, False, "yes")
    ]


def screen(node):
    return {"type": "column", "children": [node, *switches()]}


def expect(value, actions, disabled=None):
    checks = {"state": {"v": value}, "actions": actions}
    if disabled is not None:
        checks["disabled" if disabled else "enabled"] = ["x"]
    return ({"expect": checks}, None)


def input_cases(name, type_, props, first, values):
    a, b, c = values
    put = lambda v: {"input": {"id": "x", "value": v}}
    node = lambda more: {"type": type_, "id": "x", "props": {**props, **more}, "onChange": ON_CHANGE}
    yield case(
        f"{name}: disabled の間は、値もイベントも動かない",
        screen(node({"bind": "v", "disabled": "${state.off}"})),
        {"v": first, "off": False},
        [
            (put(a), None), expect(a, RAN, False),
            off(True), (put(b), "x"), expect(a, [], True),
            off("yes"), (put(b), None), expect(b, RAN, False),
            off(True), (put(c), "x"), expect(b, [], True),
            off(False), (put(c), None), expect(c, RAN, False),
        ],
    )
    for label, bind in (("無い", {}), ("null", {"bind": None}), ("文字列でない", {"bind": 5})):
        yield case(
            f"{name}: bind が{label}なら動かない", screen(node(bind)), {"v": first, "off": False}, [(put(a), "x"), expect(first, [])],
            ["invalidProp@body.children.0.props.bind"],
        )


def press_cases():
    track = lambda name: {"type": "track", "name": name}
    button = {
        "type": "button", "id": "x", "props": {"title": "押す", "disabled": "${state.off}"},
        "onTap": track("onTap"), "onLongPress": track("onLongPress"),
    }
    menu = {"type": "button", "id": "x", "props": {"title": "並べ方", "disabled": "${state.off}"}, "menu": [{"label": "新しい順", "onTap": track("new")}]}
    long = {"event": {"id": "x", "name": "onLongPress"}}
    none = lambda actions: ({"expect": {"actions": actions}}, None)
    ran = lambda *names: none([track(n) for n in names])
    yield case(
        "button: disabled の間は、押しても長押ししても動かない", screen(button), {"off": False},
        [
            ({"tap": "x"}, None), (long, None), ran("onTap", "onLongPress"),
            off(True), ({"tap": "x"}, "x"), (long, "x"), none([]),
            off("yes"), ({"tap": "x"}, None), (long, None), ran("onTap", "onLongPress"),
        ],
    )
    pick = {"menu": {"id": "x", "item": 0}}
    yield case(
        "button のメニュー: disabled の間は開かない", screen(menu), {"off": False},
        [(pick, None), ran("new"), off(True), (pick, "x"), none([]), off(False), (pick, None), ran("new")],
    )
    card = {"type": "column", "id": "card", "onTap": track("card"), "children": [button]}
    yield case(
        "押せるカードの中の button: 使えないとき、カードのイベントも代わりに走らない", screen(card), {"off": True},
        [({"tap": "x"}, "x"), (long, "x"), none([]), off(False), ({"tap": "x"}, None), ran("onTap")],
    )


def range_cases():
    for label, low, high in (("max が min と同じ", 5, 5), ("max が min より小さい", 5, 1)):
        for ranged in (False, True):
            node = {"type": "slider", "id": "x", "props": {"bind": "v", "min": low, "max": high, "range": ranged}, "onChange": ON_CHANGE}
            first, value = ([5, 5], [5, 6]) if ranged else (5, 6)
            yield case(
                f"{'範囲の ' if ranged else ''}slider: {label}なら動かない", screen(node), {"v": first, "off": False},
                [({"input": {"id": "x", "value": value}}, "x"), expect(first, [])],
            )


cases = [*press_cases(), *(c for row in INPUTS for c in input_cases(*row)), *range_cases()]
doc = {
    "description": "使えない部品（disabled・bind が無い・動かせる範囲が無い）が、押しても値を入れても動かないことの表。basic.json と同じ形で、"
    "3 つの実装の実行器が読む。端末の部品そのものの動きは spoken/table.json が見る。生成は schema/tools/gen_unusable.py",
    "cases": cases,
}
with open(sys.argv[1], "w", encoding="utf-8") as out:
    json.dump(doc, out, ensure_ascii=False, indent=2)
    out.write("\n")
