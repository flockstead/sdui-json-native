# 画面の状態をたどる検査（docs/spec/screen-explore.md）の表を書き出す。
# 使い方: python3 schema/tools/gen_screen_explore.py schema/samples/screen-explore/basic.json
import sys

from gen_screen_explore_more import cases as more_cases
from gen_screen_explore_parts import FAILED, button, col, data_state, end, set_state, step, test_name, text
from gen_screen_explore_stuck import cases as stuck_cases
from table_rows import write_table

# ページ送りのあるデータソースの 1 ページ目（項目 2 つ、hasMore のパスが無いので続きがある）。
PAGE1 = {"status": "success", "value": {"items": ["1", "2"]}, "error": None, "loadingMore": False, "hasMore": True, "moreError": None}

def DECK(bind, left=None, right=None):
    node = {"type": "swipeCards", "id": "deck", "props": {"items": "${state.cards}"}, "template": text("card", "${item.n}")}
    if bind is not None:
        node["props"]["bind"] = bind
    if left is not None:
        node["onSwipeLeft"] = left
    if right is not None:
        node["onSwipeRight"] = right
    return node

def NESTED_ROWS(groups):
    return col({"type": "list", "id": "outer", "props": {"items": "${state.groups}"},
                "template": {"type": "list", "props": {"items": "${item.xs}", "axis": "${item.dir}"},
                             "template": {"type": "@component/rowc", "id": "crow", "args": {"t": "${item.n}"},
                                          "swipeActions": {"trailing": [{"label": "x", "onTap": [
                                              {"type": "setState", "path": "got", "value": "${item}"}]}]}}}},
               text("who", "${state.got.name}"), state={"groups": groups, "got": None},
               components={"rowc": {"args": {"t": ""}, "body": text("rt", "${args.t}")}})

