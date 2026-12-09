-- Relational Algebra engine for sql-validator: formal model.
-- Copyright (C) 2026 Edwin Sundberg. GPL-3.0-or-later.
import Formal.Lemmas

/-!
# Correctness of the translation

For every well-formed relational-algebra expression `e`, the SQL query
`tr D e`, evaluated with SQL's bag semantics,

* has exactly the columns of `e` (`schema`),
* returns exactly the tuples of `e`'s relational-algebra result (`rep`), and
* returns no duplicate rows (`distinct`), so row counts are right too.

The other two fields (`nodup`, `closed`) are invariants the induction needs.
-/

set_option linter.unusedSectionVars false
set_option linter.unusedDecidableInType false
set_option linter.unusedVariables false

namespace RA

variable {V : Type} [DecidableEq V] [Inhabited V] (D : DB V)

/-- What the translation guarantees for an expression. -/
structure Correct (e : Expr V) : Prop where
  schema : (tr D e).schema D = e.schema D
  nodup : (e.schema D).Nodup
  closed : DependsOn (e.schema D) (e.sem D)
  rep : Represents (e.schema D) ((tr D e).eval D) (e.sem D)
  distinct : Distinct (e.schema D) ((tr D e).eval D)

variable {D}

/-! ## Unary operators -/

theorem correct_table (n : String) (h : (Expr.table n : Expr V).WF D) : Correct D (.table n) where
  schema := rfl
  nodup := h.1
  closed := fun t t' hag =>
    ⟨fun ⟨u, hu, h'⟩ => ⟨u, hu, hag.symm.trans h'⟩, fun ⟨u, hu, h'⟩ => ⟨u, hu, hag.trans h'⟩⟩
  rep := fun _ => Iff.rfl
  distinct := h.2

theorem correct_select {p : Tup V → Bool} {e : Expr V} (h : Correct D e)
    (hp : DependsOn (e.schema D) (fun t => p t = true)) : Correct D (.select p e) where
  schema := by simp [tr, Query.schema, Expr.schema, h.schema]
  nodup := by simpa [Expr.schema] using h.nodup
  closed := fun t u hag => and_congr (h.closed t u hag) (hp t u hag)
  rep := by
    intro t
    simp only [tr, Query.eval, Expr.sem, Expr.schema, List.mem_filter, holds_pred]
    constructor
    · rintro ⟨u, ⟨hu, hpu⟩, hag⟩
      exact ⟨(h.closed t u hag).mpr (h.rep.mem hu), (hp t u hag).mpr hpu⟩
    · rintro ⟨hs, hpt⟩
      obtain ⟨u, hu, hag⟩ := h.rep.row hs
      exact ⟨u, ⟨hu, (hp t u hag).mp hpt⟩, hag⟩
  distinct := by simpa [tr, Query.eval, Expr.schema] using h.distinct.filter _

theorem correct_project {cols : List Attr} {e : Expr V} (h : Correct D e) (hn : cols.Nodup)
    (hsub : ∀ a ∈ cols, a ∈ e.schema D) : Correct D (.project cols e) where
  schema := rfl
  nodup := hn
  closed := fun t t' hag => by
    simp only [Expr.sem, Expr.schema] at hag ⊢
    exact ⟨fun ⟨u, hu, h'⟩ => ⟨u, hu, hag.symm.trans h'⟩, fun ⟨u, hu, h'⟩ => ⟨u, hu, hag.trans h'⟩⟩
  rep := by
    simp only [tr, Query.eval, Expr.schema]
    apply represents_dedup
    intro t
    simp only [Expr.sem]
    constructor
    · rintro ⟨u, hu, hag⟩
      exact ⟨u, h.rep.mem hu, hag⟩
    · rintro ⟨u, hu, hag⟩
      obtain ⟨w, hw, huw⟩ := h.rep.row hu
      exact ⟨w, hw, hag.trans (huw.mono hsub)⟩
  distinct := by simpa [tr, Query.eval, Expr.schema] using dedup_distinct cols ((tr D e).eval D)

