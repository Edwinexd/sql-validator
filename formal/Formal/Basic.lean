-- Relational Algebra engine for sql-validator: formal model.
-- Copyright (C) 2026 Edwin Sundberg. GPL-3.0-or-later.
import Mathlib

/-!
# Tuples, schemas and agreement

Shared by the relational-algebra and SQL semantics.
-/

set_option linter.unusedSectionVars false
set_option linter.unusedDecidableInType false

namespace RA

/-- Attribute (column) names. -/
abbrev Attr := String

variable {V : Type} [DecidableEq V]

/-- A tuple maps every attribute to a value; only the attributes in the
schema it is used with matter. -/
abbrev Tup (V : Type) := Attr → V

/-- Two tuples agree on the attributes in `s`. -/
def Agree (s : List Attr) (t u : Tup V) : Prop := ∀ a ∈ s, t a = u a

instance (s : List Attr) (t u : Tup V) : Decidable (Agree s t u) :=
  inferInstanceAs (Decidable (∀ a ∈ s, t a = u a))

theorem Agree.refl (s : List Attr) (t : Tup V) : Agree s t t := fun _ _ => rfl

theorem Agree.symm {s : List Attr} {t u : Tup V} (h : Agree s t u) : Agree s u t :=
  fun a ha => (h a ha).symm

theorem Agree.trans {s : List Attr} {t u w : Tup V} (h₁ : Agree s t u) (h₂ : Agree s u w) :
    Agree s t w := fun a ha => (h₁ a ha).trans (h₂ a ha)

theorem Agree.mono {s s' : List Attr} {t u : Tup V} (h : Agree s t u) (hs : ∀ a ∈ s', a ∈ s) :
    Agree s' t u := fun a ha => h a (hs a ha)

theorem agree_append {s₁ s₂ : List Attr} {t u : Tup V} :
    Agree (s₁ ++ s₂) t u ↔ Agree s₁ t u ∧ Agree s₂ t u := by
  simp [Agree, or_imp, forall_and]

/-- A list of rows *represents* the relation `P` over schema `s`: a tuple is in
`P` exactly when some row agrees with it on `s`. -/
def Represents (s : List Attr) (rows : List (Tup V)) (P : Tup V → Prop) : Prop :=
  ∀ t, (∃ u ∈ rows, Agree s t u) ↔ P t

/-- No two rows agree on `s`: the rows form a set, not a bag. -/
def Distinct (s : List Attr) (rows : List (Tup V)) : Prop :=
  rows.Pairwise (fun u w => ¬ Agree s u w)

/-- A predicate on tuples only depends on the attributes in `s`. -/
def DependsOn (s : List Attr) (P : Tup V → Prop) : Prop :=
  ∀ t u, Agree s t u → (P t ↔ P u)

/-! ### Duplicate elimination (SQL `DISTINCT`), keeping first occurrences -/

/-- Walk the rows, keeping a row unless it agrees on `s` with one kept before. -/
def dedupAux (s : List Attr) : List (Tup V) → List (Tup V) → List (Tup V)
  | _, [] => []
  | seen, t :: ts =>
    if seen.any (fun w => decide (Agree s t w)) then dedupAux s seen ts
    else t :: dedupAux s (t :: seen) ts

/-- Remove rows that agree on `s` with an earlier row. -/
def dedup (s : List Attr) (l : List (Tup V)) : List (Tup V) := dedupAux s [] l

theorem mem_dedupAux {s : List Attr} {seen l : List (Tup V)} {u : Tup V}
    (h : u ∈ dedupAux s seen l) : u ∈ l := by
  induction l generalizing seen with
  | nil => simp [dedupAux] at h
  | cons t ts ih =>
    simp only [dedupAux] at h
    split at h
    · exact List.mem_cons_of_mem _ (ih h)
    · rcases List.mem_cons.mp h with rfl | h
      · exact List.mem_cons_self
      · exact List.mem_cons_of_mem _ (ih h)

