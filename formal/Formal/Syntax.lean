-- Relational Algebra engine for sql-validator: formal model.
-- Copyright (C) 2026 Edwin Sundberg. GPL-3.0-or-later.
import Formal.Basic

/-!
# Relational algebra and the SQL fragment it is translated to

`Expr` is the core relational algebra accepted by the editor. `Query` and
`Cond` are the SQL constructs `nodeToSQL` (src/ra-engine/relationalAlgebra.ts)
emits for it, with SQL's bag semantics.
-/

set_option linter.unusedSectionVars false
set_option linter.unusedDecidableInType false

namespace RA

/-- A database: the rows and the columns of every base table. -/
structure DB (V : Type) where
  rows : String → List (Tup V)
  schema : String → List Attr

/-- Core relational algebra. Conditions are Boolean functions of a tuple. -/
inductive Expr (V : Type) where
  | table (name : String)
  /-- σ -/
  | select (p : Tup V → Bool) (e : Expr V)
  /-- π -/
  | project (cols : List Attr) (e : Expr V)
  /-- ρ old→new: `ren` maps each attribute to its new name (identity if unchanged) -/
  | rename (ren : Attr → Attr) (e : Expr V)
  /-- δ -/
  | distinct (e : Expr V)
  /-- × -/
  | cross (l r : Expr V)
  /-- ⋈ (natural) -/
  | natjoin (l r : Expr V)
  /-- ⋈[p] -/
  | theta (p : Tup V → Bool) (l r : Expr V)
  /-- ∪ -/
  | union (l r : Expr V)
  /-- ∩ -/
  | inter (l r : Expr V)
  /-- − -/
  | diff (l r : Expr V)
  /-- ÷ -/
  | div (l r : Expr V)
  /-- ⋉ -/
  | lsemi (l r : Expr V)
  /-- ⋊ -/
  | rsemi (l r : Expr V)
  /-- ▷ -/
  | anti (l r : Expr V)

mutual
/-- The SQL constructs the translator emits. -/
inductive Query (V : Type) where
  | table (name : String)
  /-- `SELECT * FROM (q) WHERE c` -/
  | where_ (q : Query V) (c : Cond V)
  /-- `SELECT DISTINCT c₁, …, cₙ FROM (q)` -/
  | selectDistinct (cols : List Attr) (q : Query V)
  /-- `SELECT src₁ AS dst₁, …, srcₙ AS dstₙ FROM (q)` (no DISTINCT) -/
  | selectAs (cols : List (Attr × Attr)) (q : Query V)
  /-- `SELECT * FROM (l) CROSS JOIN (r)` -/
  | cross (l r : Query V)
  /-- `SELECT * FROM (l) NATURAL JOIN (r)` -/
  | natural (l r : Query V)
  /-- `l UNION r`: duplicate-free, columns matched by position -/
  | union (l r : Query V)
  /-- `l INTERSECT r`: duplicate-free, columns matched by position -/
  | intersect (l r : Query V)
  /-- `l EXCEPT r`: duplicate-free, columns matched by position -/
  | except (l r : Query V)

/-- WHERE conditions. Scope 0 is the innermost row, scope 1 the row of the
enclosing query, and so on (correlated subqueries). -/
inductive Cond (V : Type) where
  /-- A condition on the current row (σ and θ-join conditions) -/
  | pred (p : Tup V → Bool)
  /-- `sᵢ.a = sⱼ.a` -/
  | eq (i j : Nat) (a : Attr)
  | and (c d : Cond V)
  | not (c : Cond V)
  /-- `EXISTS (SELECT 1 FROM (q) WHERE c)` -/
  | exists_ (q : Query V) (c : Cond V)
  | true_
end

variable {V : Type} [DecidableEq V] [Inhabited V] (D : DB V)

/-! ## Relational algebra semantics (by attribute name, set semantics) -/

/-- Attributes of a relational-algebra expression, in SQL column order. -/
def Expr.schema : Expr V → List Attr
  | .table n => D.schema n
  | .select _ e => e.schema
  | .project cols _ => cols
  | .rename ren e => e.schema.map ren
  | .distinct e => e.schema
  | .cross l r => l.schema ++ r.schema
  | .natjoin l r => l.schema ++ r.schema.filter (· ∉ l.schema)
  | .theta _ l r => l.schema ++ r.schema
  | .union l _ => l.schema
  | .inter l _ => l.schema
  | .diff l _ => l.schema
  | .div l r => l.schema.filter (· ∉ r.schema)
  | .lsemi l _ => l.schema
  | .rsemi _ r => r.schema
  | .anti l _ => l.schema