theorem correct_distinct {e : Expr V} (h : Correct D e) : Correct D (.distinct e) where
  schema := by simp [tr, Query.schema, Expr.schema, h.schema]
  nodup := by simpa [Expr.schema] using h.nodup
  closed := by simpa [Expr.sem, Expr.schema] using h.closed
  rep := by
    simp only [tr, Query.eval, Expr.schema, Expr.sem, h.schema]
    exact represents_dedup h.rep
  distinct := by
    simp only [tr, Query.eval, Expr.schema, h.schema]
    exact dedup_distinct _ _

theorem correct_rename {ren : Attr → Attr} {e : Expr V} (h : Correct D e)
    (hn : (e.schema D |>.map ren).Nodup) : Correct D (.rename ren e) where
  schema := by simp [tr, Query.schema, Expr.schema, h.schema, Function.comp_def]
  nodup := hn
  closed := fun t t' hag => by
    simp only [Expr.sem, Expr.schema] at hag ⊢
    have key : ∀ a ∈ e.schema D, t (ren a) = t' (ren a) :=
      fun a ha => hag (ren a) (List.mem_map_of_mem ha)
    constructor
    · rintro ⟨u, hu, h'⟩; exact ⟨u, hu, fun a ha => (key a ha).symm.trans (h' a ha)⟩
    · rintro ⟨u, hu, h'⟩; exact ⟨u, hu, fun a ha => (key a ha).trans (h' a ha)⟩
  rep := by
    intro t
    simp only [tr, Query.eval, Expr.sem, Expr.schema, h.schema, List.mem_map]
    have hval : ∀ (w : Tup V), ∀ a ∈ e.schema D,
        asRow ((e.schema D).map fun a => (a, ren a)) w (ren a) = w a :=
      fun w a ha => asRow_map hn ha w
    constructor
    · rintro ⟨x, ⟨w, hw, rfl⟩, hag⟩
      refine ⟨w, h.rep.mem hw, fun a ha => ?_⟩
      rw [hag (ren a) (List.mem_map_of_mem ha), hval w a ha]
    · rintro ⟨u, hu, hval'⟩
      obtain ⟨w, hw, huw⟩ := h.rep.row hu
      refine ⟨_, ⟨w, hw, rfl⟩, fun b hb => ?_⟩
      obtain ⟨a, ha, rfl⟩ := List.mem_map.mp hb
      rw [hval w a ha, hval' a ha, huw a ha]
  distinct := by
    simp only [tr, Query.eval, Expr.schema, h.schema, Distinct]
    refine List.pairwise_map.mpr (h.distinct.imp fun hne hag => hne fun a ha => ?_)
    have := hag (ren a) (List.mem_map_of_mem ha)
    rwa [asRow_map hn ha, asRow_map hn ha] at this

/-! ## Joins -/

/-- The rows of `CROSS JOIN` represent the cross product. -/
theorem cross_rows {l r : Expr V} (hl : Correct D l) (hr : Correct D r)
    (hdisj : ∀ a ∈ l.schema D, a ∉ r.schema D) :
    Represents (l.schema D ++ r.schema D) ((Query.cross (tr D l) (tr D r)).eval D)
      (fun t => ∃ u v, l.sem D u ∧ r.sem D v ∧ Agree (l.schema D) t u ∧ Agree (r.schema D) t v) ∧
    Distinct (l.schema D ++ r.schema D) ((Query.cross (tr D l) (tr D r)).eval D) := by
  simp only [Query.eval, hl.schema]
  have hright : ∀ u v : Tup V, Agree (r.schema D) (combine (l.schema D) u v) v :=
    fun u v a ha => combine_of_not_mem (fun hl' => hdisj a hl' ha) u v
  refine ⟨fun t => ?_, ?_⟩
  · simp only [List.mem_flatMap, List.mem_map]
    constructor
    · rintro ⟨x, ⟨u, hu, v, hv, rfl⟩, hag⟩
      rw [agree_append] at hag
      exact ⟨u, v, hl.rep.mem hu, hr.rep.mem hv, hag.1.trans (agree_combine_left _ u v),
        hag.2.trans (hright u v)⟩
    · rintro ⟨u, v, hu, hv, htu, htv⟩
      obtain ⟨u', hu', huu⟩ := hl.rep.row hu
      obtain ⟨v', hv', hvv⟩ := hr.rep.row hv
      refine ⟨_, ⟨u', hu', v', hv', rfl⟩, agree_append.mpr ⟨?_, ?_⟩⟩
      · exact (htu.trans huu).trans (agree_combine_left _ u' v').symm
      · exact (htv.trans hvv).trans (hright u' v').symm
  · refine List.pairwise_flatMap.mpr ⟨fun u _ => ?_, ?_⟩
    · refine List.pairwise_map.mpr (hr.distinct.imp fun hne hag => hne ?_)
      exact ((hright u _).symm.trans ((agree_append.mp hag).2)).trans (hright u _)
    · refine hl.distinct.imp fun hne x hx y hy hag => hne ?_
      obtain ⟨v, _, rfl⟩ := List.mem_map.mp hx
      obtain ⟨w, _, rfl⟩ := List.mem_map.mp hy
      exact ((agree_combine_left _ _ v).symm.trans (agree_append.mp hag).1).trans
        (agree_combine_left _ _ w)

theorem cross_closed {l r : Expr V} (hl : Correct D l) (hr : Correct D r) :
    DependsOn (l.schema D ++ r.schema D)
      (fun t => ∃ u v, l.sem D u ∧ r.sem D v ∧ Agree (l.schema D) t u ∧ Agree (r.schema D) t v) := by
  intro t t' hag
  rw [agree_append] at hag
  constructor
  · rintro ⟨u, v, hu, hv, htu, htv⟩
    exact ⟨u, v, hu, hv, hag.1.symm.trans htu, hag.2.symm.trans htv⟩
  · rintro ⟨u, v, hu, hv, htu, htv⟩
    exact ⟨u, v, hu, hv, hag.1.trans htu, hag.2.trans htv⟩

theorem correct_cross {l r : Expr V} (hl : Correct D l) (hr : Correct D r)
    (hdisj : ∀ a ∈ l.schema D, a ∉ r.schema D) : Correct D (.cross l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema, hr.schema]
  nodup := List.nodup_append.mpr ⟨hl.nodup, hr.nodup, fun a ha b hb hab => hdisj a ha (hab ▸ hb)⟩
  closed := cross_closed hl hr
  rep := (cross_rows hl hr hdisj).1
  distinct := (cross_rows hl hr hdisj).2

theorem correct_theta {p : Tup V → Bool} {l r : Expr V} (hl : Correct D l) (hr : Correct D r)
    (hdisj : ∀ a ∈ l.schema D, a ∉ r.schema D)
    (hp : DependsOn (l.schema D ++ r.schema D) (fun t => p t = true)) :
    Correct D (.theta p l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema, hr.schema]
  nodup := List.nodup_append.mpr ⟨hl.nodup, hr.nodup, fun a ha b hb hab => hdisj a ha (hab ▸ hb)⟩
  closed := fun t u hag => and_congr (cross_closed hl hr t u hag) (hp t u hag)
  rep := by
    obtain ⟨hrep, _⟩ := cross_rows hl hr hdisj
    intro t
    simp only [tr, Expr.sem, Expr.schema]
    simp only [Query.eval, List.mem_filter, holds_pred]
    constructor
    · rintro ⟨x, ⟨hx, hpx⟩, hag⟩
      exact ⟨(cross_closed hl hr t x hag).mpr (hrep.mem hx), (hp t x hag).mpr hpx⟩
    · rintro ⟨hs, hpt⟩
      obtain ⟨x, hx, hag⟩ := hrep.row hs
      exact ⟨x, ⟨hx, (hp t x hag).mp hpt⟩, hag⟩
  distinct := by
    simp only [tr, Expr.schema, Query.eval]
    exact (cross_rows hl hr hdisj).2.filter _

/-- Columns of a natural join: membership is that of both sides together. -/
theorem mem_natjoin_schema (sl sr : List Attr) (a : Attr) :
    a ∈ sl ++ sr.filter (· ∉ sl) ↔ a ∈ sl ++ sr := by
  simp only [List.mem_append, List.mem_filter, decide_eq_true_eq]
  tauto

theorem correct_natjoin {l r : Expr V} (hl : Correct D l) (hr : Correct D r) :
    Correct D (.natjoin l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema, hr.schema]
  nodup := by
    simp only [Expr.schema]
    refine List.nodup_append.mpr ⟨hl.nodup, hr.nodup.filter _, fun a ha b hb hab => ?_⟩
    subst hab
    simp only [List.mem_filter, decide_eq_true_eq] at hb
    exact hb.2 ha
  closed := by
    intro t t' hag
    have hag' := (agree_congr (mem_natjoin_schema _ _)).mp hag
    exact cross_closed hl hr t t' hag'
  rep := by
    intro t
    simp only [tr, Query.eval, Expr.sem, Expr.schema, hl.schema, hr.schema, List.mem_flatMap,
      List.mem_map, List.mem_filter, decide_eq_true_eq, common]
    rw [show (∃ x, (∃ u ∈ (tr D l).eval D, ∃ v, (v ∈ (tr D r).eval D ∧
          Agree (List.filter (fun a => decide (a ∈ l.schema D)) (r.schema D)) u v) ∧
          combine (l.schema D) u v = x) ∧
          Agree (l.schema D ++ List.filter (fun a => decide (a ∉ l.schema D)) (r.schema D)) t x) ↔
        (∃ x, (∃ u ∈ (tr D l).eval D, ∃ v, (v ∈ (tr D r).eval D ∧
          Agree (List.filter (fun a => decide (a ∈ l.schema D)) (r.schema D)) u v) ∧
          combine (l.schema D) u v = x) ∧ Agree (l.schema D ++ r.schema D) t x) from by
      simp only [agree_congr (mem_natjoin_schema _ _)]]
    have hshared : ∀ {u v : Tup V},
        Agree (List.filter (fun a => decide (a ∈ l.schema D)) (r.schema D)) u v →
        ∀ a ∈ r.schema D, a ∈ l.schema D → u a = v a :=
      fun huv a ha hal => huv a (List.mem_filter.mpr ⟨ha, by simpa using hal⟩)
    constructor
    · rintro ⟨x, ⟨u, hu, v, ⟨hv, huv⟩, rfl⟩, hag⟩
      rw [agree_append] at hag
      exact ⟨u, v, hl.rep.mem hu, hr.rep.mem hv, hag.1.trans (agree_combine_left _ u v),
        hag.2.trans (agree_combine_right (hshared huv))⟩
    · rintro ⟨u, v, hu, hv, htu, htv⟩
      obtain ⟨u', hu', huu⟩ := hl.rep.row hu
      obtain ⟨v', hv', hvv⟩ := hr.rep.row hv
      have hu't : Agree (l.schema D) u' t := (htu.trans huu).symm
      have hv't : Agree (r.schema D) v' t := (htv.trans hvv).symm
      have huv' : Agree (List.filter (fun a => decide (a ∈ l.schema D)) (r.schema D)) u' v' := by
        intro a ha
        obtain ⟨har, hal⟩ := List.mem_filter.mp ha
        exact (hu't a (by simpa using hal)).trans (hv't a har).symm
      refine ⟨_, ⟨u', hu', v', ⟨hv', huv'⟩, rfl⟩, agree_append.mpr ⟨?_, ?_⟩⟩
      · exact hu't.symm.trans (agree_combine_left _ u' v').symm
      · exact hv't.symm.trans (agree_combine_right (hshared huv')).symm
  distinct := by
    simp only [tr, Query.eval, Expr.schema, hl.schema, hr.schema, common]
    refine (Distinct.congr (fun a => (mem_natjoin_schema _ _ a).symm) ?_)
    refine List.pairwise_flatMap.mpr ⟨fun u _ => ?_, ?_⟩
    · refine List.pairwise_map.mpr ?_
      refine (hr.distinct.filter _).imp_of_mem fun {v w} hv hw hne hag => hne ?_
      have hv' := (List.mem_filter.mp hv).2
      have hw' := (List.mem_filter.mp hw).2
      simp only [decide_eq_true_eq] at hv' hw'
      have h1 := (agree_combine_right (sl := l.schema D) (sr := r.schema D) (u := u) (v := v)
        fun a ha hal => hv' a (List.mem_filter.mpr ⟨ha, by simpa using hal⟩))
      have h2 := (agree_combine_right (sl := l.schema D) (sr := r.schema D) (u := u) (v := w)
        fun a ha hal => hw' a (List.mem_filter.mpr ⟨ha, by simpa using hal⟩))
      exact (h1.symm.trans (agree_append.mp hag).2).trans h2
    · refine hl.distinct.imp fun hne x hx y hy hag => hne ?_
      obtain ⟨v, _, rfl⟩ := List.mem_map.mp hx
      obtain ⟨w, _, rfl⟩ := List.mem_map.mp hy
      exact ((agree_combine_left _ _ v).symm.trans (agree_append.mp hag).1).trans
        (agree_combine_left _ _ w)

/-! ## Set operations -/

section SetOps

variable {l r : Expr V} (hl : Correct D l) (hr : Correct D r) (hp : (l.schema D).Perm (r.schema D))
include hl hr hp

theorem aligned :
    Represents (l.schema D) ((align D (tr D l) (tr D r)).eval D) (r.sem D) ∧
    Distinct (l.schema D) ((align D (tr D l) (tr D r)).eval D) :=
  align_correct hl.schema hr.schema hl.nodup hp hr.rep hr.distinct

theorem closed_right : DependsOn (l.schema D) (r.sem D) :=
  fun t u hag => hr.closed t u ((agree_congr fun a => hp.mem_iff).mp hag)

theorem correct_union : Correct D (.union l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema]
  nodup := hl.nodup
  closed := fun t u hag => or_congr (hl.closed t u hag) (closed_right hl hr hp t u hag)
  rep := by
    simp only [tr, Query.eval, Expr.sem, Expr.schema, schema_align, hl.schema, posRename_self',
      List.map_id]
    apply represents_dedup
    intro t
    simp only [List.mem_append]
    constructor
    · rintro ⟨x, hx | hx, hag⟩
      · exact Or.inl ((hl.closed t x hag).mpr (hl.rep.mem hx))
      · exact Or.inr ((closed_right hl hr hp t x hag).mpr ((aligned hl hr hp).1.mem hx))
    · rintro (h | h)
      · obtain ⟨x, hx, hag⟩ := hl.rep.row h; exact ⟨x, Or.inl hx, hag⟩
      · obtain ⟨x, hx, hag⟩ := (aligned hl hr hp).1.row h; exact ⟨x, Or.inr hx, hag⟩
  distinct := by
    simp only [tr, Query.eval, Expr.schema, schema_align, hl.schema]
    exact dedup_distinct _ _

/-- INTERSECT / EXCEPT keep the left rows that do (or do not) match a right row. -/
theorem match_right {x : Tup V} (hx : x ∈ (tr D l).eval D) :
    ((align D (tr D l) (tr D r)).eval D).any (fun v => decide (Agree (l.schema D) x v)) = true ↔
      r.sem D x := by
  simp only [List.any_eq_true, decide_eq_true_eq]
  constructor
  · rintro ⟨v, hv, hag⟩
    exact (closed_right hl hr hp x v hag).mpr ((aligned hl hr hp).1.mem hv)
  · intro h
    obtain ⟨v, hv, hag⟩ := (aligned hl hr hp).1.row h
    exact ⟨v, hv, hag⟩

theorem correct_inter : Correct D (.inter l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema]
  nodup := hl.nodup
  closed := fun t u hag => and_congr (hl.closed t u hag) (closed_right hl hr hp t u hag)
  rep := by
    simp only [tr, Query.eval, Expr.sem, Expr.schema, schema_align, hl.schema, posRename_self]
    apply represents_dedup
    intro t
    simp only [List.mem_filter]
    constructor
    · rintro ⟨x, ⟨hx, hm⟩, hag⟩
      exact ⟨(hl.closed t x hag).mpr (hl.rep.mem hx),
        (closed_right hl hr hp t x hag).mpr ((match_right hl hr hp hx).mp hm)⟩
    · rintro ⟨h1, h2⟩
      obtain ⟨x, hx, hag⟩ := hl.rep.row h1
      exact ⟨x, ⟨hx, (match_right hl hr hp hx).mpr ((closed_right hl hr hp t x hag).mp h2)⟩, hag⟩
  distinct := by
    simp only [tr, Query.eval, Expr.schema, schema_align, hl.schema]
    exact dedup_distinct _ _

theorem correct_diff : Correct D (.diff l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema]
  nodup := hl.nodup
  closed := fun t u hag => and_congr (hl.closed t u hag) (not_congr (closed_right hl hr hp t u hag))
  rep := by
    simp only [tr, Query.eval, Expr.sem, Expr.schema, schema_align, hl.schema, posRename_self]
    apply represents_dedup
    intro t
    simp only [List.mem_filter, Bool.not_eq_true', Bool.eq_false_iff, ne_eq]
    constructor
    · rintro ⟨x, ⟨hx, hm⟩, hag⟩
      exact ⟨(hl.closed t x hag).mpr (hl.rep.mem hx),
        fun h => hm ((match_right hl hr hp hx).mpr ((closed_right hl hr hp t x hag).mp h))⟩
    · rintro ⟨h1, h2⟩
      obtain ⟨x, hx, hag⟩ := hl.rep.row h1
      exact ⟨x, ⟨hx, fun hm => h2 ((closed_right hl hr hp t x hag).mpr
        ((match_right hl hr hp hx).mp hm))⟩, hag⟩
  distinct := by
    simp only [tr, Query.eval, Expr.schema, schema_align, hl.schema]
    exact dedup_distinct _ _

end SetOps

/-! ## Semi-joins, anti-join and division -/

theorem common_sub_left (sl sr : List Attr) : ∀ a ∈ common sl sr, a ∈ sl :=
  fun _ ha => (List.mem_filter.mp ha).1

theorem common_sub_right (sl sr : List Attr) : ∀ a ∈ common sl sr, a ∈ sr :=
  fun _ ha => by simpa using (List.mem_filter.mp ha).2

/-- `EXISTS (SELECT 1 FROM (q) WHERE q.c = outer.c …)` finds a matching row. -/
theorem exists_corr {q : Query V} {s c : List Attr} {P : Tup V → Prop}
    (hrep : Represents s (q.eval D) P) (hc : ∀ a ∈ c, a ∈ s) (t : Tup V) :
    (q.eval D).any (fun v => (corr c 1 0 : Cond V).holds D [v, t]) = true ↔
      ∃ v, P v ∧ Agree c t v := by
  simp only [holds_corr, List.any_eq_true, decide_eq_true_eq]
  constructor
  · rintro ⟨v, hv, hag⟩
    exact ⟨v, hrep.mem hv, fun a ha => hag a ha⟩
  · rintro ⟨v, hv, hag⟩
    obtain ⟨v', hv', hvv⟩ := hrep.row hv
    exact ⟨v', hv', fun a ha => (hag a ha).trans (hvv a (hc a ha))⟩

theorem semi_closed {s c : List Attr} (hc : ∀ a ∈ c, a ∈ s) {P Q : Tup V → Prop}
    (hP : DependsOn s P) :
    DependsOn s (fun t => P t ∧ ∃ v, Q v ∧ Agree c t v) := by
  intro t u hag
  refine and_congr (hP t u hag) ⟨?_, ?_⟩
  · rintro ⟨v, hv, h⟩; exact ⟨v, hv, (hag.mono hc).symm.trans h⟩
  · rintro ⟨v, hv, h⟩; exact ⟨v, hv, (hag.mono hc).trans h⟩

/-- Filtering a representation by a condition that only depends on the schema. -/
theorem represents_filter {s : List Attr} {rows : List (Tup V)} {P Q : Tup V → Prop}
    (hrep : Represents s rows P) (hP : DependsOn s P) (hQ : DependsOn s Q) (f : Tup V → Bool)
    (hf : ∀ x ∈ rows, f x = true ↔ Q x) :
    Represents s (rows.filter f) (fun t => P t ∧ Q t) := by
  intro t
  simp only [List.mem_filter]
  constructor
  · rintro ⟨x, ⟨hx, hfx⟩, hag⟩
    exact ⟨(hP t x hag).mpr (hrep.mem hx), (hQ t x hag).mpr ((hf x hx).mp hfx)⟩
  · rintro ⟨h1, h2⟩
    obtain ⟨x, hx, hag⟩ := hrep.row h1
    exact ⟨x, ⟨hx, (hf x hx).mpr ((hQ t x hag).mp h2)⟩, hag⟩

theorem exists_closed {s c : List Attr} (hc : ∀ a ∈ c, a ∈ s) (Q : Tup V → Prop) :
    DependsOn s (fun t => ∃ v, Q v ∧ Agree c t v) := by
  intro t u hag
  constructor
  · rintro ⟨v, hv, h⟩; exact ⟨v, hv, (hag.mono hc).symm.trans h⟩
  · rintro ⟨v, hv, h⟩; exact ⟨v, hv, (hag.mono hc).trans h⟩

theorem correct_lsemi {l r : Expr V} (hl : Correct D l) (hr : Correct D r) :
    Correct D (.lsemi l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema]
  nodup := hl.nodup
  closed := semi_closed (common_sub_left _ _) hl.closed
  rep := by
    simp only [tr, Query.eval, Expr.sem, Expr.schema, hl.schema, hr.schema]
    exact represents_filter hl.rep hl.closed (exists_closed (common_sub_left _ _) _) _
      fun x _ => exists_corr hr.rep (common_sub_right _ _) x
  distinct := by
    simp only [tr, Query.eval, Expr.schema]
    exact hl.distinct.filter _

theorem correct_rsemi {l r : Expr V} (hl : Correct D l) (hr : Correct D r) :
    Correct D (.rsemi l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hr.schema]
  nodup := hr.nodup
  closed := semi_closed (common_sub_right _ _) hr.closed
  rep := by
    simp only [tr, Query.eval, Expr.sem, Expr.schema, hl.schema, hr.schema]
    exact represents_filter hr.rep hr.closed (exists_closed (common_sub_right _ _) _) _
      fun x _ => exists_corr hl.rep (common_sub_left _ _) x
  distinct := by
    simp only [tr, Query.eval, Expr.schema]
    exact hr.distinct.filter _

theorem correct_anti {l r : Expr V} (hl : Correct D l) (hr : Correct D r) :
    Correct D (.anti l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema]
  nodup := hl.nodup
  closed := fun t u hag =>
    and_congr (hl.closed t u hag) (not_congr (exists_closed (common_sub_left _ _) _ t u hag))
  rep := by
    simp only [tr, Query.eval, Expr.sem, Expr.schema, hl.schema, hr.schema]
    refine represents_filter hl.rep hl.closed
      (fun t u hag => not_congr (exists_closed (common_sub_left _ _) (r.sem D) t u hag)) _
      fun x _ => ?_
    simp only [Cond.holds, Bool.not_eq_true', Bool.eq_false_iff, ne_eq]
    exact not_congr (exists_corr hr.rep (common_sub_right _ _) x)
  distinct := by
    simp only [tr, Query.eval, Expr.schema]
    exact hl.distinct.filter _

theorem correct_div {l r : Expr V} (hl : Correct D l) (hr : Correct D r)
    (hsub : ∀ a ∈ r.schema D, a ∈ l.schema D) : Correct D (.div l r) where
  schema := by simp [tr, Query.schema, Expr.schema, hl.schema, hr.schema]
  nodup := hl.nodup.filter _
  closed := by
    intro t t' hag
    simp only [Expr.sem]
    constructor
    · rintro ⟨⟨u, hu, htu⟩, hall⟩
      refine ⟨⟨u, hu, hag.symm.trans htu⟩, fun v hv => ?_⟩
      obtain ⟨w, hw, hwt, hwv⟩ := hall v hv
      exact ⟨w, hw, hwt.trans hag, hwv⟩
    · rintro ⟨⟨u, hu, htu⟩, hall⟩
      refine ⟨⟨u, hu, hag.trans htu⟩, fun v hv => ?_⟩
      obtain ⟨w, hw, hwt, hwv⟩ := hall v hv
      exact ⟨w, hw, hwt.trans hag.symm, hwv⟩
  rep := by
    have hkeep : ∀ a ∈ (l.schema D).filter (· ∉ r.schema D), a ∈ l.schema D :=
      fun a ha => (List.mem_filter.mp ha).1
    simp only [tr, Query.eval, Expr.sem, Expr.schema, hl.schema, hr.schema]
    apply represents_dedup
    intro t
    simp only [List.mem_filter, Cond.holds, holds_corr, Bool.and_eq_true, decide_eq_true_eq,
      Bool.not_eq_true', Bool.eq_false_iff, ne_eq, List.any_eq_true, not_exists, not_and,
      List.getD_cons_zero, List.getD_cons_succ]
    constructor
    · rintro ⟨x, ⟨hx, hall⟩, htx⟩
      refine ⟨⟨x, hl.rep.mem hx, htx⟩, fun v hv => ?_⟩
      obtain ⟨v', hv', hvv⟩ := hr.rep.row hv
      by_contra hno
      refine hall v' hv' fun w hw hwx hwv => hno ⟨w, hl.rep.mem hw, ?_, ?_⟩
      · exact (fun a ha => (hwx a (by simpa using ha)).trans (htx a ha).symm)
      · exact fun a ha => (hwv a ha).trans (hvv a ha).symm
    · rintro ⟨⟨u, hu, htu⟩, hall⟩
      obtain ⟨x, hx, hux⟩ := hl.rep.row hu
      have htx : Agree ((l.schema D).filter (· ∉ r.schema D)) t x := htu.trans (hux.mono hkeep)
      refine ⟨x, ⟨hx, fun v hv hno => ?_⟩, htx⟩
      obtain ⟨w, hw, hwt, hwv⟩ := hall v (hr.rep.mem hv)
      obtain ⟨w', hw', hww⟩ := hl.rep.row hw
      have hm : ∀ a, a ∈ l.schema D ∧ a ∉ r.schema D → a ∈ (l.schema D).filter (· ∉ r.schema D) :=
        fun a ha => by simpa using ha
      exact hno w' hw'
        (fun a ha => (hww a (hkeep a (hm a ha))).symm.trans ((hwt a (hm a ha)).trans (htx a (hm a ha))))
        (fun a ha => (hww a (hsub a ha)).symm.trans (hwv a ha))
  distinct := by
    simp only [tr, Query.eval, Expr.schema, hl.schema, hr.schema]
    exact dedup_distinct _ _

/-! ## The theorem -/

/-- **The translation is correct.** For every well-formed relational-algebra
expression, the generated SQL returns exactly the expression's relation: the
same columns, the same tuples, and no duplicate rows. -/
theorem tr_correct (e : Expr V) (h : e.WF D) : Correct D e := by
  induction e with
  | table n => exact correct_table n h
  | select p e ih => exact correct_select (ih h.1) h.2
  | project cols e ih => exact correct_project (ih h.1) h.2.1 h.2.2
  | rename ren e ih => exact correct_rename (ih h.1) h.2
  | distinct e ih => exact correct_distinct (ih h)
  | cross l r ihl ihr => exact correct_cross (ihl h.1) (ihr h.2.1) h.2.2
  | natjoin l r ihl ihr => exact correct_natjoin (ihl h.1) (ihr h.2)
  | theta p l r ihl ihr => exact correct_theta (ihl h.1) (ihr h.2.1) h.2.2.1 h.2.2.2
  | union l r ihl ihr => exact correct_union (ihl h.1) (ihr h.2.1) h.2.2
  | inter l r ihl ihr => exact correct_inter (ihl h.1) (ihr h.2.1) h.2.2
  | diff l r ihl ihr => exact correct_diff (ihl h.1) (ihr h.2.1) h.2.2
  | div l r ihl ihr => exact correct_div (ihl h.1) (ihr h.2.1) h.2.2
  | lsemi l r ihl ihr => exact correct_lsemi (ihl h.1) (ihr h.2)
  | rsemi l r ihl ihr => exact correct_rsemi (ihl h.1) (ihr h.2)
  | anti l r ihl ihr => exact correct_anti (ihl h.1) (ihr h.2)

end RA