theorem dedupAux_cover {s : List Attr} {seen l : List (Tup V)} {u : Tup V} (h : u ∈ l) :
    (∃ w ∈ seen, Agree s u w) ∨ ∃ w ∈ dedupAux s seen l, Agree s u w := by
  induction l generalizing seen with
  | nil => simp at h
  | cons t ts ih =>
    simp only [dedupAux]
    rcases List.mem_cons.mp h with rfl | h
    · split
      · rename_i hany
        simp only [List.any_eq_true, decide_eq_true_eq] at hany
        exact Or.inl hany
      · exact Or.inr ⟨u, List.mem_cons_self, Agree.refl s u⟩
    · split
      · exact ih h
      · rcases ih (seen := t :: seen) h with ⟨w, hw, hag⟩ | ⟨w, hw, hag⟩
        · rcases List.mem_cons.mp hw with rfl | hw
          · exact Or.inr ⟨w, List.mem_cons_self, hag⟩
          · exact Or.inl ⟨w, hw, hag⟩
        · exact Or.inr ⟨w, List.mem_cons_of_mem _ hw, hag⟩

/-- Rows kept by `dedupAux` disagree with everything seen before, and with each other. -/
theorem dedupAux_distinct (s : List Attr) (seen l : List (Tup V)) :
    (∀ w ∈ dedupAux s seen l, ∀ x ∈ seen, ¬ Agree s w x) ∧
      (dedupAux s seen l).Pairwise (fun u w => ¬ Agree s u w) := by
  induction l generalizing seen with
  | nil => simp [dedupAux]
  | cons t ts ih =>
    simp only [dedupAux]
    split
    · exact ih seen
    · rename_i hany
      simp only [List.any_eq_true, decide_eq_true_eq, not_exists, not_and] at hany
      obtain ⟨h1, h2⟩ := ih (t :: seen)
      refine ⟨?_, ?_⟩
      · intro w hw x hx
        rcases List.mem_cons.mp hw with rfl | hw
        · exact hany x hx
        · exact h1 w hw x (List.mem_cons_of_mem _ hx)
      · refine List.pairwise_cons.mpr ⟨fun w hw hag => ?_, h2⟩
        exact h1 w hw t List.mem_cons_self hag.symm

theorem mem_dedup {s : List Attr} {l : List (Tup V)} {u : Tup V} (h : u ∈ dedup s l) : u ∈ l :=
  mem_dedupAux h

theorem dedup_cover {s : List Attr} {l : List (Tup V)} {u : Tup V} (h : u ∈ l) :
    ∃ w ∈ dedup s l, Agree s u w := by
  rcases dedupAux_cover (s := s) (seen := []) h with ⟨w, hw, _⟩ | h'
  · simp at hw
  · exact h'

theorem dedup_distinct (s : List Attr) (l : List (Tup V)) : Distinct s (dedup s l) :=
  (dedupAux_distinct s [] l).2

/-- Representation through `dedup`. -/
theorem represents_dedup {s : List Attr} {l : List (Tup V)} {P : Tup V → Prop}
    (h : Represents s l P) : Represents s (dedup s l) P := by
  intro t
  rw [← h t]
  constructor
  · rintro ⟨u, hu, hag⟩
    exact ⟨u, mem_dedup hu, hag⟩
  · rintro ⟨u, hu, hag⟩
    obtain ⟨w, hw, hag'⟩ := dedup_cover (s := s) hu
    exact ⟨w, hw, hag.trans hag'⟩

/-- Filtering a duplicate-free list keeps it duplicate-free. -/
theorem Distinct.filter {s : List Attr} {l : List (Tup V)} (h : Distinct s l) (p : Tup V → Bool) :
    Distinct s (l.filter p) := List.Pairwise.filter p h

/-- Duplicate-free on fewer attributes implies duplicate-free on more. -/
theorem Distinct.mono {s s' : List Attr} {l : List (Tup V)} (h : Distinct s l)
    (hs : ∀ a ∈ s, a ∈ s') : Distinct s' l :=
  h.imp fun hn hag => hn (hag.mono hs)

end RA