/-- Attributes the two sides of a join have in common. -/
def common (sl sr : List Attr) : List Attr := sl.filter (· ∈ sr)

/-- The tuples in an expression's result: the textbook definitions. -/
def Expr.sem : Expr V → Tup V → Prop
  | .table n, t => ∃ u ∈ D.rows n, Agree (D.schema n) t u
  | .select p e, t => e.sem t ∧ p t = true
  | .project cols e, t => ∃ u, e.sem u ∧ Agree cols t u
  | .rename ren e, t => ∃ u, e.sem u ∧ ∀ a ∈ e.schema D, t (ren a) = u a
  | .distinct e, t => e.sem t
  | .cross l r, t => ∃ u v, l.sem u ∧ r.sem v ∧ Agree (l.schema D) t u ∧ Agree (r.schema D) t v
  | .natjoin l r, t => ∃ u v, l.sem u ∧ r.sem v ∧ Agree (l.schema D) t u ∧ Agree (r.schema D) t v
  | .theta p l r, t =>
    (∃ u v, l.sem u ∧ r.sem v ∧ Agree (l.schema D) t u ∧ Agree (r.schema D) t v) ∧ p t = true
  | .union l r, t => l.sem t ∨ r.sem t
  | .inter l r, t => l.sem t ∧ r.sem t
  | .diff l r, t => l.sem t ∧ ¬ r.sem t
  | .div l r, t =>
    (∃ u, l.sem u ∧ Agree ((Expr.div l r).schema D) t u) ∧
      ∀ v, r.sem v → ∃ w, l.sem w ∧ Agree ((Expr.div l r).schema D) w t ∧ Agree (r.schema D) w v
  | .lsemi l r, t => l.sem t ∧ ∃ v, r.sem v ∧ Agree (common (l.schema D) (r.schema D)) t v
  | .rsemi l r, t => r.sem t ∧ ∃ u, l.sem u ∧ Agree (common (l.schema D) (r.schema D)) t u
  | .anti l r, t => l.sem t ∧ ¬ ∃ v, r.sem v ∧ Agree (common (l.schema D) (r.schema D)) t v

/-- Well-formed expressions: what the editor checks or the user must ensure. -/
def Expr.WF : Expr V → Prop
  | .table n => (D.schema n).Nodup ∧ Distinct (D.schema n) (D.rows n)
  | .select p e => e.WF ∧ DependsOn (e.schema D) (fun t => p t = true)
  | .project cols e => e.WF ∧ cols.Nodup ∧ ∀ a ∈ cols, a ∈ e.schema D
  | .rename ren e => e.WF ∧ (e.schema D |>.map ren).Nodup
  | .distinct e => e.WF
  | .cross l r => l.WF ∧ r.WF ∧ ∀ a ∈ l.schema D, a ∉ r.schema D
  | .natjoin l r => l.WF ∧ r.WF
  | .theta p l r => l.WF ∧ r.WF ∧ (∀ a ∈ l.schema D, a ∉ r.schema D) ∧
      DependsOn (l.schema D ++ r.schema D) (fun t => p t = true)
  | .union l r => l.WF ∧ r.WF ∧ (l.schema D).Perm (r.schema D)
  | .inter l r => l.WF ∧ r.WF ∧ (l.schema D).Perm (r.schema D)
  | .diff l r => l.WF ∧ r.WF ∧ (l.schema D).Perm (r.schema D)
  | .div l r => l.WF ∧ r.WF ∧ ∀ a ∈ r.schema D, a ∈ l.schema D
  | .lsemi l r => l.WF ∧ r.WF
  | .rsemi l r => l.WF ∧ r.WF
  | .anti l r => l.WF ∧ r.WF

/-! ## SQL semantics (bag semantics, as SQLite and PostgreSQL evaluate it) -/

