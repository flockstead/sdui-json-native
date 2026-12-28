/-
  `column` / `row` の主軸で、残りを分け合う子（`spacer`・主軸の `fill`）に長さを配る決まり（仕様 13 節）の模型。
  実装は SwiftUI の `SduiLinearLayout`（分け合わない子を前から「残り」を提案して測り、最後の残りを分け合う子の `weight` の比で分ける）と、
  Compose の `Column`・`Row` の `Modifier.weight(w)`（同じ順に測り、残りを px の整数で配る）。

  長さは pt の有理数（`Rat`）。`weight` は正の整数で書く（比だけが効くので、小数の比は何倍かして整数にしたものと同じ。`lengths_scale`）。
  Compose が px の整数に丸める配り方は `composeShares` に別に書き、比どおりの長さとの差が 1.5 px 以下（全部同じ比なら 1 px 未満）で、
  合計がちょうど残りになることを証明する。
-/
namespace SduiLayoutModel.Linear

/-- 主軸で見た子。`fixed` は固定の長さ、`fill w` は主軸の `fill`、`spacer w` は `spacer`（どちらも残りを `w` の比で分け合う）。 -/
inductive Child where
  | fixed (len : Nat)
  | fill (weight : Nat)
  | spacer (weight : Nat)
  deriving DecidableEq, Repr, Inhabited

def Child.fixedLen : Child → Nat
  | .fixed l => l
  | _ => 0

/-- 残りを分け合う比（分け合わない子は 0）。 -/
def Child.weight : Child → Nat
  | .fixed _ => 0
  | .fill w => w
  | .spacer w => w

/-- 分け合わない子の長さの合計。 -/
def fixedSum (cs : List Child) : Nat := (cs.map Child.fixedLen).sum

/-- 分け合う子の比の合計。 -/
def weightSum (cs : List Child) : Nat := (cs.map Child.weight).sum

/-- 間隔を除いた主軸の長さ（`limit` は `padding` の内側の長さ）。 -/
def available (limit spacing : Nat) (cs : List Child) : Nat := limit - spacing * (cs.length - 1)

/-- 比 1 つ分の長さ（固定の長さが入りきらなければ 0）。 -/
def share (limit spacing : Nat) (cs : List Child) : Rat :=
  if weightSum cs = 0 then 0
  else (((available limit spacing cs - fixedSum cs : Nat) : Rat) / (weightSum cs : Rat))

/-- 子の主軸の長さ（分け合う子は比 1 つ分 `s` の `weight` 倍）。 -/
def lenOf (s : Rat) : Child → Rat
  | .fixed l => (l : Rat)
  | c => (c.weight : Rat) * s

/-- 子ごとの主軸の長さ（並べる順）。 -/
def lengths (limit spacing : Nat) (cs : List Child) : List Rat :=
  cs.map (lenOf (share limit spacing cs))

/-- 子ごとの主軸の位置（`padding` の内側の先頭から）。 -/
def positionsGo (spacing : Nat) : Rat → List Rat → List Rat
  | _, [] => []
  | p, l :: ls => p :: positionsGo spacing (p + l + spacing) ls

def positions (limit spacing : Nat) (cs : List Child) : List Rat :=
  positionsGo spacing 0 (lengths limit spacing cs)

/-! ## Compose の px の整数への配り方

  Compose の `RowColumnMeasurePolicy` は、残り `r` を比の合計 `W` で割った 1 つ分の `w` 倍を丸めた長さを子に配り、
  丸めた合計と `r` の差（`remainder`）を、前の子から 1 px ずつ足し引きして合わせる。 -/

/-- 比 `w` の子の長さ `r * w / W` の四捨五入（0.5 は切り上げ。`Float.roundToInt` と同じ向き）。 -/
def rounded (r W w : Nat) : Nat := (2 * (r * w) + W) / (2 * W)

/-- 丸めた合計と `r` の差（正なら足りない）。 -/
def remainder (r W : Nat) (ws : List Nat) : Int := (r : Int) - ((ws.map (rounded r W)).sum : Nat)

/-- 差 `rem` を、前の子から 1 px ずつ合わせる（合わせ終わったら、丸めた長さのまま）。 -/
def settle : Int → List Nat → List Int
  | _, [] => []
  | rem, e :: es =>
    if rem > 0 then ((e : Int) + 1) :: settle (rem - 1) es
    else if rem < 0 then ((e : Int) - 1) :: settle (rem + 1) es
    else (e : Int) :: settle 0 es

/-- `r` px を比 `ws` の子に配る。 -/
def composeShares (r : Nat) (ws : List Nat) : List Int :=
  settle (remainder r ws.sum ws) (ws.map (rounded r ws.sum))

end SduiLayoutModel.Linear
