#!/usr/bin/env python3
"""パネル・画面の移動・タブを組み合わせたときに、いちばん手前に出ているものの表を作る（仕様 13 節の `panel`）。

  python3 schema/tools/gen_panel_stack.py [積む画面の数の上限] > schema/samples/panel-stack/walks.json

手前に出るものは次の 4 つで決まる。画面の様子（積んだ画面・パネルの `bind`・タブ）のそれぞれで、できる操作を全部 1 回はかける
道順を作る。両 OS のテストは、道順のとおりに本物の画面を動かし、1 つ進むたびに手前のものを比べる。`steps` は回転を含まない道順、`turns` は回転と、積んだ画面の下で回転した後の操作の
道順（iOS は回転で画面を作り直さないので、Android だけが使う）。

- 別のタブを選んでいれば、そのタブの画面（tab）
- 上に画面を開いていれば、その画面（other）か、その画面が開いたパネル（otherPanel）。下の画面のパネルは、先に開いていても、後から
  開いても、その上に出ない
- `bind` が真なら、パネル（panel）
- どれでもなければ、最初の画面（home）
"""

import json
import sys
from collections import deque

OPENS = ["push", "modal", "sheet"]


def front(state):
    stack, is_open, _, tab = state
    if tab == "b":
        return "tab"
    if stack:
        return "otherPanel" if stack[-1][1] else "other"
    return "panel" if is_open else "home"


def moves(state, depth, turns):
    """できる操作と、その後の様子。

    様子の 3 つ目は、今のパネルが上に積んだ画面の下で開いたか（late）と、積んだ画面の下で回転したか（turned）。手前に出るものは
    変わらないが、出し方の道が変わるので、別の様子として全部の操作をかける。
    """
    stack, is_open, (late, turned), tab = state
    if tab == "b":
        return [("tabA", (stack, is_open, (False, False), "a"))]

    def after(stack, is_open, late=late, turned=turned):
        return stack, is_open, (bool(stack) and is_open and late, bool(stack) and turned), tab

    # タブは `navigate` の `root` で移る（移る前のタブは、最初の画面に戻る。仕様 18.1 節）。
    result = [("tabB", ((), is_open, (False, False), "b"))]
    if turns:
        result.append(("rotate", after(stack, is_open, turned=True)))
    # 積んだ画面の下では列が続くとは限らないので、パネルの値を変えるのは、最初の画面が残っている（モーダル・シートの下の）ときだけ。
    if not stack or stack[0][0] != "push":
        result.append(("close", after(stack, False)) if is_open else ("open", after(stack, True, late=True)))
    if len(stack) == 1:
        kind, shown = stack[0]
        result.append(("closeOther" if shown else "openOther", after(((kind, not shown),), is_open)))
    if len(stack) < depth:
        result += [(kind, after(stack + ((kind, False),), is_open)) for kind in OPENS]
    if stack:
        result.append(("back", after(stack[:-1], is_open)))
    return result


def walk(depth, turns=False):
    state = ((), False, (False, False), "a")
    done, steps = set(), []
    while True:
        # まだかけていない操作のうち、いちばん近いもの。回転の道順では、回転と、回転した後の操作だけをかければよい。
        queue, seen, path = deque([(state, [])]), {state}, None
        while queue and path is None:
            at, way = queue.popleft()
            for op, after in moves(at, depth, turns):
                if (at, op) not in done and (not turns or op == "rotate" or at[2][1]):
                    path = way + [(at, op, after)]
                    break
                if after not in seen:
                    seen.add(after)
                    queue.append((after, way + [(at, op, after)]))
        if path is None:
            return steps
        for at, op, after in path:
            done.add((at, op))
            steps.append({"op": op, "front": front(after)})
            state = after


def main():
    depth = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    walks = {"steps": walk(depth), "turns": walk(depth, turns=True)}
    lines = ",\n".join(
        f' "{name}": [\n' + ",\n".join("  " + json.dumps(step) for step in steps) + "\n ]" for name, steps in walks.items()
    )
    print("{\n" + lines + "\n}")


if __name__ == "__main__":
    main()
