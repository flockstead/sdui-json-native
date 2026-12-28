"""画面の状態をたどる検査の表（gen_screen_explore*.py）が共有する、画面と期待値の部品。"""


def col(*children, state=None, **extra):
    doc = {"body": {"type": "column", "children": list(children)}}
    if state is not None:
        doc["state"] = state
    doc.update(extra)
    return doc


def text(id, t, **kw):
    return {"type": "text", "id": id, "props": {"text": t}, **kw}


def button(id, on_tap, **kw):
    props = kw.pop("props", {})
    return {"type": "button", "id": id, "props": {"title": id, **props}, "onTap": on_tap, **kw}


def end(state, issues=None):
    """手順の後の確かめ。issues は手の実行で出た報告を確かめるテスト（見つけた報告を除いた列。#1484）。"""
    return {"expect": {"state": state} if issues is None else {"state": state, "issues": issues}}


def step(node, location, event="onTap", outcomes=(), value=None):
    return {"node": node, "location": location, "event": event, "outcomes": list(outcomes), "value": value}


def data_state(status, value=None, error=None):
    return {"status": status, "value": value, "error": error}


IDLE = data_state("idle")
FAILED = data_state("error", None, {"message": "explore", "data": None})


def set_state(path, value):
    return {"type": "setState", "path": path, "value": value}


# テストの name（何を見つけたかと、テストが何を確かめるか）。報告は手の実行で出たもの（最後の expect に issues を書いた行）
# だけ確かめられる。実装の testName と同じ文。
def test_name(f):
    kind, code, loc = f["kind"], f["code"], f["location"]
    last = f["test"]["steps"][-1].get("expect", {})
    if kind == "issue" and "issues" in last:
        return f"報告 {code}（{loc}）が出ないこと"
    if kind == "issue":
        return f"報告 {code}（{loc}）は描くときの評価で出るので確かめない。直した後の表示を expect に足す"
    if kind == "undefinedRead":
        return f"{code} を読む（{loc}）のは確かめない。直した後の表示を expect に足す"
    if kind == "typeMismatch":
        return f"型の合わない {code}（{loc}）は確かめない。直した後の表示を expect に足す"
    if kind == "deadEnd":
        return "この手順の後に押せるものが無くなる。押せるはずのノードを expect の visible・enabled に足す"
    if kind == "visibleOverlap":
        return f"{loc} の子 {code} が同時に出る。出ないはずの子を expect の hidden に足す"
    return f"{kind} {code}（{loc}）"
