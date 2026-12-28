"""日時・時間の書式（`yyyy/MM/dd`・`H:mm:ss`・`'` で囲んだ文字）の読み手。gen_format_date.py と gen_time_functions.py が使う。"""


def tokens(pattern, limits):
    """書式を (字, 数) と ("lit", 文字) の並びにする。`limits` は使える字と、続けてよい数。読めなければ None。"""
    if pattern == "":
        return None
    out, i = [], 0
    while i < len(pattern):
        c = pattern[i]
        if c == "'":
            if pattern[i + 1:i + 2] == "'":
                out.append(("lit", "'"))
                i += 2
                continue
            i += 1
            text, closed = "", False
            while i < len(pattern):
                if pattern[i] == "'":
                    if pattern[i + 1:i + 2] == "'":
                        text += "'"
                        i += 2
                        continue
                    closed, i = True, i + 1
                    break
                text += pattern[i]
                i += 1
            if not closed:
                return None
            out.append(("lit", text))
            continue
        if not ("A" <= c <= "Z" or "a" <= c <= "z"):
            out.append(("lit", c))
            i += 1
            continue
        n = 1
        while i + n < len(pattern) and pattern[i + n] == c:
            n += 1
        if c not in limits or n > limits[c]:
            return None
        out.append((c, n))
        i += n
    return out