cases = [
    {
        "name": "行き止まりも読み違いも無い画面: 2 つの状態を行き来して終わる（打ち切らない）",
        "screen": col(text("label", "${state.on ? 'オン' : 'オフ'}"),
                      button("flip", [{"type": "setState", "path": "on", "value": "${!state.on}"}]), state={"on": False}),
        "expect": {"findings": [], "states": 2, "truncated": False},
    },
    {
        "name": "押した後にだけ無いキーを読む: 一番短い手順と、そのままのテストを出す（null の中を読むのは数えない）",
        "screen": col(button("login", [{"type": "setState", "path": "user", "value": {}}]),
                      text("name", "ようこそ ${state.user.name} さん"), state={"user": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.user.name", "location": "body.children.1.props.text",
             "steps": [step("login", "body.children.0")],
             "test": {"steps": [{"tap": "login"}, end({"user": {}})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "型の合わない演算は初めの状態から出す（数 + 文字、数 == 文字）",
        "screen": col(text("total", "${state.qty + '点'}"), text("one", "${state.qty == '1' ? '1 点' : ''}"), state={"qty": 1}),
        "expect": {"findings": [
            {"kind": "typeMismatch", "code": "+", "location": "body.children.0.props.text", "steps": [], "test": {"steps": [end({"qty": 1})]}},
            {"kind": "typeMismatch", "code": "==", "location": "body.children.1.props.text", "steps": [], "test": {"steps": [end({"qty": 1})]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "アプリのアクションの失敗の枝もたどる。テストは given.actions に失敗の返事を書く",
        "screen": col(button("save", [{"type": "custom", "name": "save",
                                        "onSuccess": [{"type": "setState", "path": "saved", "value": True}],
                                        "onFailure": [{"type": "setState", "path": "error", "value": {}}]}]),
                      text("error", "${state.error.message}", visible="${state.error != null}"),
                      state={"saved": False, "error": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.error.message", "location": "body.children.1.props.text",
             "steps": [step("save", "body.children.0", outcomes=["failure"])],
             "test": {"given": {"actions": {"custom:save": {"failed": "explore"}}}, "steps": [{"tap": "save"}, end({"saved": False, "error": {}})]}},
        ], "states": 4, "truncated": False},
    },
    {
        "name": "無いことを確かめる書き方（??・! ・== null・&&・? : の条件・visible に名前 1 つ）は数えない",
        "screen": col(text("a", "${state.user.name ?? 'ゲスト'}"),
                      text("b", "${!state.user.vip ? '一般' : 'VIP'}"),
                      text("c", "${state.user.coupon == null ? 'なし' : 'あり'}"),
                      text("d", "${state.user.points && state.user.points > 0 ? 'ポイントあり' : ''}"),
                      text("e", "セール", visible="${state.promo}"),
                      state={"user": {}}),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "隠れたノード・disabled のノードは押さない（disabled を定数の true で書いたノードは、わざと押せなくしたので neverOperable にしない）",
        "screen": col(button("hidden", [{"type": "setState", "path": "x", "value": {}}], visible="${false}"),
                      button("off", [{"type": "setState", "path": "x", "value": {}}], props={"disabled": True}),
                      button("lock", [{"type": "setState", "path": "x", "value": {}}], props={"disabled": "${!state.open}"}),
                      text("x", "${state.x.y}"), state={"x": None, "open": False}),
        "expect": {"findings": [
            {"kind": "neverOperable", "code": "hidden", "location": "body.children.0", "steps": [], "test": None},
            {"kind": "neverOperable", "code": "lock", "location": "body.children.2", "steps": [], "test": None},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "alert はボタンごと・閉じるに分ける。2 つ目のボタンで無いキーを読む",
        "screen": col(button("ask", [{"type": "alert", "title": "消しますか", "buttons": [
                          {"label": "やめる", "role": "cancel"},
                          {"label": "消す", "role": "destructive", "onTap": [{"type": "setState", "path": "done", "value": {}}]}]}]),
                      text("done", "${state.done.at}"), state={"done": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.done.at", "location": "body.children.1.props.text",
             "steps": [step("ask", "body.children.0", outcomes=["button:1"])],
             "test": {"given": {"actions": {"alert": {"handled": 1}}}, "steps": [{"tap": "ask"}, end({"done": {}})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "request の失敗の枝。テストは given.fetch に順に書く。報告（評価の失敗）は issue として出す",
        "screen": col(button("load", [{"type": "request", "request": {"path": "/a"},
                                        "onSuccess": [{"type": "setState", "path": "n", "value": 1}],
                                        "onFailure": [{"type": "setState", "path": "msg", "value": "${nosuch(1)}"}]}]),
                      state={"n": 0, "msg": None}),
        "expect": {"findings": [
            {"kind": "issue", "code": "unknownFunction", "location": "body.children.0.onTap.0.onFailure.0.value",
             "steps": [step("load", "body.children.0", outcomes=["failure"])],
             "test": {"given": {"fetch": [{"fail": "explore"}]}, "steps": [{"tap": "load"}, end({"n": 0, "msg": None}, [])]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "request の成功の値は、requests の当たる見本のそれぞれ（書いた順、同じ値は 1 つ）。手順の返事は success:番号、テストは given.fetch の ok に値を書く",
        "screen": col(button("send", [{"type": "request", "request": {"endpoint": "x.create", "body": {"a": 1}},
                                        "onSuccess": [{"type": "setState", "path": "receipt", "value": "${result.receiptId}"}]}],
                             visible="${state.receipt == null}"),
                      text("number", "${state.receipt == 'RT-2' ? nosuch(1) : state.receipt}", visible="${state.receipt != null}"),
                      button("again", [{"type": "setState", "path": "receipt", "value": None}], visible="${state.receipt != null}"),
                      state={"receipt": None}),
        "requests": [{"match": {"endpoint": "x.create"}, "sample": {"receiptId": "RT-1"}},
                     {"match": {"endpoint": "other"}, "sample": {"receiptId": "no"}},
                     {"match": {"endpoint": "x.create", "body": {"a": 2}}, "sample": {"receiptId": "no"}},
                     {"match": {"endpoint": "x.create"}, "sample": {"receiptId": "RT-1"}},
                     {"match": {"endpoint": "x.create", "body": {"a": 1}}, "sample": {"receiptId": "RT-2"}}],
        "expect": {"findings": [
            {"kind": "issue", "code": "unknownFunction", "location": "body.children.1.props.text",
             "steps": [step("send", "body.children.0", outcomes=["success:1"])],
             "test": {"given": {"fetch": [{"ok": {"receiptId": "RT-2"}}]}, "steps": [{"tap": "send"}, end({"receipt": "RT-2"})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "request の失敗の候補は、requests の当たる行の errors（契約の失敗の見本）のそれぞれ。手順の返事は failure:番号、テストは given.fetch の fail に message、data があれば data も書く",
        "screen": col(button("save", [{"type": "request", "request": {"endpoint": "addr.save"},
                                        "onFailure": [{"type": "setState", "path": "err", "value": "${result.error.data.fields.street ?? result.error.message}"}]}]),
                      text("err", "${state.err == '番地がありません' ? nosuch(1) : state.err}", visible="${state.err != null}"),
                      state={"err": None}),
        "requests": [{"match": {"endpoint": "addr.save"}, "sample": {"ok": True},
                      "errors": [{"message": "通信できません"},
                                 {"message": "入力に誤り", "data": {"fields": {"street": "番地がありません"}}},
                                 {"message": "通信できません", "data": None},
                                 {"bad": 1}]},
                     {"match": {"endpoint": "other"}, "sample": None, "errors": [{"message": "no"}]}],
        "expect": {"findings": [
            {"kind": "issue", "code": "unknownFunction", "location": "body.children.1.props.text",
             "steps": [step("save", "body.children.0", outcomes=["failure:1"])],
             "test": {"given": {"fetch": [{"fail": "入力に誤り", "data": {"fields": {"street": "番地がありません"}}}]},
                      "steps": [{"tap": "save"}, end({"err": "番地がありません"})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "データソースの失敗の候補も、request が当たる行の errors（無ければ data が null の決まった失敗）",
        "screen": col(text("reason", "${data.addr.error.data.reason == 'closed' ? nosuch(1) : 'ok'}", visible="${data.addr.status == 'error'}"),
                      data={"addr": {"request": {"endpoint": "addr"}}}),
        "requests": [{"match": {"endpoint": "addr"}, "sample": {"zip": "1000001"},
                      "errors": [{"message": "閉店", "data": {"reason": "closed"}}]}],
        "expect": {"findings": [
            {"kind": "issue", "code": "unknownFunction", "location": "body.children.0.props.text",
             "steps": [step(None, "data.addr", "data", value=data_state("error", None, {"message": "閉店", "data": {"reason": "closed"}}))],
             "test": {"steps": [{"data": {"addr": data_state("error", None, {"message": "閉店", "data": {"reason": "closed"}})}}, end({})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "状態が増え続ける画面は手数の上限で打ち切り、打ち切ったと出す",
        "screen": col(button("plus", [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]), state={"n": 0}),
        "limits": {"maxDepth": 3},
        "expect": {"findings": [], "states": 4, "truncated": True},
    },
    {
        "name": "状態が増え続ける画面を状態の数の上限で打ち切る",
        "screen": col(button("plus", [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]), state={"n": 0}),
        "limits": {"maxStates": 2},
        "expect": {"findings": [], "states": 2, "truncated": True},
    },
    {
        "name": "id の無いノードを押す手順はテストに書けない（test は null）。given の state から始める",
        "screen": col({"type": "button", "props": {"title": "押す"}, "onTap": [{"type": "setState", "path": "a", "value": {}}]},
                      text("a", "${state.a.b}"), state={"a": None}),
        "given": {"state": {"a": None}},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.a.b", "location": "body.children.1.props.text",
             "steps": [step(None, "body.children.0")], "test": None},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "同じ部品を 2 回使う画面: 中のノードを押す手順は、使う側の id を / でつないだ名前でテストに書く",
        "screen": col({"type": "@component/card", "id": "card-a"}, {"type": "@component/card", "id": "card-b"},
                      text("who", "${state.picked.name}"), state={"picked": None},
                      components={"card": {"body": {"type": "column", "children": [
                          button("pick", [{"type": "setState", "path": "picked", "value": {}}])]}}}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.picked.name", "location": "body.children.2.props.text",
             "steps": [step("pick", "body.children.0.children.0")],
             "test": {"steps": [{"tap": "card-a/pick"}, end({"picked": {}})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "日本語・絵文字のキー（添字で読む）。無いキーのパスはそのまま出す",
        "screen": col(button("カート", [{"type": "setState", "path": "かご", "value": {"🛒": 1}}]),
                      text("数", "${state['かご']['商品']}"), state={"かご": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.かご.商品", "location": "body.children.1.props.text",
             "steps": [step("カート", "body.children.0")], "test": {"steps": [{"tap": "カート"}, end({"かご": {"🛒": 1}})]}},
        ], "states": 2, "truncated": False},
    },
]

def limit_case(name, screen, limits, states, truncated):
    return {"name": name, "screen": screen, "limits": limits, "expect": {"findings": [], "states": states, "truncated": truncated}}

TOGGLE = col(text("label", "${state.on ? 'オン' : 'オフ'}"),
                      button("flip", [{"type": "setState", "path": "on", "value": "${!state.on}"}]), state={"on": False})
ALERT3 = col(button("pick", [{"type": "alert", "title": "選ぶ", "buttons": [
                {"label": "1", "onTap": [{"type": "setState", "path": "a", "value": 1}]},
                {"label": "2", "onTap": [{"type": "setState", "path": "a", "value": 2}]}]}]), state={"a": 0})

cases += [
    limit_case("maxStates 1（cap-1）: 初めの状態だけで打ち切る", TOGGLE, {"maxStates": 1}, 1, True),
    limit_case("maxStates 2（cap）: 状態の総数ちょうどなら打ち切らない", TOGGLE, {"maxStates": 2}, 2, False),
    limit_case("maxStates 3（cap+1）", TOGGLE, {"maxStates": 3}, 2, False),
    limit_case("maxDepth 0: 手を走らせて新しい状態が出たので打ち切ったと出す（状態は初めの 1 つ）", TOGGLE, {"maxDepth": 0}, 1, True),
    limit_case("maxDepth 1: 上限の状態の手が見た状態に戻るだけなら打ち切らない", TOGGLE, {"maxDepth": 1}, 2, False),
    limit_case("maxRuns 2（cap-1）: 返事の枝 3 本（ボタン 2 つと閉じる）のうち 2 本で止め、打ち切ったと出す", ALERT3, {"maxRuns": 2}, 3, True),
    limit_case("maxRuns 3（cap）: 枝の数ちょうど", ALERT3, {"maxRuns": 3}, 3, False),
    limit_case("maxRuns 4（cap+1）", ALERT3, {"maxRuns": 4}, 3, False),
    {
        "name": "visible の式がパス 1 つだけなら、途中のキーが無くても・添字で書いても数えない",
        "screen": col(text("a", "A", visible="${state.user.promo}"), text("b", "B", visible="${state['promo']}"), state={}),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "単項の - と < の型の食い違い。数の添字は [0]、式の添字は […] でパスに残す",
        "screen": col(text("neg", "${-state.name}"), text("lt", "${state.qty < '3' ? '少ない' : ''}"),
                      text("first", "${state.list[0].name}"), text("pick", "${state.m[state.k]}"),
                      state={"name": "a", "qty": 1, "list": [{}], "m": {}, "k": "x"}),
        "expect": {"findings": [
            {"kind": "typeMismatch", "code": "-", "location": "body.children.0.props.text", "steps": [],
             "test": {"steps": [end({"name": "a", "qty": 1, "list": [{}], "m": {}, "k": "x"})]}},
            {"kind": "typeMismatch", "code": "<", "location": "body.children.1.props.text", "steps": [],
             "test": {"steps": [end({"name": "a", "qty": 1, "list": [{}], "m": {}, "k": "x"})]}},
            {"kind": "undefinedRead", "code": "state.list[0].name", "location": "body.children.2.props.text", "steps": [],
             "test": {"steps": [end({"name": "a", "qty": 1, "list": [{}], "m": {}, "k": "x"})]}},
            {"kind": "undefinedRead", "code": "state.m[…]", "location": "body.children.3.props.text", "steps": [],
             "test": {"steps": [end({"name": "a", "qty": 1, "list": [{}], "m": {}, "k": "x"})]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "同じアクションへの返事が手順の中で変わる（成功の後に失敗）とテストに書けない（test は null）",
        "screen": col(button("save", [{"type": "custom", "name": "save",
                                        "onSuccess": [{"type": "setState", "path": "s", "value": 1}],
                                        "onFailure": [{"type": "setState", "path": "f", "value": {}}]}]),
                      text("f", "${state.f.x}", visible="${state.s == 1}"), state={"s": 0, "f": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.f.x", "location": "body.children.1.props.text",
             "steps": [step("save", "body.children.0", outcomes=["success"]), step("save", "body.children.0", outcomes=["failure"])],
             "test": None},
        ], "states": 4, "truncated": False},
    },
    {
        "name": "同じ id が 2 つあるノードを押す手順はテストに書けない",
        "screen": col(button("dup", [{"type": "setState", "path": "a", "value": {}}]),
                      button("dup", [{"type": "toast", "message": "トースト"}]),
                      text("a", "${state.a.b}"), state={"a": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.a.b", "location": "body.children.2.props.text",
             "steps": [step("dup", "body.children.0")], "test": None},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "文字・数・真偽のメンバを読む（中を持たないので null）。null のメンバ・?? の左は知らせない",
        "screen": col(button("fail", [{"type": "setState", "path": "err", "value": "在庫なし 📦"}]),
                      text("reason", "${state.err.text}"), text("count", "${state.n.value}"),
                      text("flag", "${state['on']['x']}"), text("safe", "${state.err.text ?? ''}"),
                      text("none", "${state.nothing.text}"),
                      state={"err": None, "n": 3, "on": True, "nothing": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.n.value", "location": "body.children.2.props.text", "steps": [],
             "test": {"steps": [end({"err": None, "n": 3, "on": True, "nothing": None})]}},
            {"kind": "undefinedRead", "code": "state.on.x", "location": "body.children.3.props.text", "steps": [],
             "test": {"steps": [end({"err": None, "n": 3, "on": True, "nothing": None})]}},
            {"kind": "undefinedRead", "code": "state.err.text", "location": "body.children.1.props.text",
             "steps": [step("fail", "body.children.0")],
             "test": {"steps": [{"tap": "fail"}, end({"err": "在庫なし 📦", "n": 3, "on": True, "nothing": None})]}},
        ], "states": 2, "truncated": False},
    },
]

# 段 2: 入力の値の候補とデータソースの応答。
PRODUCTS = {"products": {"request": {"endpoint": "shop.products"}}}
cases += [
    {
        "name": "toggle は true / false を入れる。onChange が走り、テストは input の手順になる",
        "screen": col({"type": "toggle", "id": "gift", "props": {"bind": "gift", "label": "ギフト"},
                       "onChange": [{"type": "setState", "path": "wrap", "value": {}}]},
                      text("wrap", "${state.wrap.color}", visible="${state.gift}"), state={"gift": False, "wrap": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.wrap.color", "location": "body.children.1.props.text",
             "steps": [step("gift", "body.children.0", "input", value=True)],
             "test": {"steps": [{"input": {"id": "gift", "value": True}}, end({"gift": True, "wrap": {}})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "textField は空・日本語・絵文字と上限ちょうどの文字。maxLength を超える候補（テスト＝3 文字）と、今の表示と同じ文字（null の欄の空）は入れない",
        "screen": col({"type": "textField", "id": "q", "props": {"bind": "q", "maxLength": 2}},
                      text("n", "${state.q + 1}"), state={"q": None}),
        "expect": {"findings": [
            {"kind": "typeMismatch", "code": "+", "location": "body.children.1.props.text",
             "steps": [step("q", "body.children.0", "input", value="❤️")],
             "test": {"steps": [{"input": {"id": "q", "value": "❤️"}}, end({"q": "❤️"})]}},
        ], "states": 4, "truncated": False},
    },
    {
        "name": "picker は選択肢の値を入れる（数と文字の == の食い違い）",
        "screen": col({"type": "picker", "id": "size", "props": {"bind": "size", "options": [
                          {"value": "s", "label": "S"}, {"value": "m", "label": "M"}]}},
                      text("hint", "${state.size == 1 ? '小さめ' : ''}"), state={"size": None}),
        "expect": {"findings": [
            {"kind": "typeMismatch", "code": "==", "location": "body.children.1.props.text",
             "steps": [step("size", "body.children.0", "input", value="s")],
             "test": {"steps": [{"input": {"id": "size", "value": "s"}}, end({"size": "s"})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "slider は最小・最大を入れる（今の値と同じ候補は入れない）",
        "screen": col({"type": "slider", "id": "v", "props": {"bind": "v", "min": 0, "max": 10}}, state={"v": 0}),
        "expect": {"findings": [], "states": 2, "truncated": False},
    },
    {
        "name": "データソースは読み込み中・失敗・見本の成功と、配列の見本なら 0 件を届ける（読み込み中・失敗は前の値を残す）。項目の中は 1 件目で評価する",
        "screen": col({"type": "list", "id": "list", "props": {"items": "${data.products.value}"},
                       "template": text("price", "${item.price}円")},
                      text("err", "${data.products.error.code}", visible="${data.products.status == 'error'}"),
                      data=PRODUCTS),
        "responses": {"products": [[{"name": "シャツ"}]]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "item.price", "location": "body.children.0.template.props.text",
             "steps": [step(None, "data.products", "data", value=data_state("success", [{"name": "シャツ"}]))],
             "test": {"steps": [{"data": {"products": data_state("success", [{"name": "シャツ"}])}}, end({})]}},
            {"kind": "undefinedRead", "code": "data.products.error.code", "location": "body.children.1.props.text",
             "steps": [step(None, "data.products", "data", value=FAILED)],
             "test": {"steps": [{"data": {"products": FAILED}}, end({})]}},
        ], "states": 9, "truncated": False},
    },
    {
        "name": "given.data に書いた成功の値も応答の候補にする（見本が無いデータソース）",
        "screen": col(text("name", "${data.user.value.name ?? 'ゲスト'}"), text("rank", "${data.user.value.rank + 1}"),
                      data={"user": {"request": {"endpoint": "user"}}}),
        "given": {"data": {"user": data_state("success", {"name": "花子", "rank": "gold"})}},
        "expect": {"findings": [
            {"kind": "typeMismatch", "code": "+", "location": "body.children.1.props.text", "steps": [],
             "test": {"given": {"data": {"user": data_state("success", {"name": "花子", "rank": "gold"})}}, "steps": [end({})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "項目の中のノードを押す手順は、1 件目の番号を付けた id でテストに書く",
        "screen": col({"type": "list", "id": "list", "props": {"items": "${state.rows}"},
                       "template": button("row", [{"type": "setState", "path": "picked", "value": {}}])},
                      text("picked", "${state.picked.name}"), state={"rows": [1, 2], "picked": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.picked.name", "location": "body.children.1.props.text",
             "steps": [step("row", "body.children.0.template")],
             "test": {"steps": [{"tap": "row[0]"}, end({"rows": [1, 2], "picked": {}})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "入れ子の項目の中のノードは、段の数だけ [0] を付ける",
        "screen": col({"type": "list", "id": "outer", "props": {"items": "${state.groups}"},
                       "template": {"type": "list", "props": {"items": "${item}"},
                                    "template": button("cell", [{"type": "setState", "path": "picked", "value": {}}])}},
                      text("who", "${state.picked.name}"), state={"groups": [[1]], "picked": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.picked.name", "location": "body.children.1.props.text",
             "steps": [step("cell", "body.children.0.template.template")],
             "test": {"steps": [{"tap": "cell[0][0]"}, end({"groups": [[1]], "picked": {}})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "番号を付けた名前が別のノードの id と重なれば、テストに書けない（test は null）",
        "screen": col({"type": "list", "id": "list", "props": {"items": "${state.rows}"},
                       "template": button("row", [{"type": "setState", "path": "picked", "value": {}}])},
                      text("row[0]", "${state.picked.name}"), state={"rows": [1], "picked": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.picked.name", "location": "body.children.1.props.text",
             "steps": [step("row", "body.children.0.template")], "test": None},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "描画で走らないイベントは手にしない（scroll の onTap、改行する入力欄の onSubmit）。押せるものにも数えない（出ない scroll の onTap は neverOperable でなく、scroll だけが残れば deadEnd）",
        "screen": col(button("go", [{"type": "setState", "path": "done", "value": True}], visible="${!state.done}"),
                      {"type": "scroll", "id": "area", "children": [], "onTap": [{"type": "setState", "path": "bad", "value": {}}]},
                      {"type": "scroll", "id": "gone", "visible": "${state.done == null}", "children": [], "onTap": [{"type": "back"}]},
                      text("name", "${state.bad.name}"), state={"done": False, "bad": None}),
        "expect": {"findings": [
            {"kind": "deadEnd", "code": "", "location": "body", "steps": [step("go", "body.children.0")],
             "test": {"steps": [{"tap": "go"}, end({"done": True, "bad": None})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "menu の項目を選ぶ手をたどり、テストでは menu の手順に書く",
        "screen": col({"type": "button", "id": "more", "props": {"title": "その他"}, "menu": [
                          {"label": "編集", "onTap": [{"type": "setState", "path": "mode", "value": "edit"}]},
                          {"label": "選ぶ", "onTap": [{"type": "setState", "path": "picked", "value": {}}]}]},
                      text("who", "${state.picked.name}"), state={"picked": None, "mode": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.picked.name", "location": "body.children.1.props.text",
             "steps": [step("more", "body.children.0", "menu.1.onTap")],
             "test": {"steps": [{"menu": {"id": "more", "item": 1}}, end({"picked": {}, "mode": None})]}},
        ], "states": 4, "truncated": False},
    },
    {
        "name": "縦の list の行の swipeActions を押す手をたどる（disabled の行も払える。横の list は払えない）。テストでは swipeAction の手順に書く",
        "screen": col({"type": "list", "id": "list", "props": {"items": "${state.rows}"},
                       "template": {"type": "button", "id": "line", "props": {"title": "${item.t}", "disabled": True},
                                    "swipeActions": {
                                        "leading": [{"label": "既読", "onTap": [{"type": "setState", "path": "read", "value": "${index}"}]}],
                                        "trailing": [{"label": "削除", "onTap": [{"type": "setState", "path": "removed", "value": "${item}"}]}]}}},
                      {"type": "list", "props": {"items": "${state.rows}", "axis": "horizontal"},
                       "template": {"type": "text", "id": "h", "props": {"text": "${item.t}"},
                                    "swipeActions": {"trailing": [{"label": "x", "onTap": [{"type": "setState", "path": "bad", "value": True}]}]}}},
                      text("gone", "${state.removed.name}"),
                      state={"rows": [{"t": "a"}], "removed": None, "read": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.removed.name", "location": "body.children.2.props.text",
             "steps": [step("line", "body.children.0.template", "swipeActions.trailing.0.onTap")],
             "test": {"steps": [{"swipeAction": {"id": "line[0]", "side": "trailing", "item": 0}},
                                end({"rows": [{"t": "a"}], "removed": {"t": "a"}, "read": None})]}},
        ], "states": 4, "truncated": False},
    },
    {
        "name": "sectionHeader の中のノードはテストに書けず（test は null）、sectionHeader のルートの swipeActions は払う手にしない",
        "screen": col({"type": "list", "id": "list", "props": {"items": "${state.rows}", "section": "g"},
                       "sectionHeader": {"type": "button", "id": "head", "props": {"title": "${item.g}"},
                                         "onTap": [{"type": "setState", "path": "picked", "value": {}}],
                                         "swipeActions": {"trailing": [{"label": "x", "onTap": [{"type": "setState", "path": "bad", "value": {}}]}]}},
                       "template": text("t", "${item.g}")},
                      text("who", "${state.picked.name}"), text("why", "${state.bad.name}"),
                      state={"rows": [{"g": "x"}], "picked": None, "bad": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.picked.name", "location": "body.children.1.props.text",
             "steps": [step("head", "body.children.0.sectionHeader")], "test": None},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "項目の中で id が [数字] で終わるノードは、番号と読まれるのでテストに書けない（test は null）",
        "screen": col({"type": "list", "id": "list", "props": {"items": "${state.rows}"}, "template": button("a[1]", [{"type": "setState", "path": "picked", "value": {}}])},
                      text("who", "${state.picked.name}"), state={"rows": [1], "picked": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.picked.name", "location": "body.children.1.props.text",
             "steps": [step("a[1]", "body.children.0.template")], "test": None},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "番号を付けた名前がナビゲーションのバーのボタンの id と重なれば、テストに書けない（test は null）",
        "screen": col({"type": "list", "id": "list", "props": {"items": "${state.rows}"}, "template": button("b", [{"type": "setState", "path": "picked", "value": {}}])},
                      text("who", "${state.picked.name}"), state={"rows": [1], "picked": None},
                      navigation={"actions": [{"id": "b[0]", "label": "x", "onTap": []}]}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.picked.name", "location": "body.children.1.props.text",
             "steps": [step("b", "body.children.0.template")], "test": None},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "部品を使う行の swipeActions は行のスコープ（部品の args は入れない）で実行する。list の axis は list 自身のスコープ（外の項目）で評価する",
        "screen": NESTED_ROWS([{"dir": "vertical", "xs": [{"n": "p"}]}]),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.got.name", "location": "body.children.1.props.text",
             "steps": [step("crow", "body.children.0.template.template", "swipeActions.trailing.0.onTap")],
             "test": {"steps": [{"swipeAction": {"id": "crow[0][0]", "side": "trailing", "item": 0}},
                                end({"groups": [{"dir": "vertical", "xs": [{"n": "p"}]}], "got": {"n": "p"}})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "外の項目で横になる list の行は払えない（行の item の dir では決めない）",
        "screen": NESTED_ROWS([{"dir": "horizontal", "xs": [{"n": "p", "dir": "vertical"}]}]),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "disabled の menu のノードは項目を選ぶ手を起こさない",
        "screen": col({"type": "button", "id": "more", "props": {"title": "その他", "disabled": True},
                       "menu": [{"label": "選ぶ", "onTap": [{"type": "setState", "path": "picked", "value": {}}]}]},
                      text("who", "${state.picked.name}"), state={"picked": None}),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "swipeCards を払う手は bind のいちばん上のカードで走り、bind に次の番号を書く（払う向きのイベントが無くても bind があれば払う）。テストでは swipe の手順に書く",
        "screen": col(DECK("top", right=[{"type": "setState", "path": "liked", "value": "${item}"}]),
                      text("who", "${state.liked.name}"), state={"cards": [{"n": "a"}, {"n": "b"}], "top": 0, "liked": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.liked.name", "location": "body.children.1.props.text",
             "steps": [step("deck", "body.children.0", "onSwipeRight")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "right"}},
                                end({"cards": [{"n": "a"}, {"n": "b"}], "top": 1, "liked": {"n": "a"}})]}},
            {"kind": "deadEnd", "code": "", "location": "body",
             "steps": [step("deck", "body.children.0", "onSwipeRight"), step("deck", "body.children.0", "onSwipeRight")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "right"}}, {"swipe": {"id": "deck", "direction": "right"}},
                                end({"cards": [{"n": "a"}, {"n": "b"}], "top": 2, "liked": {"n": "b"}})]}},
        ], "states": 6, "truncated": False},
    },
    {
        "name": "bind の無い swipeCards は払った数を探索の状態に持ち、次の手は次のカードを払う（画面のユニットテストの実行器と同じ）。払い終えれば行き止まり",
        "screen": col(DECK(None, left=[{"type": "setState", "path": "got", "value": "${item}"},
                                       {"type": "setState", "path": "c", "value": "${state.c >= 2 ? 2 : state.c + 1}"}]),
                      text("who", "${state.got.name}"), text("deep", "${state.c == 2 ? state.x.y : ''}"),
                      state={"cards": [{"n": "a"}, {"n": "b"}], "c": 0, "got": None, "x": {}}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.got.name", "location": "body.children.1.props.text",
             "steps": [step("deck", "body.children.0", "onSwipeLeft")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "left"}},
                                end({"cards": [{"n": "a"}, {"n": "b"}], "c": 1, "got": {"n": "a"}, "x": {}})]}},
            {"kind": "deadEnd", "code": "", "location": "body",
             "steps": [step("deck", "body.children.0", "onSwipeLeft"), step("deck", "body.children.0", "onSwipeLeft")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "left"}}, {"swipe": {"id": "deck", "direction": "left"}},
                                end({"cards": [{"n": "a"}, {"n": "b"}], "c": 2, "got": {"n": "b"}, "x": {}})]}},
            {"kind": "undefinedRead", "code": "state.x.y", "location": "body.children.2.props.text",
             "steps": [step("deck", "body.children.0", "onSwipeLeft"), step("deck", "body.children.0", "onSwipeLeft")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "left"}}, {"swipe": {"id": "deck", "direction": "left"}},
                                end({"cards": [{"n": "a"}, {"n": "b"}], "c": 2, "got": {"n": "b"}, "x": {}})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "swipeCards の bind が整数でなければ invalidProp を報告して 1 枚目で払い、次の番号を書く",
        "screen": col(DECK("top", right=[{"type": "setState", "path": "got", "value": "${item}"}]),
                      state={"cards": [{"n": "a"}], "top": "x", "got": None}),
        "expect": {"findings": [
            {"kind": "deadEnd", "code": "", "location": "body", "steps": [step("deck", "body.children.0", "onSwipeRight")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "right"}},
                                end({"cards": [{"n": "a"}], "top": 1, "got": {"n": "a"}})]}},
            {"kind": "issue", "code": "invalidProp", "location": "body.children.0.props.bind",
             "steps": [step("deck", "body.children.0", "onSwipeRight")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "right"}},
                                end({"cards": [{"n": "a"}], "top": 1, "got": {"n": "a"}}, [])]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "swipeCards の bind に書けなければ invalidProp を報告し、払う向きのイベントを走らせない",
        "screen": col(DECK("s.top", right=[{"type": "setState", "path": "got", "value": "${item}"}]),
                      state={"cards": [{"n": "a"}], "s": "文字", "got": None}),
        "expect": {"findings": [
            {"kind": "issue", "code": "invalidProp", "location": "body.children.0.props.bind",
             "steps": [step("deck", "body.children.0", "onSwipeRight")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "right"}},
                                end({"cards": [{"n": "a"}], "s": "文字", "got": None}, [])]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "swipeCards の bind が null に評価されれば無いのと同じ（報告しない）。払った数を探索が持ち、イベントの無い向きは払わない",
        "screen": col(DECK("${state.nope}", left=[{"type": "setState", "path": "got", "value": "${item}"}]),
                      state={"cards": [{"n": "a"}], "got": None, "nope": None}),
        "expect": {"findings": [
            {"kind": "deadEnd", "code": "", "location": "body", "steps": [step("deck", "body.children.0", "onSwipeLeft")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "left"}}, end({"cards": [{"n": "a"}], "got": {"n": "a"}, "nope": None})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "イベントの無い swipeCards でも bind があれば左 → 右の両方を払う手にし（払えるので押せるものに数える）、範囲の外の番号は 0〜項目の数に収める",
        "screen": col(DECK("top"), text("t", "${state.top == 1 ? state.x.y : ''}"),
                      state={"cards": [{"n": "a"}], "top": -3, "x": {}}),
        "expect": {"findings": [
            {"kind": "deadEnd", "code": "", "location": "body", "steps": [step("deck", "body.children.0", "onSwipeLeft")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "left"}}, end({"cards": [{"n": "a"}], "top": 1, "x": {}})]}},
            {"kind": "undefinedRead", "code": "state.x.y", "location": "body.children.1.props.text",
             "steps": [step("deck", "body.children.0", "onSwipeLeft")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "left"}}, end({"cards": [{"n": "a"}], "top": 1, "x": {}})]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "払い終えた swipeCards は押せるものに数えない（払う向きのイベントがあっても行き止まり）",
        "screen": col(DECK("top", left=[{"type": "setState", "path": "x", "value": 1}]), state={"cards": [{"n": "a"}], "top": 0, "x": None}),
        "expect": {"findings": [
            {"kind": "deadEnd", "code": "", "location": "body", "steps": [step("deck", "body.children.0", "onSwipeLeft")],
             "test": {"steps": [{"swipe": {"id": "deck", "direction": "left"}}, end({"cards": [{"n": "a"}], "top": 1, "x": 1})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "項目の無い swipeCards は払う手にしない",
        "screen": col(DECK("top", left=[{"type": "setState", "path": "got", "value": True}]), state={"cards": [], "top": 0, "got": None}),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
]

cases += [
    {
        "name": "datePicker は min・max（同じ日なら 1 つ）。YYYY-MM-DD で入れる",
        "screen": col({"type": "datePicker", "id": "d", "props": {"bind": "d", "min": "2026-12-24", "max": "2026-12-24"}}, state={"d": None}),
        "expect": {"findings": [], "states": 2, "truncated": False},
    },
    {
        "name": "1 日を選ぶ calendar は min から先の最初の押せる日・max から前の最後の押せる日を入れ、選んだ後にだけ読む無いキーを見つける（#1480）",
        "screen": col({"type": "calendar", "id": "date", "props": {"bind": "date", "min": "2026-12-17", "max": "2026-12-30", "disabledDates": ["2026-12-17", "2026-12-30"]}},
                      text("picked", "${'選んだ日 ' + state.date + state.nokey}", visible="${state.date != null}"), state={"date": None}),
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.nokey", "location": "body.children.1.props.text",
             "steps": [step("date", "body.children.0", "input", value="2026-12-18")],
             "test": {"steps": [{"input": {"id": "date", "value": "2026-12-18"}}, end({"date": "2026-12-18"})]}},
        ], "states": 3, "truncated": False},
    },
    {
        "name": "calendar の today は押せるときだけ入れ、同じ日は 1 つにする。年・月の変わり目も越えて探す",
        "screen": col({"type": "calendar", "id": "d", "props": {"bind": "d", "min": "2026-12-31", "max": "2027-01-01", "today": "2027-01-02",
                                                                "disabledDates": ["2026-12-31"]}}, state={"d": None}),
        "expect": {"findings": [], "states": 2, "truncated": False},
    },
    {
        "name": "min・max・today の無い calendar と範囲の calendar は入れない（onChange も単独の手にしない）",
        "screen": col({"type": "calendar", "id": "a", "props": {"bind": "a"}, "onChange": [{"type": "setState", "path": "x", "value": {}}]},
                      {"type": "calendar", "id": "b", "props": {"bind": "b", "range": True, "min": "2026-12-01", "max": "2026-12-31"}},
                      text("x", "${state.x.y}"), state={"a": None, "b": None, "x": None}),
        "expect": {"notExplored": [{"node": "a", "location": "body.children.0", "reason": "noValues"}, {"node": "b", "location": "body.children.1", "reason": "range"}], "findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "picker の選択肢は先頭から 8 つ（9 つ目は入れない）",
        "screen": col({"type": "picker", "id": "p", "props": {"bind": "p", "options": [
                          {"value": i, "label": str(i)} for i in range(1, 10)]}}, state={"p": 1}),
        "expect": {"findings": [], "states": 8, "truncated": False},
    },
    {
        "name": "textField の maxLength 1: 空と「あ」だけ（テスト・❤️ は 2 コードポイント以上なので入れない）",
        "screen": col({"type": "textField", "id": "q", "props": {"bind": "q", "maxLength": 1}}, state={"q": None}),
        "expect": {"findings": [], "states": 3, "truncated": False},
    },
    {
        "name": "textField の maxLength 200: 上限ちょうどの「あ」×200 も入れる",
        "screen": col({"type": "textField", "id": "q", "props": {"bind": "q", "maxLength": 200}}, state={"q": None}),
        "expect": {"findings": [], "states": 5, "truncated": False},
    },
    {
        "name": "textField の maxLength 201: 長い上限では上限ちょうどの文字を作らない",
        "screen": col({"type": "textField", "id": "q", "props": {"bind": "q", "maxLength": 201}}, state={"q": None}),
        "expect": {"findings": [], "states": 4, "truncated": False},
    },
    {
        "name": "disabled の入力部品には入れない",
        "screen": col({"type": "toggle", "id": "t", "props": {"bind": "on", "disabled": "${!state.ready}"}}, state={"on": False, "ready": False}),
        "expect": {"findings": [
            {"kind": "neverOperable", "code": "t", "location": "body.children.0", "steps": [], "test": None},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "書けない bind（途中が文字）は書かずに invalidProp を報告し、onChange を走らせない",
        "screen": col({"type": "toggle", "id": "t", "props": {"bind": "s.on"},
                       "onChange": [{"type": "setState", "path": "changed", "value": True}]}, state={"s": "文字"}),
        "expect": {"findings": [
            {"kind": "issue", "code": "invalidProp", "location": "body.children.0.props.bind",
             "steps": [step("t", "body.children.0", "input", value=True)],
             "test": {"steps": [{"input": {"id": "t", "value": True}}, end({"s": "文字"}, [])]}},
        ], "states": 1, "truncated": False},
    },
    {
        "name": "1 つの手で報告が 2 つ出れば、それぞれのテストは自分の報告だけを除いた報告の列を確かめる（直す前は落ち、直せば通る。#1484）",
        "screen": col(button("go", [{"type": "setState", "path": "a", "value": "${nosuch()}"},
                                    {"type": "setState", "path": "b", "value": "${nope()}"}]), state={"a": 0, "b": 0}),
        "expect": {"findings": [
            {"kind": "issue", "code": "unknownFunction", "location": "body.children.0.onTap.0.value",
             "steps": [step("go", "body.children.0")],
             "test": {"steps": [{"tap": "go"}, end({"a": None, "b": None}, ["unknownFunction"])]}},
            {"kind": "issue", "code": "unknownFunction", "location": "body.children.0.onTap.1.value",
             "steps": [step("go", "body.children.0")],
             "test": {"steps": [{"tap": "go"}, end({"a": None, "b": None}, ["unknownFunction"])]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "前の手で出た報告も、後の手のテストの expect.issues に並べる（手順の時系列の順。#1484）",
        "screen": col(button("a", [{"type": "setState", "path": "shown", "value": True},
                                   {"type": "setState", "path": "x", "value": "${nosuch()}"}]),
                      button("b", [{"type": "setState", "path": "s.k", "value": 1}], visible="${state.shown}"),
                      state={"shown": False, "x": 0, "s": "文字"}),
        "expect": {"findings": [
            {"kind": "issue", "code": "unknownFunction", "location": "body.children.0.onTap.1.value",
             "steps": [step("a", "body.children.0")],
             "test": {"steps": [{"tap": "a"}, end({"shown": True, "x": None, "s": "文字"}, [])]}},
            {"kind": "issue", "code": "actionFailed", "location": "body.children.1.onTap.0",
             "steps": [step("a", "body.children.0"), step("b", "body.children.1")],
             "test": {"steps": [{"tap": "a"}, {"tap": "b"}, end({"shown": True, "x": None, "s": "文字"}, ["unknownFunction"])]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "画面のテストの実行器ではレンダラが無いので報告になる scrollTo・focus・swipeCard も、テストの expect.issues に並べる（#1484）",
        "screen": col(button("go", [{"type": "scrollTo", "target": "feed", "to": "top"},
                                    {"type": "setState", "path": "a", "value": "${nosuch()}"},
                                    {"type": "focus", "target": None}]), state={"a": 0}),
        "expect": {"findings": [
            {"kind": "issue", "code": "unknownFunction", "location": "body.children.0.onTap.1.value",
             "steps": [step("go", "body.children.0")],
             "test": {"steps": [{"tap": "go"}, end({"a": None}, ["actionNotHandled", "actionNotHandled"])]}},
        ], "states": 2, "truncated": False},
    },
    {
        "name": "入れる候補の無い入力部品（min・max の無い datePicker）の onChange は単独の手にしない",
        "screen": col({"type": "datePicker", "id": "d", "props": {"bind": "d"},
                       "onChange": [{"type": "setState", "path": "x", "value": {}}]},
                      text("x", "${state.x.y}"), state={"d": None, "x": None}),
        "expect": {"notExplored": [{"node": "d", "location": "body.children.0", "reason": "noValues"}], "findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "表の見出しの並べ替え（bind）は手にせず、表の onChange も単独の手にしない",
        "screen": col({"type": "table", "id": "t", "props": {"bind": "sort", "columns": [{"title": "価格", "key": "p", "sortable": True}],
                                                         "rows": [{"p": 2}, {"p": 1}]},
                       "onChange": [{"type": "setState", "path": "x", "value": {}}]},
                      text("x", "${state.x.y}"), state={"sort": None, "x": None}),
        "expect": {"findings": [], "states": 1, "truncated": False},
    },
    {
        "name": "ページ送りのあるデータソースは、応答を届けても loadingMore・hasMore・moreError を残す",
        "screen": col(text("more", "${data.feed.hasMore}"),
                      data={"feed": {"request": {"endpoint": "feed"}, "paging": {"items": "items"}}}),
        "expect": {"findings": [], "states": 3, "truncated": False},
    },
    {
        "name": "ページ送りのあるデータソースは、1 ページ目が届いた後に続きの読み込み中・続きの失敗・続きのページ（見本を足す。1 回だけ）も届ける。hasMore は仕様 11.2 節どおり",
        "screen": col({"type": "list", "id": "l", "props": {"items": "${data.d.value.items}"}, "template": text("row", "${item}"),
                       "footer": {"type": "column", "children": [
                           text("loading", "${state.nokeyFooter}", visible="${data.d.loadingMore}"),
                           button("more-retry", [{"type": "loadMore", "source": "d"}], visible="${data.d.moreError != null}"),
                           text("count", "${length(data.d.value.items)}", visible="${data.d.hasMore}")]}},
                      data={"d": {"request": {"endpoint": "x"}, "paging": {"items": "items"}}}),
        "responses": {"d": [{"items": ["1", "2"]}]},
        "expect": {"findings": [
            {"kind": "undefinedRead", "code": "state.nokeyFooter", "location": "body.children.0.footer.children.0.props.text",
             "steps": [step(None, "data.d", "data", value=PAGE1), step(None, "data.d", "data", value={**PAGE1, "loadingMore": True})],
             "test": {"steps": [{"data": {"d": PAGE1}}, {"data": {"d": {**PAGE1, "loadingMore": True}}}, end({})]}},
        ], "states": 21, "truncated": False},
    },
]

cases += stuck_cases

# 後ろの行（gen_screen_explore_more.py）。
cases += more_cases

cases.append({
    "name": "value で値を映す入力（仕様 13.1 節）は、state に書かずに onChange を ${value} で走らせる手にする。onChange が無ければ手にしない（値を入れなかった入力にも数えない）。候補が無ければ noValues",
    "screen": {"state": {"on": False, "day": None}, "body": {"type": "column", "children": [
        {"type": "toggle", "id": "push", "props": {"value": "${state.on}"}, "onChange": [set_state("on", "${value}")]},
        {"type": "toggle", "id": "show", "props": {"value": "${state.on}"}},
        {"type": "datePicker", "id": "day", "props": {"value": "${state.day}"}, "onChange": [set_state("day", "${value}")]}]}},
    "expect": {"findings": [], "states": 2, "truncated": False,
               "notExplored": [{"node": "day", "location": "body.children.2", "reason": "noValues"}]},
})
cases.append({
    "name": "value で値を映す入力の onChange の中の誤りは、入れた値の手順で見つける",
    "screen": {"state": {"size": "s", "list": "x"}, "body": {
        "type": "picker", "id": "size", "props": {"value": "${state.size}", "options": [{"value": "s"}, {"value": "が"}]},
        "onChange": [set_state("list.0.x", "${value}")]}},
    "expect": {"findings": [{"kind": "issue", "code": "actionFailed", "location": "body.onChange.0",
                             "steps": [step("size", "body", "input", value="が")],
                             "test": {"steps": [{"input": {"id": "size", "value": "が"}}, end({"list": "x", "size": "s"}, [])]}}], "states": 1, "truncated": False},
})
cases.append({
    "name": "value の式の値が null の入力も、onChange があれば手にする。onChange が無ければ手にしない",
    "screen": {"state": {"size": None}, "body": {"type": "column", "children": [
        {"type": "picker", "id": "size", "props": {"value": "${state.size}", "options": [{"value": "s"}, {"value": "が"}]}, "onChange": [set_state("size", "${value}")]},
        {"type": "toggle", "id": "show", "props": {"value": "${state.size}"}}]}},
    "expect": {"findings": [], "states": 3, "truncated": False},
})
cases.append({
    "name": "let の名前（外側の let を読む名前も）で出し分けるノードは、名前の式がたどらない値（env・成功の値の候補が無いデータ）を読むなら neverOperable にしない。たどれる値だけなら出す",
    "screen": {"state": {"open": False}, "data": {"me": {"request": {"path": "/me"}}}, "body": {
        "type": "column", "let": {"member": "${env.member == true}", "vip": "${data.me.value.rank == 'が'}", "open": "${state.open}"}, "children": [
            {"type": "column", "let": {"both": "${let.member && let.vip}"}, "children": [
                {"type": "button", "id": "env", "visible": "${let.member}", "onTap": [set_state("open", False)]},
                {"type": "button", "id": "data", "visible": "${let.vip}", "onTap": [set_state("open", False)]},
                {"type": "button", "id": "both", "visible": "${let.both}", "onTap": [set_state("open", False)]},
                {"type": "button", "id": "off", "let": {"no": "${!let.member}"}, "props": {"disabled": "${let.no}"}, "onTap": [set_state("open", False)]},
                {"type": "button", "id": "open", "visible": "${let.open}", "onTap": [set_state("open", False)]}]}]}},
    "expect": {"findings": [{"kind": "neverOperable", "code": "open", "location": "body.children.0.children.4", "steps": [], "test": None}],
               "states": 3, "truncated": False},
})

doc = {
    "description": "画面の状態をたどる検査（docs/spec/screen-explore.md、#1085）の表。screen を given（と responses・requests の見本）から limits の上限でたどり、findings（kind・code・location・steps・test）・states・truncated・truncatedBy（当たった上限の名前。maxDepth・maxStates・maxRuns の順）・notExplored（値の候補を作れず値を入れなかった入力の node・location・reason。場所の順）・returns（back が返した値。見つけた順）を比べる（message は比べない）。results は行き先 → 開いた画面が back で返しうる値で、navigate の onResult をそれで走らせる。生成は schema/tools/gen_screen_explore.py",
    "cases": cases,
}
# 当たった上限の名前（truncatedBy）。打ち切った行は書いた上限が 1 つだけなので、その名前。
for case in cases:
    expect = case["expect"]
    if "truncatedBy" not in expect:
        expect["truncatedBy"] = sorted(case.get("limits", {}).keys(), key=["maxDepth", "maxStates", "maxRuns"].index) if expect["truncated"] else []
    expect.setdefault("notExplored", [])
    expect.setdefault("returns", [])



for case in cases:
    for f in case["expect"]["findings"]:
        if f.get("test") is not None and "name" not in f["test"]:
            f["test"] = {"name": test_name(f), **f["test"]}

write_table(sys.argv[1], doc)