/-- Column names of a query's result. NATURAL JOIN lists the left columns,
then the right columns not on the left (SQLite's order). -/
def Query.schema : Query V → List Attr
  | .table n => D.schema n
  | .where_ q _ => q.schema
  | .selectDistinct cols _ => cols
  | .selectAs cols _ => cols.map Prod.snd
  | .cross l r => l.schema ++ r.schema
  | .natural l r => l.schema ++ r.schema.filter (· ∉ l.schema)
  | .union l _ => l.schema
  | .intersect l _ => l.schema
  | .except l _ => l.schema

/-- The joined row of a CROSS/NATURAL JOIN: left columns from `u`, the rest from `v`. -/
def combine (sl : List Attr) (u v : Tup V) : Tup V := fun a => if a ∈ sl then u a else v a

/-- The row `SELECT src AS dst, …` produces from `t`. -/
def asRow (cols : List (Attr × Attr)) (t : Tup V) : Tup V :=
  fun a => match cols.find? (·.2 == a) with
    | some (src, _) => t src
    | none => t a

/-- A right-hand row of UNION/INTERSECT/EXCEPT read with the left column names,
by position: column `dst[i]` takes the value of `src[i]`. -/
def posRename (src dst : List Attr) (v : Tup V) : Tup V :=
  fun a => match (dst.zip src).lookup a with
    | some b => v b
    | none => v a

mutual
/-- The rows a query returns, duplicates included (bag semantics). -/
def Query.eval : Query V → List (Tup V)
  | .table n => D.rows n
  | .where_ q c => q.eval.filter fun t => c.holds [t]
  | .selectDistinct cols q => dedup cols q.eval
  | .selectAs cols q => q.eval.map (asRow cols)
  | .cross l r => l.eval.flatMap fun u => r.eval.map (combine (l.schema D) u)
  | .natural l r =>
    l.eval.flatMap fun u =>
      (r.eval.filter fun v => decide (Agree (common (r.schema D) (l.schema D)) u v)).map
        (combine (l.schema D) u)
  | .union l r => dedup (l.schema D) (l.eval ++ r.eval.map (posRename (r.schema D) (l.schema D)))
  | .intersect l r =>
    dedup (l.schema D) (l.eval.filter fun u =>
      r.eval.any fun v => decide (Agree (l.schema D) u (posRename (r.schema D) (l.schema D) v)))
  | .except l r =>
    dedup (l.schema D) (l.eval.filter fun u =>
      !(r.eval.any fun v => decide (Agree (l.schema D) u (posRename (r.schema D) (l.schema D) v))))

/-- Whether a condition holds, given the rows in scope (innermost first). -/
def Cond.holds : Cond V → List (Tup V) → Bool
  | .pred p, env => p (env.getD 0 default)
  | .eq i j a, env => decide ((env.getD i default) a = (env.getD j default) a)
  | .and c d, env => c.holds env && d.holds env
  | .not c, env => !c.holds env
  | .exists_ q c, env => q.eval.any fun u => c.holds (u :: env)
  | .true_, _ => true
end

/-! ## The translation (mirrors `nodeToSQL`) -/

/-- `s₀.a₁ = s₁.a₁ AND …`: the correlation condition of a semi-join. -/
def corr (attrs : List Attr) (i j : Nat) : Cond V :=
  attrs.foldr (fun a c => .and (.eq i j a) c) .true_

/-- The right operand of UNION/INTERSECT/EXCEPT, with its columns put in the
left operand's order when they differ (SQL matches columns by position). -/
def align (ql qr : Query V) : Query V :=
  if qr.schema D = ql.schema D then qr else .selectAs ((ql.schema D).map fun a => (a, a)) qr

/-- Translate relational algebra to SQL. Like `nodeToSQL`, it looks up the
columns of the subqueries it builds (`resolveColumns`). -/
def tr : Expr V → Query V
  | .table n => .table n
  | .select p e => .where_ (tr e) (.pred p)
  | .project cols e => .selectDistinct cols (tr e)
  | .rename ren e => .selectAs (((tr e).schema D).map fun a => (a, ren a)) (tr e)
  | .distinct e => .selectDistinct ((tr e).schema D) (tr e)
  | .cross l r => .cross (tr l) (tr r)
  | .natjoin l r => .natural (tr l) (tr r)
  | .theta p l r => .where_ (.cross (tr l) (tr r)) (.pred p)
  | .union l r => .union (tr l) (align D (tr l) (tr r))
  | .inter l r => .intersect (tr l) (align D (tr l) (tr r))
  | .diff l r => .except (tr l) (align D (tr l) (tr r))
  | .lsemi l r =>
    .where_ (tr l) (.exists_ (tr r) (corr (common ((tr l).schema D) ((tr r).schema D)) 1 0))
  | .rsemi l r =>
    .where_ (tr r) (.exists_ (tr l) (corr (common ((tr l).schema D) ((tr r).schema D)) 1 0))
  | .anti l r =>
    .where_ (tr l) (.not (.exists_ (tr r) (corr (common ((tr l).schema D) ((tr r).schema D)) 1 0)))
  | .div l r =>
    let keep := ((tr l).schema D).filter (· ∉ (tr r).schema D)
    .selectDistinct keep
      (.where_ (tr l)
        (.not (.exists_ (tr r)
          (.not (.exists_ (tr l) (.and (corr keep 0 2) (corr ((tr r).schema D) 0 1)))))))

end RA
