/-
  残りを分け合う決まり（Linear.lean）について証明すること。
  - 分け合う子があり、固定の長さが入るなら、子の長さと間隔の合計は枠の長さちょうど（`lengths_fill_limit`）
  - 分け合う子の長さは 0 以上（`share_nonneg`）
  - `weight` は比だけが効く：全部を同じ数だけ倍にしても、子の長さは変わらない（`lengths_scale`）
  - Compose の px の配り方は、合計がちょうど残りになり（`composeShares_sum`）、どの子も比どおりの長さとの差が 1.5 px 以下
    （`composeShares_close`）。SwiftUI は小数のまま渡すので、両 OS の差は子ごとに 1.5 px 以下
-/
import SduiLayoutModel.Linear

namespace SduiLayoutModel.Linear

/-- 長さの合計は、固定の長さの合計 + 比の合計 × 1 つ分。 -/
theorem sum_lengths (cs : List Child) (s : Rat) :
    (cs.map (lenOf s)).sum = (fixedSum cs : Rat) + (weightSum cs : Rat) * s := by
  induction cs with
  | nil => simp [fixedSum, weightSum]; rw [Rat.zero_add]
  | cons c cs ih =>
    have hf : fixedSum (c :: cs) = c.fixedLen + fixedSum cs := by simp [fixedSum]
    have hw : weightSum (c :: cs) = c.weight + weightSum cs := by simp [weightSum]
    have hc : lenOf s c = (c.fixedLen : Rat) + (c.weight : Rat) * s := by
      cases c with
      | fixed l =>
        simp only [lenOf, Child.fixedLen, Child.weight]
        rw [show ((0 : Nat) : Rat) = 0 from rfl, Rat.zero_mul, Rat.add_zero]
      | fill w =>
        simp only [lenOf, Child.fixedLen, Child.weight]
        rw [show ((0 : Nat) : Rat) = 0 from rfl, Rat.zero_add]
      | spacer w =>
        simp only [lenOf, Child.fixedLen, Child.weight]
        rw [show ((0 : Nat) : Rat) = 0 from rfl, Rat.zero_add]
    rw [List.map_cons, List.sum_cons, ih, hf, hw, hc]
    push_cast
    rw [Rat.add_mul]
    generalize (c.fixedLen : Rat) = a
    generalize (c.weight : Rat) * s = b
    generalize (fixedSum cs : Rat) = d
    generalize (weightSum cs : Rat) * s = e
    grind

/-- 分け合う子があり、固定の長さと間隔が枠に入るなら、子の長さの合計は間隔を除いた長さちょうど
  （並びの末尾が枠の末尾に来る。残りを分け合う子の取り分で、空きもはみ出しも出ない）。 -/
