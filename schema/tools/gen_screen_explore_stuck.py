"""画面の状態をたどる検査の表（gen_screen_explore.py）のうち、行き止まり・矛盾した visible と、見本の画面で出た誤検出の行。"""
from gen_screen_explore_parts import FAILED, button, col, data_state, end, step, text

# 段 3: 押せない・抜けられない・矛盾した visible。
cases = [
    {
        "name": "押したら押せるものが 1 つも無くなる（行き止まり）。一番短い手順を出す",
        "screen": col(button("start", [{"type": "setState", "path": "done", "value": True}], visible="${!state.done}"),
                      text("msg", "受け付けました", visible="${state.done}"), state={"done": False}),
        "expect": {"findings": [
            {"kind": "deadEnd", "code": "", "location": "body", "steps": [step("start", "body.children.0")],
             "test": {"steps": [{"tap": "start"}, end({"done": True})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "初めから押せるものが無い画面は行き止まりにしない",
        "screen": col(text("a", "お知らせ")),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "同じ値で出し分けている兄弟が 2 つ同時に出たら矛盾（全部が出るのは「すべて」とみなす）",
        "screen": col(text("a", "A", visible="${state.tab == 'a'}"), text("b", "B", visible="${state.tab == 'b'}"),
                      text("notA", "A 以外", visible="${state.tab != 'a'}"),
                      button("toA", [{"type": "setState", "path": "tab", "value": "a"}]),
                      button("toB", [{"type": "setState", "path": "tab", "value": "b"}]),
                      button("toC", [{"type": "setState", "path": "tab", "value": "c"}]), state={"tab": "a"}),
        "expect": {"findings": [
            {"kind": "visibleOverlap", "code": "1,2", "location": "body.children", "steps": [step("toB", "body.children.4")],
             "test": {"steps": [{"tap": "toB"}, end({"tab": "b"})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "たどったどの状態でも一緒に出る・消える兄弟は 1 つのかたまり（b と「A 以外」は c が無いと見分けられないので矛盾にしない）",
        "screen": col(text("a", "A", visible="${state.tab == 'a'}"), text("b", "B", visible="${state.tab == 'b'}"),
                      text("notA", "A 以外", visible="${state.tab != 'a'}"),
                      button("toA", [{"type": "setState", "path": "tab", "value": "a"}]),
                      button("toB", [{"type": "setState", "path": "tab", "value": "b"}]), state={"tab": "a"}),
        "expect": {"findings": [], "states": 2, "truncated": False},
    },
    {
        "name": "見出しと本文が同じ値で一緒に出て「もっと見る」と入れ替わるのは矛盾にしない",
        "screen": col(text("head", "見出し", visible="${state.expanded}"), text("body", "本文", visible="${state.expanded}"),
                      button("more", [{"type": "setState", "path": "expanded", "value": True}], visible="${!state.expanded}"),
                      button("close", [{"type": "setState", "path": "expanded", "value": False}], visible="${state.expanded}"),
                      state={"expanded": False}),
        "expect": {"findings": [], "states": 2, "truncated": False},
    },
    {
        "name": "読み込み中は行き止まりにしない。失敗の中に押せるものが無ければ行き止まり",
        "screen": col(button("buy", [{"type": "toast", "message": "x"}], visible="${data.list.status == 'success'}"),
                      text("wait", "読み込み中", visible="${data.list.status == 'loading'}"),
                      data={"list": {"request": {"endpoint": "list"}}}),
        "given": {"data": {"list": data_state("success", [1])}},
        "expect": {"findings": [
            {"kind": "deadEnd", "code": "", "location": "body", "steps": [step(None, "data.list", "data", (), {**FAILED, "value": [1]})],
             "test": {"given": {"data": {"list": data_state("success", [1])}},
                      "steps": [{"data": {"list": {**FAILED, "value": [1]}}}, end({})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "メニューだけを持つノードも押せるものに数える（行き止まりにしない）",
        "screen": col(button("start", [{"type": "setState", "path": "done", "value": True}], visible="${!state.done}"),
                      {"type": "button", "id": "more", "props": {"title": "…"}, "visible": "${state.done}",
                       "menu": [{"label": "削除", "onTap": [{"type": "toast", "message": "x"}]}]}, state={"done": False}),
        "expect": {"findings": [], "states": 2, "truncated": False},
    },
    {
        "name": "env・成功の見本の無いデータソースで出し分けるノードは、一度も押せなくても確かめられないので出さない",
        "screen": col(button("web", [{"type": "toast", "message": "x"}], visible="${env.platform == 'web'}"),
                      button("item", [{"type": "toast", "message": "x"}], visible="${data.list.status == 'success'}"),
                      data={"list": {"request": {"endpoint": "list"}}}),
        "given": {"env": {"platform": "ios"}},
        "expect": {"findings": [], "states": 3, "truncated": False},
    },
    {
        "name": "打ち切ったときは、どの状態でも押せなかったノードを出さない",
        "screen": col(button("plus", [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]),
                      button("never", [{"type": "toast", "message": "x"}], visible="${state.n < 0}"), state={"n": 0}),
        "limits": {"maxDepth": 2},
        "expect": {"findings": [], "states": 3, "truncated": True},
    },
]

# 見本の画面で出た誤検出を直したもの（#1085 段 4）。
cases += [
    {
        "name": "env の 1 段目のキー（アプリ・端末が入れる）と、scrollState の名前の state（描くまで無い）は無くても数えない",
        "screen": col(text("t", "${env.route.city}"),
                      {"type": "scroll", "props": {"scrollState": "feed"}, "children": [
                          text("bar", "上へ", visible="${state.feed.direction != 'down'}")]}),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "env の 2 段目より奥の無いキーは数える",
        "screen": col(text("t", "${env.route.city}")),
        "given": {"env": {"route": {}}},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "env.route.city", "location": "body.children.0.props.text", "steps": [], "test": {"given": {"env": {"route": {}}}, "steps": [end({})]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "真偽の定数と比べる側（state.liked[item.id] == true）の無いキーは数えない",
        "screen": col(text("a", "いいね済み", visible="${state.liked['p1'] == true}"),
                      text("b", "${state.liked['p2'] != false ? 'x' : 'y'}"), state={"liked": {}}),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "大小の比較・関数で出し分ける兄弟（件数で増える札など）は、重なって出るのが当たり前なので組にしない",
        "screen": col(text("a", "1 件以上", visible="${state.n > 0}"), text("b", "2 件以上", visible="${state.n > 1}"),
                      text("c", "0 件", visible="${state.n == 0}"),
                      button("one", [{"type": "setState", "path": "n", "value": 1}]),
                      button("two", [{"type": "setState", "path": "n", "value": 2}]), state={"n": 0}),
        "expect": {"findings": [], "states": 3, "truncated": False},
    },
    {
        "name": "比べた文字の候補は 8 つまで（9 つ目の L9 は入れない。初めの空 + テスト・❤️・L1〜L8 の 11 状態）",
        "screen": col({"type": "textField", "id": "q", "props": {"bind": "q"}},
                      *[text(f"t{i}", f"L{i}", visible="${state.q == 'L%d'}" % i) for i in range(1, 10)], state={"q": ""}),
        "expect": {"findings": [], "states": 11, "truncated": False},
    },
    {
        "name": "比べた文字は 1 回の評価の中で UTF-16 の順に足す（後のノードの A が、先のノードの B1〜B8 より先に入り、B8 があふれる）",
        "screen": col({"type": "textField", "id": "q", "props": {"bind": "q"}},
                      text("b", "${" + " || ".join(f"state.q == 'B{i}'" for i in range(1, 9)) + " ? 'b' : ''}"),
                      text("hit", "${state.nope.x}", visible="${state.q == 'A'}"), state={"q": ""}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.nope", "location": "body.children.2.props.text",
             "steps": [step("q", "body.children.0", "input", value="A")],
             "test": {"steps": [{"input": {"id": "q", "value": "A"}}, end({"q": "A"})]}},
        ], "states": 11, "truncated": False},
    },
    {
        "name": "比べた文字の候補はコードポイントで 200 文字まで（絵文字 200 個は入れ、201 個は入れない）",
        "screen": col({"type": "textField", "id": "q", "props": {"bind": "q"}},
                      text("a", "200", visible="${state.q == '" + "😀" * 200 + "'}"),
                      text("b", "201", visible="${state.q == '" + "😀" * 201 + "'}"), state={"q": ""}),
        "expect": {"findings": [], "states": 4, "truncated": False},
    },
    {
        "name": "画面の式が文字の定数と比べたら、その文字も入力の候補にする（クーポンの番号を入れて使う）",
        "screen": col({"type": "textField", "id": "code", "props": {"bind": "code"}},
                      button("use", [{"type": "if", "condition": "${trim(state.code ?? '') == 'OK1'}",
                                      "then": [{"type": "setState", "path": "applied", "value": True}]}]),
                      button("undo", [{"type": "setState", "path": "applied", "value": False}], visible="${state.applied}"),
                      state={"code": "", "applied": False}),
        "expect": {"findings": [], "states": 8, "truncated": False},
    },
    {
        "name": "文字の入力から書いた state で出し分けるノードは、一度も出なくても neverOperable にしない",
        "screen": col({"type": "textField", "id": "q", "props": {"bind": "q"},
                       "onSubmit": [{"type": "setState", "path": "long", "value": "${length(state.q) > 5}"}]},
                      button("clear", [{"type": "setState", "path": "q", "value": ""}], visible="${state.long}"),
                      state={"q": "", "long": None}),
        "expect": {"findings": [], "states": 6, "truncated": False},
    },
    {
        "name": "async の中は今の data.<source> で描くスロット（14.2 節）だけを見る。読み込む前は loading、失敗して値が無ければ error、値があれば content（ノードの data の source は決めない）。成功の値の候補が無いデータソースの content の中は neverOperable にしない",
        "screen": col({"type": "async", "source": "d", "loading": text("l", "読み込み中"),
                       "error": text("e", "${data.d.error.nope}"), "content": text("c", "${state.nokey}")},
                      {"type": "column", "data": {"n": {"request": {"endpoint": "n"}}}, "children": [
                          {"type": "async", "source": "n", "content": text("nc", "${state.nodeData}")}]},
                      {"type": "async", "source": "u", "content": button("buy", [{"type": "setState", "path": "bought", "value": True}])},
                      data={"d": {"request": {"endpoint": "d"}}, "u": {"request": {"endpoint": "u"}}}),
        "responses": {"d": [{"x": 1}]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.nodeData", "location": "body.children.1.children.0.content.props.text",
             "steps": [], "test": {"steps": [end({})]}},
            {"kind": "undefinedRead", "code": "state.nokey", "location": "body.children.0.content.props.text",
             "steps": [step(None, "data.d", "data", value=data_state("success", {"x": 1}))],
             "test": {"steps": [{"data": {"d": data_state("success", {"x": 1})}}, end({})]}},
            {"kind": "undefinedRead", "code": "data.d.error.nope", "location": "body.children.0.error.props.text",
             "steps": [step(None, "data.d", "data", value=FAILED)],
             "test": {"steps": [{"data": {"d": FAILED}}, end({})]}},
        ], "states": 18, "truncated": False},
    },
    {
        "name": "panel の中身は bind が true の間だけ出ている（13 節、#1534）。閉じた panel の中は評価せず押さない。開く手が無い panel の中は neverOperable",
        "screen": col(button("open", [{"type": "setState", "path": "open", "value": True}]),
                      {"type": "panel", "props": {"bind": "open"}, "children": [
                          button("inside", [{"type": "setState", "path": "sent", "value": True}]),
                          text("t", "${state.nokey}")]},
                      {"type": "panel", "props": {"bind": "never"}, "children": [
                          button("locked", [{"type": "setState", "path": "x", "value": True}])]},
                      state={"open": False, "never": False, "sent": False, "x": False}),
        "expect": {"findings": [
            {"kind": "neverOperable", "code": "locked", "location": "body.children.2.children.0", "steps": [], "test": None},
            {"kind": "undefinedRead", "code": "state.nokey", "location": "body.children.1.children.1.props.text",
             "steps": [step("open", "body.children.0")],
             "test": {"steps": [{"tap": "open"}, end({"open": True, "never": False, "sent": False, "x": False})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "panel の bind の先が true でない値（数の 1）なら閉じている。bind を部品の args で渡す panel は、args を足したスコープで評価して開く。bind が式の panel の中は neverOperable にしない",
        "screen": col({"type": "panel", "props": {"bind": "one"}, "children": [
                          button("numberClosed", [{"type": "setState", "path": "y", "value": True}])]},
                      button("openMenu", [{"type": "setState", "path": "menuOpen", "value": True}]),
                      {"type": "@component/drawer", "id": "drawer", "args": {"flag": "menuOpen"}},
                      {"type": "@component/drawer", "id": "drawer2", "args": {"flag": "neverOpen"}},
                      state={"one": 1, "y": False, "menuOpen": False, "neverOpen": False},
                      components={"drawer": {"args": {"flag": ""}, "body": {"type": "panel", "props": {"bind": "${args.flag}"}, "children": [
                          button("inner", [{"type": "setState", "path": "y", "value": True}])]}}}),
        "expect": {"findings": [
            {"kind": "neverOperable", "code": "numberClosed", "location": "body.children.0.children.0", "steps": [], "test": None},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "ナビゲーションのバーのボタンと検索欄もたどる（手順はバーのボタンの id と場所。テストの書式では書けないので test は null）",
        "screen": col(text("r", "${state.result.n}", visible="${state.done}"),
                      navigation={"actions": [{"id": "save", "label": "保存", "onTap": [{"type": "setState", "path": "done", "value": True}]}],
                                  "search": {"bind": "q", "onSubmit": [{"type": "setState", "path": "submitted", "value": "${state.q}"}]}},
                      state={"done": False, "q": ""}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.result", "location": "body.children.0.props.text",
             "steps": [step("save", "navigation.actions.0")], "test": None},
        ], "states": 24, "truncated": False},
    },
    {
        "name": "値の候補を作れない入力（範囲の slider・calendar、min・max の無い datePicker、選択肢の無い picker、bind が読めないパスの toggle）は notExplored に場所と訳を出す（見つけたものには数えない）。候補を作れた calendar は出さない",
        "screen": col({"type": "slider", "id": "price", "props": {"bind": "price", "min": 0, "max": 100, "range": True}},
                      {"type": "calendar", "id": "stay", "props": {"bind": "stay", "range": True, "min": "2026-01-01"}},
                      {"type": "datePicker", "id": "birth", "props": {"bind": "birth"}},
                      {"type": "picker", "id": "size", "props": {"bind": "size", "options": []}},
                      {"type": "toggle", "id": "agree", "props": {"bind": "${'a..b'}", "label": "同意する"}},
                      {"type": "calendar", "id": "day", "props": {"bind": "day", "min": "2026-01-05"}},
                      state={"price": [0, 100], "stay": None, "birth": None, "size": None, "day": None}),
        "expect": {"findings": [], "states": 2, "truncated": False, "notExplored": [
            {"node": "price", "location": "body.children.0", "reason": "range"},
            {"node": "stay", "location": "body.children.1", "reason": "range"},
            {"node": "birth", "location": "body.children.2", "reason": "noValues"},
            {"node": "size", "location": "body.children.3", "reason": "noValues"},
            {"node": "agree", "location": "body.children.4", "reason": "noBind"},
        ]},
    },
]
