/-
  データソースの状態の移り変わり（State.lean）について証明した性質。

  どの出来事の列のあとでも成り立つ「不変条件」（`Inv`）を決め、
  ・最初の状態で成り立つ（`inv_init`）
  ・どの状態・どの出来事でも、1 歩進めたあとも成り立つ（`inv_step`）
  を示す。この 2 つから、出来事をいくつ・どんな順で与えても成り立つ（`inv_run`）。
  ほかに、取得の番号の決まり（取り消しは今の取得だけ・新しい番号は使ったことのない番号・取得を黙って手放さない）、
  古い結果は捨てる、loadMore は 2 回来ても 1 回だけ、を示す。
-/
import SduiDataModel.State

namespace SduiDataModel

open Lean

/-- どの出来事の列のあとでも成り立つこと。 -/
structure Inv (s : St) : Prop where
  /-- 1 ページ目の取得と続きの取得は同時に走らない。 -/
  exclusive : s.inFlight = none ∨ s.moreInFlight = none
  /-- 今の取得の番号は、これまでに配った番号のどれか。 -/
  inFlightLe : ∀ id, s.inFlight = some id → id ≤ s.lastID
  moreLe : ∀ id, s.moreInFlight = some id → id ≤ s.lastID
  /-- `loading` なら必ず取得が走っている（取り消し忘れで `loading` のまま止まらない）。 -/
  loading : s.status = .loading → s.inFlight ≠ none
  /-- 続きの取得が走るのは、1 ページ目を読み終えている（`success`）ときだけ。 -/
  more : s.moreInFlight ≠ none → s.status = .success
  /-- 途中で止めた印が付くのは、取得が走っておらず、値を受け取っている（`success`）か、読む前に戻した（`idle`）ときだけ。 -/
  interrupted : s.interrupted = true → s.inFlight = none ∧ (s.status = .success ∨ s.status = .idle)
  /-- 取得が走っている間は `loading` か、購読が値を流している `success`。 -/
  inFlightStatus : s.inFlight ≠ none → s.status = .loading ∨ s.status = .success

/-! ## 小さな補題：1 つの手続きが変えないもの -/

section lemmas
variable (src : Source) (s : St) (v : Json)

@[simp] theorem firstPage_status : (firstPage src s v).status = s.status := by
  unfold firstPage; split <;> rfl
@[simp] theorem firstPage_active : (firstPage src s v).active = s.active := by
  unfold firstPage; split <;> rfl
@[simp] theorem firstPage_inFlight : (firstPage src s v).inFlight = s.inFlight := by
  unfold firstPage; split <;> rfl
@[simp] theorem firstPage_more : (firstPage src s v).moreInFlight = s.moreInFlight := by
  unfold firstPage; split <;> rfl
@[simp] theorem firstPage_interrupted : (firstPage src s v).interrupted = s.interrupted := by
  unfold firstPage; split <;> rfl
@[simp] theorem firstPage_value : (firstPage src s v).value = v := by
  unfold firstPage; split <;> rfl
@[simp] theorem firstPage_error : (firstPage src s v).error = none := by
  unfold firstPage; split <;> rfl
@[simp] theorem firstPage_lastID : (firstPage src s v).lastID = s.lastID := by
  unfold firstPage; split <;> rfl
@[simp] theorem written_status : (written src s v).status = s.status := by simp [written]
@[simp] theorem written_active : (written src s v).active = s.active := by simp [written]
@[simp] theorem written_inFlight : (written src s v).inFlight = s.inFlight := by simp [written]
@[simp] theorem written_more : (written src s v).moreInFlight = s.moreInFlight := by simp [written]
@[simp] theorem written_interrupted : (written src s v).interrupted = s.interrupted := by simp [written]
@[simp] theorem written_lastID : (written src s v).lastID = s.lastID := by simp [written]

@[simp] theorem appendPage_status : (appendPage src s v).status = s.status := by
  unfold appendPage; split <;> rfl
@[simp] theorem appendPage_active : (appendPage src s v).active = s.active := by
  unfold appendPage; split <;> rfl
@[simp] theorem appendPage_inFlight : (appendPage src s v).inFlight = s.inFlight := by
  unfold appendPage; split <;> rfl
@[simp] theorem appendPage_more : (appendPage src s v).moreInFlight = none := by
  unfold appendPage; split <;> rfl
@[simp] theorem appendPage_interrupted : (appendPage src s v).interrupted = s.interrupted := by
  unfold appendPage; split <;> rfl
