# Formal proof of the RA → SQL translation

A [Lean 4](https://lean-lang.org) proof that the SQL generated for relational
algebra returns exactly the relation the expression denotes. It goes with
[`docs/ra-grammar.ebnf`](../docs/ra-grammar.ebnf), the formal grammar of RA
mode, and the generated tests in `src/ra-engine/`.

## What is proven

`RA.tr_correct` (in `Formal/Correctness.lean`): for every database and every
well-formed expression `e` built from

    table  σ  π  ρ  δ  ×  ⋈ (natural)  ⋈[θ]  ∪  ∩  −  ÷  ⋉  ⋊  ▷

the translated query `tr D e`, evaluated with SQL's **bag** semantics,

1. has exactly the columns of `e`;
2. returns a row for every tuple of `e`'s **set**-semantics result, and only
   for those (`Represents`);
3. returns no two rows that agree on every column (`Distinct`), so the number
   of rows is right too.

The main theorem uses only Lean's standard axioms (`propext`,
`Classical.choice`, `Quot.sound`). CI checks this, so a `sorry` cannot slip in.

## Files

| File | Contents |
|------|----------|
| `Formal/Basic.lean` | Tuples, agreement on a schema, `DISTINCT` (`dedup`) and its correctness |
| `Formal/Syntax.lean` | RA syntax and textbook semantics; the SQL fragment and its bag semantics; the translation `tr`, mirroring `nodeToSQL` in `src/ra-engine/relationalAlgebra.ts` |
| `Formal/Lemmas.lean` | Lemmas about joined rows, `SELECT … AS`, positional column matching |
| `Formal/Correctness.lean` | One lemma per operator, and the theorem `tr_correct` |

## The model and its limits

The proof is about a model of the translator. These parts of the model are
simplifications, and the generated tests cover them instead:

- **No NULLs.** Values are of any type with decidable equality, so SQL's
  three-valued logic is not modelled. With NULLs, relational algebra itself
  has no agreed meaning.
- **Conditions are abstract.** σ and θ conditions are Boolean functions of a
  tuple that depend only on the expression's columns; `conditionToSQL` copies
  conditions through as text, and is not proven.
- **Base tables are sets** (they have keys) with distinct column names.
- **Well-formedness** (`Expr.WF`) is what relational algebra requires:
  × and ⋈[θ] need disjoint column names, ∪ ∩ − need the same set of columns
  (possibly in a different order: the proof covers aligning them by name), π
  and ÷ name existing columns.
- **Column order of NATURAL JOIN** follows SQLite. PostgreSQL lists the
  shared columns first; results are compared by column name, so this does
  not change them.
- **Not covered:** the parser (see the grammar tests), assignments (CTEs are
  substitution), γ, τ and outer joins, which are not set-semantics operators.
- **The Lean `tr` is a hand transcription** of `nodeToSQL`, not extracted
  from it. `relationalAlgebra.property.test.ts` checks the TypeScript
  translator against a reference evaluator on SQLite and PostgreSQL.

## Building

```sh
curl -sSfL https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh | sh -s -- -y --default-toolchain none
cd formal
lake exe cache get   # prebuilt Mathlib
lake build
```
