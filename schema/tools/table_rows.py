"""表を作る台本が共有する、表の書き方。"""
import json


def write_table(path, doc):
    """doc の行を表に書く。すでにある表の説明と、この台本が作らない行（表に直に足した行）は残し、並びも変えない。"""
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except FileNotFoundError:
        old = {**doc, "cases": []}
    made = {case["name"]: case for case in doc["cases"]}
    cases = [made.pop(case["name"], case) for case in old["cases"]] + list(made.values())
    with open(path, "w", encoding="utf-8") as f:
        json.dump({**old, "cases": cases}, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"{path}: {len(cases)} cases")
