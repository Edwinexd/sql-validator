-- Relational Algebra engine for sql-validator: formal model.
-- Copyright (C) 2026 Edwin Sundberg. GPL-3.0-or-later.
import Formal.Syntax

/-!
# Lemmas about the SQL constructs
-/

set_option linter.unusedSectionVars false
set_option linter.unusedDecidableInType false
set_option linter.unusedVariables false

namespace RA

variable {V : Type} [DecidableEq V] [Inhabited V] {D : DB V}

theorem agree_congr {s s' : List Attr} (h : ∀ a, a ∈ s ↔ a ∈ s') {t u : Tup V} :
    Agree s t u ↔ Agree s' t u :=
  ⟨fun hag a ha => hag a ((h a).mpr ha), fun hag a ha => hag a ((h a).mp ha)⟩

/-- A row of a representation is in the relation. -/
theorem Represents.mem {s : List Attr} {rows : List (Tup V)} {P : Tup V → Prop}
    (h : Represents s rows P) {u : Tup V} (hu : u ∈ rows) : P u :=
  (h u).mp ⟨u, hu, Agree.refl s u⟩

/-- Every tuple of the relation agrees with some row. -/
theorem Represents.row {s : List Attr} {rows : List (Tup V)} {P : Tup V → Prop}
    (h : Represents s rows P) {t : Tup V} (ht : P t) : ∃ u ∈ rows, Agree s t u :=
  (h t).mpr ht

theorem Represents.congr {s s' : List Attr} (hs : ∀ a, a ∈ s ↔ a ∈ s')
    {rows : List (Tup V)} {P : Tup V → Prop} (h : Represents s rows P) : Represents s' rows P := by
  intro t
  rw [← h t]
  simp only [agree_congr hs]

theorem Distinct.congr {s s' : List Attr} (hs : ∀ a, a ∈ s ↔ a ∈ s') {rows : List (Tup V)}
    (h : Distinct s rows) : Distinct s' rows :=
  h.imp fun hn hag => hn ((agree_congr hs).mpr hag)

/-! ### Conditions -/

@[simp] theorem holds_pred (p : Tup V → Bool) (t : Tup V) (env : List (Tup V)) :
    (Cond.pred p).holds D (t :: env) = p t := by
  simp [Cond.holds]

theorem holds_corr (attrs : List Attr) (i j : Nat) (env : List (Tup V)) :
    (corr attrs i j : Cond V).holds D env =
      decide (∀ a ∈ attrs, (env.getD i default) a = (env.getD j default) a) := by
  induction attrs with
  | nil => simp [corr, Cond.holds]
  | cons a as ih =>
    simp only [corr, List.foldr_cons] at ih ⊢
    simp [Cond.holds, ih]

/-! ### Joined rows -/

theorem agree_combine_left (sl : List Attr) (u v : Tup V) : Agree sl (combine sl u v) u := by
  intro a ha
  simp [combine, ha]

theorem combine_of_not_mem {sl : List Attr} {a : Attr} (ha : a ∉ sl) (u v : Tup V) :
    combine sl u v a = v a := by
  simp [combine, ha]

/-- The joined row agrees with the right row wherever the left row does on shared columns. -/
theorem agree_combine_right {sl sr : List Attr} {u v : Tup V}
    (h : ∀ a ∈ sr, a ∈ sl → u a = v a) : Agree sr (combine sl u v) v := by
  intro a ha
  by_cases hl : a ∈ sl
  · simp [combine, hl, h a ha hl]
  · simp [combine, hl]

/-! ### `SELECT a AS f a, …` -/

