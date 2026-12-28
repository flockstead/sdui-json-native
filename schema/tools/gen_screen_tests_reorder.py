"""gen_screen_tests.py の事例のうち、list の行を指で並べ替える手順（schema-v1 14.1 節の reorder。描画と同じ判定 SduiListReorder を通す）を見るもの（ファイルの行数の決まりで分けた）。"""

ROW = {"type": "text", "props": {"text": "${item}"}}
LOG = [{"type": "setState", "path": "log", "value": "${append(append(state.log, item), index)}"}]


def rows(id, **extra):
    props = {"items": "${state.rows}", "reorder": {"bind": "rows"}, **extra}
    return {"type": "list", "id": id, "props": props, "template": ROW, "onReorder": LOG}


REORDER_CASES = [
    {
        "name": "reorder: 縦の list の行を動かした配列を bind に 1 回書いてから、動かした項目の item・新しい番号の index で onReorder。元の場所なら何もしない。番号が無い・型が違うは手順の失敗",
        "screen": {"state": {"rows": ["りんご", "か\u3099", "❤️", "🍌"], "log": []},
                   "body": {"type": "column", "children": [
                       rows("rows"),
                       {"type": "list", "id": "quiet", "props": {"items": "${state.rows}", "reorder": {"bind": "rows"}}, "template": ROW}]}},
        "test": {"steps": [
            {"reorder": {"id": "rows", "from": 0, "to": 2}},
            {"expect": {"state": {"rows": ["か\u3099", "❤️", "りんご", "🍌"], "log": ["りんご", 2]}}},
            {"reorder": {"id": "rows", "from": 3, "to": 0}},
            {"expect": {"state": {"rows": ["🍌", "か\u3099", "❤️", "りんご"], "log": ["りんご", 2, "🍌", 0]}}},
            {"reorder": {"id": "rows", "from": 1, "to": 1}},
            {"reorder": {"id": "quiet", "from": 2, "to": 3}},
            {"expect": {"state": {"rows": ["🍌", "か\u3099", "りんご", "❤️"], "log": ["りんご", 2, "🍌", 0]}, "issues": []}},
            {"reorder": {"id": "rows", "from": 0, "to": 4}},
            {"reorder": {"id": "rows", "from": 4, "to": 4}},
            {"reorder": {"id": "rows", "from": -1, "to": 0}},
            {"reorder": {"id": "rows", "from": 0, "to": 1.5}},
            {"reorder": {"id": "rows", "from": 0}},
            {"reorder": "rows"},
        ]},
        "expect": {"failures": [
            {"step": 7, "check": "step", "target": "rows"},
            {"step": 8, "check": "step", "target": "rows"},
            {"step": 9, "check": "step", "target": ""},
            {"step": 10, "check": "step", "target": ""},
            {"step": 11, "check": "step", "target": ""},
            {"step": 12, "check": "step", "target": ""},
        ]},
    },
    {
        "name": "reorder: 並べ替えられない list は手順の失敗（reorder が無い・横・見出しで区切る・items が bind と別の並び・disabled・出ていない・list でない）",
        "screen": {"state": {"rows": ["a", "b"], "log": []},
                   "body": {"type": "column", "children": [
                       {"type": "list", "id": "plain", "props": {"items": "${state.rows}"}, "template": ROW},
                       rows("side", axis="horizontal"),
                       rows("grouped", section="kind"),
                       rows("filtered", items="${append(state.rows, 'z')}"),
                       rows("off", disabled=True),
                       {**rows("hidden"), "visible": False},
                       {"type": "grid", "id": "grid", "props": {"items": "${state.rows}", "reorder": {"bind": "rows"}}, "template": ROW}]}},
        "test": {"steps": [*({"reorder": {"id": id, "from": 0, "to": 1}} for id in ("plain", "side", "grouped", "filtered", "off", "hidden", "grid")),
                           {"expect": {"state": {"rows": ["a", "b"], "log": []}, "issues": []}}]},
        "expect": {"failures": [{"step": i, "check": "step", "target": id} for i, id in enumerate(("plain", "side", "grouped", "filtered", "off", "hidden", "grid"))]},
    },
    {
        "name": "reorder: 項目の中の list は項目の番号で指す。onReorder の item・index は動かした行のもの（外の項目を隠す）",
        "screen": {"state": {"groups": [["a"], ["b", "c"]], "rows": ["x", "y", "z"], "log": []},
                   "body": {"type": "list", "props": {"items": "${state.groups}"}, "template": {"type": "column", "children": [
                       rows("inner"),
                       {"type": "text", "id": "outer", "props": {"text": "${index}"}}]}}},
        "test": {"steps": [
            {"reorder": {"id": "inner[1]", "from": 2, "to": 1}},
            {"expect": {"state": {"rows": ["x", "z", "y"], "log": ["z", 1]}, "text": {"outer[1]": "1"}}},
            {"reorder": {"id": "inner", "from": 0, "to": 1}},
        ]},
        "expect": {"failures": [{"step": 2, "check": "step", "target": "inner"}]},
    },
    {
        "name": "reorder: 比べは厳密（正規等価の綴り・-0 と 0 が違えば手順の失敗）。読めない section・axis は無いのと同じ、読めない bind・reorder は並べ替えられない。配列の中の bind にも書く",
        "screen": {"state": {"rows": ["a", "b"], "nfd": ["か\u3099", "x"], "zero": [-0.0, 1], "groups": [["p", "q"]], "log": []},
                   "body": {"type": "column", "children": [
                       {**rows("spelling", items=["が", "x"], reorder={"bind": "nfd"})},
                       {**rows("zero", items=[0, 1], reorder={"bind": "zero"})},
                       rows("deep", section=".".join(["a"] * 600)),
                       rows("noBind", reorder={"bind": 3}),
                       rows("badBind", reorder={"bind": "rows."}),
                       rows("notObject", reorder="rows"),
                       rows("emptySection", section=""),
                       rows("badSection", section="a..b"),
                       rows("numberSection", section=3),
                       rows("badAxis", axis="diagonal"),
                       {**rows("nested", items="${state.groups[0]}", reorder={"bind": "groups.0"})}]}},
        "test": {"steps": [*({"reorder": {"id": id, "from": 0, "to": 1}} for id in (
            "spelling", "zero", "deep", "noBind", "badBind", "notObject", "emptySection", "badSection", "numberSection", "badAxis", "nested")),
            {"expect": {"state": {"rows": ["a", "b"], "groups": [["q", "p"]], "log": ["a", 1, "b", 1, "a", 1, "b", 1, "p", 1]}, "issues": []}}]},
        "expect": {"failures": [{"step": i, "check": "step", "target": id} for i, id in enumerate(("spelling", "zero", "deep", "noBind", "badBind", "notObject"))]},
    },
]