@[simp] theorem appendPage_lastID : (appendPage src s v).lastID = s.lastID := by
  unfold appendPage; split <;> rfl

end lemmas

section cancel
variable (s : St)
@[simp] theorem cancelMore_fst : (cancelMore s).1 = { s with moreInFlight := none } := by
  unfold cancelMore; split
  · rfl
  · next h => cases s; simp_all
@[simp] theorem cancelMore_snd : (cancelMore s).2 = (match s.moreInFlight with | some id => [Effect.cancel id] | none => []) := by
  unfold cancelMore; split <;> simp_all

@[simp] theorem fetch_inFlight : (fetch s).1.inFlight = some (s.lastID + 1) := by unfold fetch; rfl
@[simp] theorem fetch_more : (fetch s).1.moreInFlight = none := by unfold fetch; rfl
@[simp] theorem fetch_lastID : (fetch s).1.lastID = s.lastID + 1 := by unfold fetch; rfl
@[simp] theorem fetch_status : (fetch s).1.status = .loading := by unfold fetch; rfl
@[simp] theorem fetch_interrupted : (fetch s).1.interrupted = false := by unfold fetch; rfl
@[simp] theorem fetch_active : (fetch s).1.active = s.active := by unfold fetch; rfl
@[simp] theorem fetch_snd : (fetch s).2 =
    (match s.moreInFlight with | some id => [Effect.cancel id] | none => []) ++
    (match s.inFlight with | some old => [Effect.cancel old] | none => []) ++ [.fetch (s.lastID + 1)] := by
  unfold fetch; rw [cancelMore_snd]; rfl
end cancel

theorem inv_fetch (s : St) : Inv (fetch s).1 := by
  constructor <;> simp

/-! ## 不変条件 -/

theorem inv_init (src : Source) : Inv (St.init src) := by
  constructor <;> simp [St.init]

theorem inv_step (src : Source) (s : St) (e : Event) (h : Inv s) : Inv (step src s e).1 := by
  obtain ⟨hx, hi, hm, hl, hmo, hint, his⟩ := h
  cases e with
  | start c =>
    simp only [step]
    split
    · exact inv_fetch _
    split
    · exact inv_fetch _
    split
    · exact inv_fetch _
    exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
  | stop =>
    simp only [step]
    split
    · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
    · next id hn =>
      have hmn : s.moreInFlight = none := by
        rcases hx with h' | h'
        · simp_all
        · exact h'
      split
      · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
      · rcases his (by simp [hn]) with h' | h'
        · constructor <;> simp_all
        · constructor <;> simp_all
  | loadMore =>
    simp only [step]
    split
    · next hg =>
      simp only [Bool.and_eq_true, Option.isNone_iff_eq_none, Option.isSome_iff_ne_none] at hg
      obtain ⟨⟨⟨⟨⟨_, ha⟩, hs⟩, hn⟩, _⟩, _⟩ := hg
      constructor <;> simp_all
    · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
  | reload =>
    simp only [step]
    constructor <;> simp
  | refresh =>
    simp only [step]; split
    · exact inv_fetch _
    · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
  | changed =>
    simp only [step]; split
    · exact inv_fetch _
    · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
  | write v =>
    simp only [step]
    split
    · exact inv_fetch _
    · constructor <;> simp_all
  | succeeded id v =>
    simp only [step]
    split
    · next hmid =>
      have hn : s.inFlight = none := by
        rcases hx with h' | h'
        · exact h'
        · simp_all
      constructor <;> simp_all
    split
    · next _ hid =>
      have hn : s.moreInFlight = none := by
        rcases hx with h' | h'
        · simp_all
        · exact h'
      have hint' : s.interrupted = false := by
        cases hb : s.interrupted
        · rfl
        · simp_all
      constructor <;> simp_all
    · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
  | received id v =>
    simp only [step]
    split
    · next hid =>
      have hn : s.moreInFlight = none := by
        rcases hx with h' | h'
        · simp_all
        · exact h'
      have hint' : s.interrupted = false := by
        cases hb : s.interrupted
        · rfl
        · simp_all
      repeat' split
      all_goals constructor <;> simp_all
    · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
  | finished id =>
    simp only [step]
    split
    · next hid =>
      have hn : s.moreInFlight = none := by
        rcases hx with h' | h'
        · simp_all
        · exact h'
      have hint' : s.interrupted = false := by
        cases hb : s.interrupted
        · rfl
        · simp_all
      split <;> constructor <;> simp_all
    · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩
  | failed id err =>
    simp only [step]
    split
    · next hmid =>
      have hn : s.inFlight = none := by
        rcases hx with h' | h'
        · exact h'
        · simp_all
      constructor <;> simp_all
    split
    · next _ hid =>
      have hn : s.moreInFlight = none := by
        rcases hx with h' | h'
        · simp_all
        · exact h'
      have hint' : s.interrupted = false := by
        cases hb : s.interrupted
        · rfl
        · simp_all
      constructor <;> simp_all
    · exact ⟨hx, hi, hm, hl, hmo, hint, his⟩