theorem lengths_fill_limit (limit spacing : Nat) (cs : List Child)
    (hk : weightSum cs > 0) (hfit : fixedSum cs + spacing * (cs.length - 1) ≤ limit) :
    (lengths limit spacing cs).sum = (available limit spacing cs : Rat) := by
  unfold lengths
  rw [sum_lengths]
  have hk' : (weightSum cs : Rat) ≠ 0 := by
    have : weightSum cs ≠ 0 := by omega
    exact_mod_cast this
  have hle : fixedSum cs ≤ available limit spacing cs := by unfold available; omega
  simp only [share, show weightSum cs ≠ 0 by omega, if_false]
  rw [Rat.mul_comm, Rat.div_mul_cancel hk']
  exact_mod_cast (show fixedSum cs + (available limit spacing cs - fixedSum cs) = available limit spacing cs by omega)

/-- 比 1 つ分の長さは 0 以上（固定の長さが入りきらなければ 0）。 -/
theorem share_nonneg (limit spacing : Nat) (cs : List Child) : 0 ≤ share limit spacing cs := by
  unfold share
  split
  · exact Rat.le_refl
  · have := @Rat.divInt_nonneg _ _ (Int.natCast_nonneg (available limit spacing cs - fixedSum cs))
      (Int.natCast_nonneg (weightSum cs))
    rw [Rat.divInt_eq_div] at this
    exact_mod_cast this

/-- 比を `m` 倍した子。 -/
def Child.scale (m : Nat) : Child → Child
  | .fixed l => .fixed l
  | .fill w => .fill (m * w)
  | .spacer w => .spacer (m * w)

theorem weightSum_scale (m : Nat) (cs : List Child) : weightSum (cs.map (Child.scale m)) = m * weightSum cs := by
  induction cs with
  | nil => simp [weightSum]
  | cons c cs ih =>
    have h1 : ∀ (d : Child) (ds : List Child), weightSum (d :: ds) = d.weight + weightSum ds := by intros; simp [weightSum]
    rw [List.map_cons, h1, h1, ih, Nat.mul_add]
    cases c <;> simp [Child.scale, Child.weight]

theorem fixedSum_scale (m : Nat) (cs : List Child) : fixedSum (cs.map (Child.scale m)) = fixedSum cs := by
  induction cs with
  | nil => rfl
  | cons c cs ih =>
    have h1 : ∀ (d : Child) (ds : List Child), fixedSum (d :: ds) = d.fixedLen + fixedSum ds := by intros; simp [fixedSum]
    rw [List.map_cons, h1, h1, ih]
    cases c <;> rfl

/-- 比だけが効く：全部の `weight` を同じ数（0 でない）だけ倍にしても、どの子の長さも変わらない。 -/
theorem lengths_scale (limit spacing m : Nat) (hm : m > 0) (cs : List Child) :
    lengths limit spacing (cs.map (Child.scale m)) = lengths limit spacing cs := by
  have hm' : (m : Rat) ≠ 0 := by
    have : m ≠ 0 := by omega
    exact_mod_cast this
  have hs : (m : Rat) * share limit spacing (cs.map (Child.scale m)) = share limit spacing cs := by
    unfold share
    rw [weightSum_scale, fixedSum_scale]
    have ha : available limit spacing (cs.map (Child.scale m)) = available limit spacing cs := by simp [available]
    rw [ha]
    by_cases h : weightSum cs = 0
    · simp [h, Rat.mul_zero]
    · have h2 : m * weightSum cs ≠ 0 := Nat.mul_ne_zero (by omega) h
      have hw : (weightSum cs : Rat) ≠ 0 := by exact_mod_cast h
      simp only [h, h2, if_false]
      push_cast
      generalize ((available limit spacing cs - fixedSum cs : Nat) : Rat) = a
      generalize (weightSum cs : Rat) = w at *
      generalize (m : Rat) = k at *
      grind
  unfold lengths
  rw [List.map_map]
  apply List.map_congr_left
  intro c _
  generalize share limit spacing (cs.map (Child.scale m)) = t at *
  cases c with
  | fixed l => rfl
  | fill w => simp only [Function.comp, Child.scale, lenOf, Child.weight]; rw [← hs]; push_cast; grind
  | spacer w => simp only [Function.comp, Child.scale, lenOf, Child.weight]; rw [← hs]; push_cast; grind

/-! ## Compose の px の配り方 -/

/-- 丸めた長さは、比どおりの長さとの差が 0.5 px 以下（`2 * W` 倍して整数で書く）。 -/
theorem rounded_close (r W w : Nat) (hW : W > 0) :
    2 * (r * w) ≤ 2 * (W * rounded r W w) + W ∧ 2 * (W * rounded r W w) ≤ 2 * (r * w) + W := by
  have h := Nat.div_add_mod (2 * (r * w) + W) (2 * W)
  have hm := Nat.mod_lt (2 * (r * w) + W) (show 2 * W > 0 by omega)
  unfold rounded
  generalize (2 * (r * w) + W) / (2 * W) = e at *
  generalize (2 * (r * w) + W) % (2 * W) = m at *
  rw [Nat.mul_assoc] at h
  generalize W * e = we at *
  generalize r * w = rw' at *
  omega

/-- 丸めた長さの合計の差は、子 1 つにつき 0.5 px 以下。 -/
theorem rounded_sum_close (r W : Nat) (hW : W > 0) (ws : List Nat) :
    2 * (r * ws.sum) ≤ 2 * (W * (ws.map (rounded r W)).sum) + ws.length * W ∧
    2 * (W * (ws.map (rounded r W)).sum) ≤ 2 * (r * ws.sum) + ws.length * W := by
  induction ws with
  | nil => simp
  | cons w ws ih =>
    have h := rounded_close r W w hW
    simp only [List.map_cons, List.sum_cons, List.length_cons, Nat.mul_add, Nat.add_mul, Nat.one_mul] at *
    generalize W * rounded r W w = a at *
    generalize W * (ws.map (rounded r W)).sum = b at *
    generalize r * w = c at *
    generalize r * ws.sum = d at *
    generalize ws.length * W = l at *
    omega

/-- 合わせる差は、子の数を超えない（前の子から 1 px ずつで足りる）。 -/
theorem remainder_bounds (r : Nat) (ws : List Nat) (hW : ws.sum > 0) :
    -(ws.length : Int) ≤ remainder r ws.sum ws ∧ remainder r ws.sum ws ≤ ws.length := by
  have h := rounded_sum_close r ws.sum hW ws
  unfold remainder
  generalize ws.sum = W at *
  generalize (ws.map (rounded r W)).sum = e at *
  generalize ws.length = n at *
  constructor
  · by_cases hc : e ≤ r + n
    · omega
    · exfalso
      have : W * (r + n + 1) ≤ W * e := Nat.mul_le_mul_left W (by omega)
      simp only [Nat.mul_add, Nat.mul_one] at this
      rw [Nat.mul_comm r W, Nat.mul_comm n W] at h
      generalize W * r = a at *
      generalize W * n = b at *
      generalize W * e = c at *
      omega
  · by_cases hc : r ≤ e + n
    · omega
    · exfalso
      have : W * (e + n + 1) ≤ W * r := Nat.mul_le_mul_left W (by omega)
      simp only [Nat.mul_add, Nat.mul_one] at this
      rw [Nat.mul_comm r W, Nat.mul_comm n W] at h
      generalize W * r = a at *
      generalize W * n = b at *
      generalize W * e = c at *
      omega

theorem settle_sum (es : List Nat) : ∀ rem : Int, -(es.length : Int) ≤ rem → rem ≤ es.length →
    (settle rem es).sum = (es.sum : Nat) + rem := by
  induction es with
  | nil => intro rem h1 h2; simp at *; simp [settle]; omega
  | cons e es ih =>
    intro rem h1 h2
    simp only [List.length_cons] at h1 h2
    push_cast at h1 h2
    unfold settle
    split
    · rw [List.sum_cons, ih _ (by omega) (by omega), List.sum_cons]; push_cast; omega
    · split
      · rw [List.sum_cons, ih _ (by omega) (by omega), List.sum_cons]; push_cast; omega
      · rw [List.sum_cons, ih _ (by omega) (by omega), List.sum_cons]; push_cast; omega

/-- Compose の配り方は、合計がちょうど残り `r` になる（並びの末尾が枠の末尾に来る）。 -/
theorem composeShares_sum (r : Nat) (ws : List Nat) (hW : ws.sum > 0) : (composeShares r ws).sum = r := by
  have hb := remainder_bounds r ws hW
  unfold composeShares
  rw [settle_sum _ _ (by simpa using hb.1) (by simpa using hb.2)]
  unfold remainder
  omega

/-- 差を合わせても、丸めた長さから 1 px しか動かない（並べる順ごとに見る）。 -/
theorem settle_close (es : List Nat) : ∀ (rem : Int) (i : Nat) (v : Int) (e : Nat),
    (settle rem es)[i]? = some v → es[i]? = some e → v - e ≤ 1 ∧ e - v ≤ 1 := by
  induction es with
  | nil => intro rem i v e h1 _; simp [settle] at h1
  | cons e0 es ih =>
    intro rem i v e h1 h2
    unfold settle at h1
    cases i with
    | zero =>
      simp at h2; subst h2
      split at h1
      · simp at h1; omega
      · split at h1 <;> simp at h1 <;> omega
    | succ i =>
      simp at h2
      split at h1
      · simp at h1; exact ih _ i v e h1 h2
      · split at h1 <;> simp at h1 <;> exact ih _ i v e h1 h2

/-- Compose の配り方で、どの子の長さも比どおりの長さ `r * w / W` との差が 1.5 px 以下（`2 * W` 倍して整数で書く）。 -/
theorem composeShares_close (r : Nat) (ws : List Nat) (hW : ws.sum > 0) (i : Nat) (v : Int) (w : Nat)
    (hv : (composeShares r ws)[i]? = some v) (hw : ws[i]? = some w) :
    2 * ((ws.sum : Int) * v) - 2 * ((r : Int) * w) ≤ 3 * ws.sum ∧ 2 * ((r : Int) * w) - 2 * ((ws.sum : Int) * v) ≤ 3 * ws.sum := by
  have hc := settle_close (ws.map (rounded r ws.sum)) (remainder r ws.sum ws) i v (rounded r ws.sum w) hv (by simp [hw])
  have hr := rounded_close r ws.sum w hW
  generalize ws.sum = W at *
  generalize rounded r W w = e at *
  have h1 : (W : Int) * (v - e) ≤ W * 1 := Int.mul_le_mul_of_nonneg_left hc.1 (by omega)
  have h2 : (W : Int) * (e - v) ≤ W * 1 := Int.mul_le_mul_of_nonneg_left hc.2 (by omega)
  rw [Int.mul_sub] at h1 h2
  have h3 : ((W * e : Nat) : Int) = (W : Int) * e := by push_cast; rfl
  have h4 : ((r * w : Nat) : Int) = (r : Int) * w := by push_cast; rfl
  rw [← h4]; rw [← h3] at h1 h2
  generalize (W : Int) * v = wv at *
  generalize W * e = we at *
  generalize r * w = rw' at *
  omega

end SduiLayoutModel.Linear
