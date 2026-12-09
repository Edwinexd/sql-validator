/**
 * The verified parser builds the same syntax tree as the engine's parser, and
 * accepts and rejects the same inputs (γ excepted: the core follows the formal
 * grammar there, see below).
 */
import { describe, expect, it } from "vitest";
import { lex } from "./lexer";
import { parseProgram } from "./parser";
import { RAError, parseRALegacy } from "../relationalAlgebra";
import { ExprGen, Rand, STYLES, extractAssignments, printExpr } from "../raTestGen";

type Out = { ok: true; tree: string } | { ok: false };

/** JSON without undefined fields, so optional fields compare equal */
function canon(v: unknown): string {
  return JSON.stringify(v);
}

function legacy(input: string): Out {
  try {
    return { ok: true, tree: canon(parseRALegacy(input)) };
  } catch (e) {
    if (e instanceof RAError) return { ok: false };
    throw e;
  }
}

function verified(input: string): Out {
  const l = lex(input);
  if (l.tag === "err") return { ok: false };
  const p = parseProgram(l.tokens, l.source.length);
  return p.tag === "ok" ? { ok: true, tree: canon(p.program) } : { ok: false };
}

/**
 * The engine's γ parser also accepts trailing commas and empty subscripts
 * (γ[](R), γ a, (R)), and rejects γ a (R); the core follows the grammar.
 */
function comparable(input: string): boolean {
  return !/γ|gamma|ƒ|ℱ|\uF067/i.test(input);
}

function check(input: string) {
  const a = verified(input);
  const b = legacy(input);
  if (a.ok && b.ok) expect(a.tree, input).toBe(b.tree);
  else if (comparable(input)) expect(a.ok, input).toBe(b.ok);
}

const LECTURE = [
  "σ ort = 'Solna' (Person)",
  "π namn, adress (σ ort = 'Solna' (Person))",
  "Person ⋈ Person.pnr = Student.pnr Student",
  "σ (ålder > 20 OR ort = 'Solna') (Person)",
  "A ← σ ort = 'Solna' (Person)\nπ namn (A ⋈ Student)",
  "Pers2(id, name, length, weight, country) ← Person\nPers2",
  "Svar(Företag, Antal) ← Company γ COUNT(Person) WORKS_AT\nSvar",
  "RaderIWorksAt(Antal) ← γ COUNT(*) WORKS_AT",
  "TEMP(Företag, Antal) ← Company γ COUNT(Person) WORKS_AT\nSVAR ← σ Antal > 1 TEMP",
  "π Namn ANSTÄLLD ⋈ σ Anamn = 'Bröd' AVDELNING", "A * B", "A DIFFERENCE B",
  "ρ P (Person)", "ρ P(a, b) (Person)", "ρ[P(a, b)](Person)", "ρ a→b, c→d (R)",
  "σ YEAR(d) = 2024 (R)", "σ a = b (R)", "σ a = b(R)", "A ← σ x = y(R)\nB ← A",
  "τ a desc, b asc (R)", "γ[a; COUNT(b) AS n, SUM(c)](R)", "γ a; MAX(b) (R)",
  "R ⟕ R.a = S.a S", "R ⟗[a = b] S", "R ⋉ S ▷ T ⋊ U ÷ V", "δ R", "", ";", "A ←", "R S",
];

describe("verified parser", () => {
  it("matches the engine on the lecture notation and edge cases", () => {
    for (const input of LECTURE) check(input);
  });

  it("matches the engine on generated programs in every notation (3000)", () => {
    const rand = new Rand(91);
    const gen = new ExprGen(rand);
    for (let n = 0; n < 600; n++) {
      const node = gen.expr(1 + (n % 4)).node;
      const { assignments, result } = extractAssignments(node, rand, 0.3);
      for (const style of STYLES) {
        const stmts = assignments.map(([name, e]) => `${name} ← ${printExpr(e, style)}`);
        check([...stmts, printExpr(result, style)].join(rand.pick(["\n", ";\n", "; "])));
      }
    }
  }, 60_000);

  it("matches the engine on mutated programs (20000)", () => {
    const rand = new Rand(13);
    const gen = new ExprGen(rand);
    const pieces = ["σ", "π", "ρ", "⋈", "×", "∪", "−", "(", ")", "[", "]", "=", ",", "←", ";", "R", "a", "'x'", "1", "→", ".", "and", "not", "τ", "δ", "÷", "⋉"];
    for (let n = 0; n < 20000; n++) {
      const tokens = printExpr(gen.expr(1 + (n % 3)).node, rand.pick(STYLES)).split(" ");
      for (let e = 1 + rand.int(3); e > 0; e--) {
        const k = rand.int(tokens.length + 1);
        const what = rand.int(3);
        if (what === 0) tokens.splice(k, 1);
        else if (what === 1) tokens.splice(k, 0, rand.pick(pieces));
        else tokens[k] = rand.pick(pieces);
      }
      check(tokens.join(rand.pick([" ", ""])));
    }
  }, 60_000);
});