/-- Renaming every column `a` of `s` to `f a`: the new column `f a` holds the old value of `a`. -/
theorem asRow_map {s : List Attr} {f : Attr → Attr} (hn : (s.map f).Nodup) {a : Attr}
    (ha : a ∈ s) (u : Tup V) : asRow (s.map fun a => (a, f a)) u (f a) = u a := by
  induction s with
  | nil => simp at ha
  | cons b s ih =>
    simp only [List.map_cons, List.nodup_cons, List.mem_map] at hn
    simp only [asRow, List.map_cons, List.find?_cons]
    by_cases hb : f b = f a
    · have : b = a := by
        by_contra hne
        rcases List.mem_cons.mp ha with rfl | ha'
        · exact hne rfl
        · exact hn.1 ⟨a, ha', hb.symm⟩
      subst this
      simp
    · have ha' : a ∈ s := by
        rcases List.mem_cons.mp ha with rfl | ha'
        · exact absurd rfl hb
        · exact ha'
      have := ih hn.2 ha'
      have hb' : (f b == f a) = false := by simpa using hb
      simp only [asRow, hb'] at this ⊢
      simpa [List.find?_map, Function.comp_def] using this

/-- `SELECT a AS a, …` over the columns `s` keeps the row's values on `s`. -/
theorem agree_asRow_self {s : List Attr} (hn : s.Nodup) (u : Tup V) :
    Agree s (asRow (s.map fun a => (a, a)) u) u := by
  intro a ha
  have := asRow_map (f := id) (by simpa using hn) ha u
  simpa using this

/-! ### Positional matching in UNION / INTERSECT / EXCEPT -/

theorem lookup_zip_self (s : List Attr) (a : Attr) :
    (s.zip s).lookup a = if a ∈ s then some a else none := by
  induction s with
  | nil => simp
  | cons b s ih =>
    simp only [List.zip_cons_cons, List.lookup_cons, List.mem_cons]
    by_cases h : a = b
    · subst h; simp
    · have : (a == b) = false := by simpa using h
      simp [this, ih, h]

/-- When both sides have the same columns in the same order, positional matching is the identity. -/
@[simp] theorem posRename_self (s : List Attr) (v : Tup V) : posRename s s v = v := by
  funext a
  simp only [posRename, lookup_zip_self]
  split_ifs <;> rfl

@[simp] theorem posRename_self' (s : List Attr) : (posRename s s : Tup V → Tup V) = id :=
  funext (posRename_self s)

theorem schema_align (ql qr : Query V) : (align D ql qr).schema D = ql.schema D := by
  unfold align
  split
  · assumption
  · simp [Query.schema, Function.comp_def]

/-- The aligned right operand represents the same relation, now with the left column order. -/
theorem align_correct {ql qr : Query V} {sl sr : List Attr} {P : Tup V → Prop}
    (hl : ql.schema D = sl) (hr : qr.schema D = sr) (hn : sl.Nodup) (hp : sl.Perm sr)
    (hrep : Represents sr (qr.eval D) P) (hdis : Distinct sr (qr.eval D)) :
    Represents sl ((align D ql qr).eval D) P ∧ Distinct sl ((align D ql qr).eval D) := by
  have hmem : ∀ a, a ∈ sr ↔ a ∈ sl := fun a => hp.mem_iff.symm
  unfold align
  split
  · exact ⟨hrep.congr hmem, hdis.congr hmem⟩
  · rw [hl]
    simp only [Query.eval]
    have hag : ∀ v : Tup V, Agree sl (asRow (sl.map fun a => (a, a)) v) v := agree_asRow_self hn
    refine ⟨?_, ?_⟩
    · intro t
      rw [← (hrep.congr hmem) t]
      constructor
      · rintro ⟨x, hx, htx⟩
        obtain ⟨v, hv, rfl⟩ := List.mem_map.mp hx
        exact ⟨v, hv, htx.trans (hag v)⟩
      · rintro ⟨v, hv, htv⟩
        exact ⟨_, List.mem_map_of_mem hv, htv.trans (hag v).symm⟩
    · refine List.pairwise_map.mpr ((hdis.congr hmem).imp fun hn' hag' => hn' ?_)
      exact ((hag _).symm.trans hag').trans (hag _)

end RA
