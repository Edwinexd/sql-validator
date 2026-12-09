/**
 * The verified lexer tokenizes exactly like the engine's tokenizer: the same
 * tokens at the same positions, and errors on the same inputs.
 */
import { describe, expect, it } from "vitest";
import { lex } from "./lexer";
import { RAError, tokenizeRA } from "../relationalAlgebra";
import { ExprGen, Rand, STYLES, printExpr } from "../raTestGen";

type Out = { ok: true; tokens: string[] } | { ok: false };

function legacy(input: string): Out {
  try {
    return { ok: true, tokens: tokenizeRA(input).filter(t => t.type !== "EOF").map(t => `${t.type}:${t.value}@${t.pos}`) };
  } catch (e) {
    if (e instanceof RAError) return { ok: false };
    throw e;
  }
}

function verified(input: string): Out {
  const r = lex(input);
  return r.tag === "ok" ? { ok: true, tokens: r.tokens.map(t => `${t.kind}:${t.text}@${t.pos}`) } : { ok: false };
}

const LECTURE = [
  "σ ort = 'Solna' (Person)",
  "π namn, adress (σ ort = 'Solna' (Person))",
  "Person ⋈ Person.pnr = Student.pnr Student",
  "σ (ålder > 20 OR ort = 'Solna') (Person)",
  "A ← σ ort = 'Solna' (Person)\nπ namn (A ⋈ Student)",
  "Pers3(MittId, Mittland) ← \uF070 Id, land Person",
  "Svar(Företag, Antal) ← Company ƒ COUNT(*) WORKS_AT",
  "ANSTÄLLD NATURAL JOIN AVDELNING", "A DIFFERENCE B", "A * B", "σ a ≠ 1 ∧ b ≤ 2 (R)",
  "sigma_{ort = 'Solna'}(Person)", "pi_ [namn] R", "R |X| S", "R |><| S", "R |x| S",
  "σ ort = ‘Solna’ (Person)", "A ⟵ R", "R ⨝ S", "R ∖ S", "Π a R", "Σ a = 1 R",
  "-- comment\nR", "'unterminated", "R | S", "R # S", "σ a = 'it\\'s' R", "1.2.3", "natural", "natural  join_x",
];

describe("verified lexer", () => {
  it("matches the engine on the lecture notation", () => {
    for (const input of LECTURE) expect(verified(input), input).toEqual(legacy(input));
  });

  it("matches the engine on generated programs in every notation (2500)", () => {
    const gen = new ExprGen(new Rand(77));
    for (let n = 0; n < 500; n++) {
      const node = gen.expr(1 + (n % 4)).node;
      for (const style of STYLES) {
        const text = printExpr(node, style);
        expect(verified(text), text).toEqual(legacy(text));
      }
    }
  }, 60_000);

  it("matches the engine on random character soup (20000)", () => {
    const rand = new Rand(5);
    const alphabet = [..."abcXYZ_019 .,;'\\\n\t()[]{}|<>-=!*σπρ×⋈∪∩−÷←→åÄ⨝\u00A0\u200B\uF070\uF0DF"];
    for (let n = 0; n < 20000; n++) {
      let text = "";
      const len = rand.int(12);
      for (let k = 0; k < len; k++) text += rand.pick(alphabet);
      expect(verified(text), JSON.stringify(text)).toEqual(legacy(text));
    }
  }, 60_000);
});
