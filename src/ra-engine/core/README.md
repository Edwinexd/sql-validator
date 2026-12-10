# Verified RA core

The relational algebra engine, written as pure TypeScript in the
[LemmaScript](https://github.com/midspiral/LemmaScript) subset. The TypeScript
is the code that ships: `../relationalAlgebra.ts` (`raToSQL`) calls
`compile.ts`. `lsc` translates the core to Dafny (`*.dfy.gen`), and the proofs
(`*.dfy`, `engine.proof.dfy`, `spec.dfy`, `checker.proof.dfy`,
`spec.examples.dfy`, `lexer.spec.dfy`, `lexer.proof.dfy`, `parser.spec.dfy`,
`parser.proof.dfy`, `parser.complete.dfy`) are checked by Dafny in CI (`verify_ci.yml`).

Pipeline: `lexer.ts` → `parser.ts` → `engine.ts` (`compileProgram`, the
checker, then `finalQuery`, the translation) → `printSql.ts` (the printer).

## What is proven

| File | Proven |
|------|--------|
| `lexer.ts` `lex` | **The input, normalised (`Norm`), is split into exactly the tokens the specification `lexer.spec.dfy` gives, and an error is reported exactly when it gives none** (sound and complete; the specification splits text in at most one way). `normalize` maps look-alikes and drops zero-width characters as `Norm` says. Terminates; every string access is in bounds. |
| `parser.ts` `parseProgram` | **Exactly the token sequences the grammar `parser.spec.dfy` derives are accepted, and each is read as the tree the grammar gives it** (sound: an accepted program is derived; complete: a derived program is accepted with that tree). The descent terminates (measure: tokens left × 32 + level), and every token access is in bounds. |
| `engine.ts` `compileProgram` | **Exactly the programs valid by the specification `spec.dfy` are accepted, and each is resolved as the specification says** (`specAccepts`, `specMeaning`). The result is `valid` against the catalog, with one name per result column. |
| `engine.ts` `compileCorrect` | **For every well-formed database and every valid expression, the SQL query returns exactly the relational-algebra result: the same rows (as a set), each row once, under the user's column names.** |

Together: a program is rejected if and only if the specification calls it
invalid, and an accepted program's SQL returns the relational-algebra result
of the expression the specification gives it.

### The token classes (`lexer.spec.dfy`)

`lexer.spec.dfy` says how normalised text splits into skipped text (spaces,
`--` comments, `_`) and tokens, class by class: `|X|` and `|><|`, the
two-character operators, `<` `>` `-`, the one-character symbols, string
literals with `\` escapes, numbers (a maximal run of digits and dots) and
words (a maximal run of identifier characters, then a keyword or a name; a
keyword with a trailing `_` before `[` or `{` is LaTeX; `natural join` is one
token). The character tables (`isSpace`, `symbolKind`, `canonicalChar`, …) are
part of the definition. `lexer.proof.dfy` proves the split unique, and the
lexer sound and complete against it.

### The grammar (`parser.spec.dfy`)

`parser.spec.dfy` writes `docs/ra-grammar.ebnf` as predicates over token
spans: `GExpr(t, i, j, e)` says tokens `[i, j)` derive expression `e`.
`parser.proof.dfy` proves the parser sound against it, and
`parser.complete.dfy` proves it complete. A completeness proof also shows the
grammar is unambiguous: every program has one tree. The rules that make it so:

- A `(` right after a name in a condition, ρ or γ subscript (no space) belongs
  to the name, as a function call, a list of names or aggregates, when the
  subscript can go on from that reading: after a call, a comparator, `and`,
  `or` or an operand; after a list or aggregates, an operand. Otherwise it
  starts the operand: `σ a = b(R)` is `σ a = b (R)`, `ρ S(R)` is `ρ S (R)`,
  `γ city(R)` is `γ city (R)`. In brackets and parentheses it always belongs to
  the name. (`CallViable`, `ListViable`, `AggViable` in `parser.spec.dfy`.)
- A statement that starts with `γ` or `(` needs a `;` before it, or it would
  continue the statement before.
- `as`, `asc` and `desc` are reserved words.

### The specification (`spec.dfy`)

`spec.dfy` says, operator by operator and independently of the checker's code,
which programs are valid and what they mean: which column every name refers
to, and each operator's columns and the relation names that qualify them.
Read it to see the rules; `spec.examples.dfy` proves examples of them. In
short:

- A reference `c` or `R.c` must mean exactly one column: one called `c`
  (ASCII letters ignore case), qualified by `R` if `R` is given. Unknown and
  ambiguous references are invalid.
- A table's columns are qualified by its name; `ρ S` and an assignment
  `S ← …` qualify them by `S` instead.
- In `R ⋈ S`, a shared column can be qualified by either `R` or `S`. A name
  both sides have must occur once on each side.
- `∪ ∩ −` need the same number of columns, matched by name when the left
  names are distinct and each occurs once on the right, otherwise by
  position.
- In `R ÷ S`, each divisor column must be a dividend column of a name the
  dividend has once, and the quotient must keep at least one column.
- Course rule, stricter than some textbooks: a natural join needs a shared
  column (write `×` for a product).

The checker (`checker.proof.dfy` and the proof lines in `engine.dfy`) is
proven against it in both directions. Not proven: that the specification
matches the course's intent. That is for review, and the examples help.

The theorem covers σ, π, ρ, δ, τ, ×, ⋈, θ-joins, ⟕ ⟖ ⟗, ∪ ∩ −, ⋉ ⋊ ▷, ÷ and γ,
and assignments, which the checker inlines (their meaning is substitution).
The two semantics it relates:

- `evalRA`: the textbook definitions, with SQL's conventions for NULL.
  Conditions are three-valued, and only TRUE selects or matches.
- `evalQuery`: the SQL fragment the translation emits. It models SQL's alias
  and column-name resolution, correlated `EXISTS`, `DISTINCT`, `GROUP BY`
  and the set operations.

Comparisons, literals, scalar functions (`LOWER`, …) and aggregates are
`extern`: both semantics use the same interpretation, so the theorem holds for
every interpretation, SQLite's and PostgreSQL's alike. The one assumption made
about them is an axiom: an aggregate's value depends on the multiset of its
inputs, not their order (`aggregateIgnoresOrder`).

The database must be well-formed: table names are distinct, column names
within a table are distinct, and rows have the table's width. NULLs and
repeated rows are allowed.

## What is trusted, and how it is tested

- **The printer** (`printSql.ts`), which turns the SQL tree into text.
- **The SQL model** (`evalQuery`) compared with SQLite and PostgreSQL.
- **Reading the catalog** (`getSchema`).
- **`lsc`'s translation to Dafny, and Dafny itself.**

- **That `parser.spec.dfy` and `docs/ra-grammar.ebnf` say the same thing.**
  The Dafny grammar is the one proven; `grammar.test.ts` checks the parser
  against the EBNF, so the two are tested to agree.

How they are tested:
- `endToEnd.test.ts` runs generated expressions over every operator, in every
  notation and with assignments, on both engines. It compares the rows with
  the independent reference evaluator in `../raTestGen.ts`.
- `grammar.test.ts` checks that the parser accepts exactly the language of
  `docs/ra-grammar.ebnf`.
- `../relationalAlgebra.test.ts` and `../lectureF5.test.ts` cover the
  notations and the lecture's examples.

## Working on it

Install [Dafny 4.11](https://github.com/dafny-lang/dafny/releases/tag/v4.11.0)
and put it on `PATH`, then:

```sh
npx lsc check --backend=dafny --slow                          # everything in LemmaScript-files.txt
npx lsc regen --backend=dafny src/ra-engine/core/engine.ts     # after changing the TypeScript
```

- Never edit `*.dfy.gen`.
- In `*.dfy`, add proofs only, never change generated lines; `lsc check`
  enforces this, and bans `assume` and axioms. Longer proofs go in
  `engine.proof.dfy` (`proof-files` in `lemmascript.json`).
- After a TypeScript change, use `regen`, which merges the proofs. Don't
  delete a `.dfy` and generate it afresh, or the proofs are lost.
- `engine.ts` takes about two minutes to verify. Batch mode skips files with a
  time limit over 60 s unless `--slow` is given.