/-- 出来事の列を順に与える。 -/
def run (src : Source) (s : St) : List Event → St
  | [] => s
  | e :: es => run src (step src s e).1 es

/-- 出来事をいくつ・どんな順で与えても、不変条件は崩れない。 -/
theorem inv_run (src : Source) (es : List Event) : Inv (run src (St.init src) es) := by
  suffices ∀ s, Inv s → Inv (run src s es) from this _ (inv_init src)
  induction es with
  | nil => intro s h; exact h
  | cons e es ih => intro s h; exact ih _ (inv_step src s e h)

/-! ## 取得の番号の決まり -/

/-- 取り消すのは、今走っている取得（1 ページ目か続き）だけ。 -/
theorem cancel_only_current (src : Source) (s : St) (e : Event) (id : Nat)
    (h : Effect.cancel id ∈ (step src s e).2) : s.inFlight = some id ∨ s.moreInFlight = some id := by
  cases e <;> simp only [step] at h ⊢
  all_goals (repeat' split at h)
  all_goals (try simp_all [fetch_snd])
  all_goals (repeat' split at h)
  all_goals (try simp_all)
  all_goals (try omega)

/-- 新しく始める取得の番号は、これまでに配ったどの番号よりも大きく、始めた取得として覚える。 -/
theorem fetch_fresh (src : Source) (s : St) (e : Event) (id : Nat)
    (h : Effect.fetch id ∈ (step src s e).2) :
    id = s.lastID + 1 ∧ (step src s e).1.lastID = id ∧
      ((step src s e).1.inFlight = some id ∨ (step src s e).1.moreInFlight = some id) := by
  cases e <;> simp only [step] at h ⊢
  all_goals (repeat' split at h)
  all_goals (try simp_all [fetch_snd])
  all_goals (repeat' split at h)
  all_goals (try simp_all)
  all_goals (try omega)
  all_goals (repeat' split)
  all_goals (try simp_all)
  all_goals (try omega)

/-- 出来事 `e` が番号 `id` の取得の終わりを知らせる（1 回きりの成功・流し終えた・失敗）。 -/
def Event.completes : Event → Nat → Prop
  | .succeeded i _, id => i = id
  | .finished i, id => i = id
  | .failed i _, id => i = id
  | _, _ => False

/-- 取得を黙って手放さない：走っていた 1 ページ目の取得は、1 歩のあと、まだ覚えているか、取り消しを出したか、
  その取得自身が終わったかのどれか。 -/
theorem inFlight_not_leaked (src : Source) (s : St) (e : Event) (id : Nat) (h : s.inFlight = some id) :
    (step src s e).1.inFlight = some id ∨ Effect.cancel id ∈ (step src s e).2 ∨ e.completes id := by
  cases e <;> simp only [step, Event.completes]
  all_goals (repeat' split)
  all_goals (try simp_all [fetch_snd])

/-- 続きの取得も同じ。 -/
theorem more_not_leaked (src : Source) (s : St) (e : Event) (id : Nat) (h : s.moreInFlight = some id) :
    (step src s e).1.moreInFlight = some id ∨ Effect.cancel id ∈ (step src s e).2 ∨ e.completes id := by
  cases e <;> simp only [step, Event.completes]
  all_goals (repeat' split)
  all_goals (try simp_all [fetch_snd])

/-- 取り消した古い取得（今の番号でないもの）の結果は、何も変えずに捨てる。 -/
theorem stale_ignored (src : Source) (s : St) (id : Nat) (v : Json) (err : Err)
    (h1 : s.inFlight ≠ some id) (h2 : s.moreInFlight ≠ some id) :
    step src s (.succeeded id v) = (s, []) ∧ step src s (.received id v) = (s, []) ∧
      step src s (.finished id) = (s, []) ∧ step src s (.failed id err) = (s, []) := by
  simp [step, h1, h2]

/-- `loadMore` が続けて 2 回来ても、取得するのは 1 回だけ。 -/
theorem loadMore_once (src : Source) (s : St) :
    (step src (step src s .loadMore).1 .loadMore).2 = [] ∨ (step src s .loadMore).2 = [] := by
  simp only [step]
  split
  · left; simp
  · right; rfl

/-- `setData` は書いた値を必ず見せる。取得中（`loading`）でなければ、取得も取り消しもせずに `success` にする。 -/
theorem write_shows (src : Source) (s : St) (v : Json) :
    (step src s (.write v)).1.value = v ∧ (step src s (.write v)).1.error = none ∧
      (s.status ≠ .loading → (step src s (.write v)).2 = [] ∧ (step src s (.write v)).1.status = .success) := by
  simp only [step]
  split
  · simp_all [fetch, written]
  · simp_all [written]

/-- 1 ページ目を読む前は、続きは無い。 -/
theorem hasMore_before_first_page (src : Source) (s : St) (h : s.pages = 0) : s.hasMore src = false := by
  unfold St.hasMore; split
  · rfl
  · simp [h]

/-- 取得し直すのを待つのは、表示中で、ほかの取得が走っていないときだけ。 -/
theorem refresh_waits_quietly (src : Source) (s : St) (h : (s.refreshDelay src).isSome) :
    s.active = true ∧ s.inFlight = none ∧ s.moreInFlight = none := by
  unfold St.refreshDelay at h
  split at h
  · split at h
    · next hc => simp_all
    · simp at h
  · simp at h

/-- 待つ秒数は、続けて何回失敗しても間隔の 8 倍まで。 -/
theorem backoff_le (interval failures : Nat) : backoffDelay interval failures ≤ 8 * interval := by
  unfold backoffDelay
  have : 2 ^ min failures 3 ≤ 2 ^ 3 := Nat.pow_le_pow_right (by decide) (Nat.min_le_right _ _)
  calc interval * 2 ^ min failures 3 ≤ interval * 2 ^ 3 := Nat.mul_le_mul_left _ this
    _ = 8 * interval := by omega

/-- 配った番号は減らない（同じ番号を 2 度配らない）。 -/
theorem lastID_mono (src : Source) (s : St) (e : Event) : s.lastID ≤ (step src s e).1.lastID := by
  cases e <;> simp only [step]
  all_goals (repeat' split)
  all_goals (try simp_all)
  all_goals (try omega)

/-- `stop` を挟まずに `start` が 2 回来ても、2 回目は何も取得しない（購読は 1 つのまま）。 -/
theorem start_twice (src : Source) (s : St) :
    (step src (step src s (.start false)).1 (.start false)).2 = [] := by
  simp only [step]
  split
  · simp_all
  split
  · simp_all
  split
  · simp at *
  · simp_all

/-- アクションが待っている取得（`reload`）は、消えても止めずに続ける。 -/
theorem reload_survives_stop (src : Source) (s : St) :
    (step src (step src s .reload).1 .stop).2 = [] ∧
      (step src (step src s .reload).1 .stop).1.inFlight = (step src s .reload).1.inFlight := by
  simp [step]

/-- 続きのページの取得も、消えても止めない。 -/
theorem more_survives_stop (src : Source) (s : St) (id : Nat) (hm : s.moreInFlight = some id) (h : Inv s) :
    (step src s .stop).2 = [] ∧ (step src s .stop).1.moreInFlight = some id := by
  have hn : s.inFlight = none := by
    rcases h.exclusive with h' | h'
    · exact h'
    · simp_all
  simp [step, hn, hm]

/-- 値を受け取る前に `stop` で止めた取得は、`load` が `manual` でも、次の `start` で必ず取得し直す
  （読み込み中の表示のまま残らない）。 -/
theorem stopped_loading_resumes (src : Source) (s : St) (c : Bool) (id : Nat)
    (hl : s.status = .loading) (h : Effect.cancel id ∈ (step src s .stop).2) :
    (step src (step src s .stop).1 (.start c)).1.status = .loading ∧
      (step src (step src s .stop).1 (.start c)).1.inFlight = some (s.lastID + 1) := by
  simp only [step] at h ⊢
  split at h
  · simp at h
  · next hn =>
    split at h
    · simp at h
    · next ha => simp_all

end SduiDataModel
