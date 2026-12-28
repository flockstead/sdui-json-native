#!/usr/bin/env python3
"""画面を開く・閉じる・タブを移る・回転する・アプリを裏に回す操作を組み合わせたときの、画面の出入りと定期の取得し直しの表を作る
（仕様 1.1・11.3 節）。

  python3 schema/tools/gen_screen_life.py > schema/samples/screen-life/walks.json

画面の様子（積んだ画面・タブ・裏にいるか・回転したか）のそれぞれで、できる操作を全部 1 回はかける道順を作る。両 OS のテストは、道順の
とおりに本物の画面を動かし、1 つ進むたびに比べる。

- `steps`：画面を 1 枚まで積む道順。両 OS が使う。
- `deep`：2 枚まで積む道順。iOS のシミュレータでは長くかかるので、Android だけが使う。
- `turns`：2 枚まで積み、回転と、その後の操作をかける道順。iOS は回転で画面を作り直さないので、Android だけが使う。

画面は、最初の画面が 0、別のタブの画面が t、開いた画面は開いた順に 1、2、…。1 手ごとに次を書く。

- `in`・`out`：前の手から後に、`onAppear`・`onDisappear` が走る画面（順は決めない）。裏にいる間は描かないので、前面に戻った手に書く。
- `refreshes`（`wait` の手だけ）：`refreshInterval` より少し長く待つ間に、1 回ずつ取得し直す画面。
- `kept`：残っている画面（履歴にあり、一度は描いた画面）。ほかの画面は捨てられている。

出ている画面は、選んでいるタブの、いちばん上の画面と、モーダル・シートの下になった画面。
"""

import json
from collections import deque

OPENS = ["push", "modal", "sheet"]
START = ((), "a", False, False)


def moves(state, depth, turns):
    """できる操作と、その後の様子（積んだ画面の開き方・タブ・裏にいる間に動かした数（表なら偽）・回転した後か）。"""
    stack, tab, back, turned = state
    result = [("wait", state)]
    if turns:
        result.append(("rotate", (stack, tab, back, True)))
    if back:
        result.append(("foreground", (stack, tab, False, turned)))
        # 裏では描かないので、返事が届いて画面が動くのは 1 回だけにする。
        if back == 2:
            return result
        back = 2
    else:
        result.append(("background", (stack, tab, 1, turned)))
    if tab == "b":
        return result + [("tabA", (stack, "a", back, turned))]
    # タブは `navigate` の `root` で移る（移る前のタブは、最初の画面に戻る。仕様 18.1 節）。
    result.append(("tabB", ((), "b", back, turned)))
    if len(stack) < depth:
        result += [(kind, (stack + (kind,), tab, back, turned)) for kind in OPENS]
    if stack:
        result.append(("back", (stack[:-1], tab, back, turned)))
        lids = [i for i, kind in enumerate(stack) if kind != "push"]
        if lids and lids[-1] != len(stack) - 1:
            result.append(("dismiss", (stack[: lids[-1]], tab, back, turned)))
    return result


def walk(depth, turns=False):
    state, done, ops = START, set(), []
    while True:
        # まだかけていない操作のうち、いちばん近いもの。回転の道順では、回転と、回転した後の操作だけをかければよい。
        queue, seen, path = deque([(state, [])]), {state}, None
        while queue and path is None:
            at, way = queue.popleft()
            for op, after in moves(at, depth, turns):
                if (at, op) not in done and (not turns or op == "rotate" or at[3]):
                    path = way + [(at, op, after)]
                    break
                # 回転した印は、画面を全部作り直すまで消えない。回転していない様子からかけ直すときは、初めから始める。
                if after not in seen:
                    seen.add(after)
                    queue.append((after, way + [(at, op, after)]))
        if path is None:
            return ops
        for at, op, after in path:
            done.add((at, op))
            ops.append(op)
            state = after


def play(ops):
    """道順のとおりに動かしたときの、出入り・取得し直し・残る画面。"""
    stack, tab, back, opened = [("0", "root")], "a", False, 0
    shown_before, drawn, visited = {"0"}, {"0"}, False
    steps = []
    for op in ops:
        if op in OPENS:
            opened += 1
            stack.append((str(opened), op))
        elif op == "back":
            stack.pop()
        elif op == "dismiss":
            while stack.pop()[1] == "push":
                pass
        elif op == "tabB":
            stack, tab = stack[:1], "b"
        elif op == "tabA":
            tab = "a"
        elif op in ("background", "foreground"):
            back = op == "background"
        shown = {"t"} if tab == "b" else {
            name for i, (name, _) in enumerate(stack) if i + 1 == len(stack) or stack[i + 1][1] != "push"
        }
        step = {"op": op}
        if not back:
            for key, names in (("in", shown - shown_before), ("out", shown_before - shown)):
                if names:
                    step[key] = sorted(names)
            shown_before = shown
            drawn |= shown
            step["kept"] = sorted(drawn & ({name for name, _ in stack} | {"t"}))
        if op == "wait":
            step["refreshes"] = [] if back else sorted(shown)
        steps.append(step)
    return steps


def main():
    walks = {"steps": play(walk(1)), "deep": play(walk(2)), "turns": play(walk(2, turns=True))}
    lines = ",\n".join(
        f' "{name}": [\n' + ",\n".join("  " + json.dumps(step) for step in steps) + "\n ]" for name, steps in walks.items()
    )
    print("{\n" + lines + "\n}")


if __name__ == "__main__":
    main()
