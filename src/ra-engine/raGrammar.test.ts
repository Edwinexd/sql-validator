/**
 * The parser accepts exactly the language of the formal grammar.
 *
 * docs/ra-grammar.ebnf is the specification. These tests read it, translate it
 * to BNF and run an Earley recognizer over the real tokenizer's output, then
 * require the parser to agree with the recognizer:
 *
 * - every sentence the grammar generates parses;
 * - for mutated sentences and for every short token sequence, the parser
 *   accepts exactly when the grammar does.
 */

import { describe, expect, it } from "vitest";
import {
  CONTEXTUAL_KEYWORDS,
  joinPieces,
  parseEBNF,
  type Piece,
  Recognizer,
  renderTerminals,
  SentenceGenerator,
  SPELLINGS,
  terminalsOf,
} from "./raGrammar";
import { parseRA, RAError, tokenizeRA } from "./relationalAlgebra";
import { Rand } from "./raTestGen";
import EBNF from "../../docs/ra-grammar.ebnf?raw";

const grammar = parseEBNF(EBNF, "program");
const recognizer = new Recognizer(grammar);

function parserAccepts(text: string): boolean {
  try {
    parseRA(text);
    return true;
  } catch (e) {
    if (e instanceof RAError) return false;
    throw e;
  }
}

/** The grammar's verdict on a text, via the real tokenizer; null if it does not tokenize. */
function grammarAccepts(text: string): boolean | null {
  let terminals: string[];
  try {
    terminals = terminalsOf(tokenizeRA(text));
  } catch (e) {
    if (e instanceof RAError) return null;
    throw e;
  }
  return recognizer.accepts(terminals);
}

function usesContextualKeyword(text: string): boolean {
  try {
    return terminalsOf(tokenizeRA(text)).some(t => CONTEXTUAL_KEYWORDS.has(t));
  } catch {
    return false;
  }
}

describe("formal grammar (docs/ra-grammar.ebnf)", () => {
  it("is well-formed: every symbol is defined and every terminal has spellings", () => {
    for (const lit of grammar.literals) expect(SPELLINGS[lit], `terminal "${lit}"`).toBeDefined();
    for (const cls of grammar.tokenClasses) {
      if (cls !== "CALL_LPAREN") expect(SPELLINGS[cls], `token class ${cls}`).toBeDefined();
    }
    // Every nonterminal is reachable from the start symbol
    const reachable = new Set([grammar.start]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const prod of grammar.productions) {
        if (!reachable.has(prod.lhs)) continue;
        for (const s of prod.rhs) {
          if (grammar.nonterminals.has(s) && !reachable.has(s)) { reachable.add(s); changed = true; }
        }
      }
    }
    expect([...grammar.nonterminals].filter(n => !reachable.has(n))).toEqual([]);
  });

  it("the recognizer agrees with hand-checked examples", () => {
    const yes = [
      "σ ort = 'Solna' (Person)",
      "π namn, adress (σ ort = 'Solna' (Person))",
      "Person ⋈ Person.pnr = Student.pnr Student",
      "σ (ålder > 20 OR ort = 'Solna') (Person)",
      "A ← σ ort = 'Solna' (Person)\nπ namn (A ⋈ Student)",
      "σ[a = 1](R)", "R ⋈ S", "R ⋈[R.a = S.a] S", "ρ P(a, b) (R)", "ρ a → b (R)",
      "γ ort; COUNT(pnr) AS n (Person)", "γ ort (Person)", "τ a desc, b (R)",
      "σ YEAR(d) = 2024 (R)", "A ← R; B ← S", "A ← R",
    ];
    const no = ["", ";", "σ (R)", "π (R)", "R S", "R ⋈", "σ a (R)", "R ∪", "(R", "A ←", "γ a, (R)"];
    for (const text of yes) expect(grammarAccepts(text), text).toBe(true);
    for (const text of no) expect(grammarAccepts(text), text).toBe(false);
  });

  it("every generated sentence parses (3000 sentences)", () => {
    const rand = new Rand(20261209);
    const gen = new SentenceGenerator(grammar, () => rand.next());
    const failures: string[] = [];
    for (let n = 0; n < 3000; n++) {
      const text = joinPieces(renderTerminals(gen.generate(n % 3 === 0 ? 12 : 8), () => rand.next()));
      expect(grammarAccepts(text), `grammar rejects its own sentence: ${text}`).toBe(true);
      if (!parserAccepts(text)) failures.push(text);
    }
    expect(failures.slice(0, 10)).toEqual([]);
  }, 60_000);

  it("the parser accepts exactly the grammar's language on mutated sentences (8000 mutants)", () => {
    const rand = new Rand(9121);
    const gen = new SentenceGenerator(grammar, () => rand.next());
    const vocabulary = Object.keys(SPELLINGS).filter(t => !CONTEXTUAL_KEYWORDS.has(t));
    const mismatches: string[] = [];
    let accepted = 0;
    let tested = 0;
    for (let n = 0; n < 8000; n++) {
      const pieces: Piece[] = renderTerminals(gen.generate(7), () => rand.next());
      const edits = 1 + rand.int(3);
      for (let e = 0; e < edits; e++) {
        const k = rand.int(pieces.length + 1);
        const choice = rand.int(5);
        const fresh = (): Piece => {
          if (rand.int(6) === 0) return { text: "(", glued: true };
          return renderTerminals([rand.pick(vocabulary)], () => rand.next())[0];
        };
        if (choice === 0 && pieces.length > 1) pieces.splice(Math.min(k, pieces.length - 1), 1);
        else if (choice === 1) pieces.splice(k, 0, fresh());
        else if (choice === 2 && k < pieces.length) pieces[k] = fresh();
        else if (choice === 3 && k + 1 < pieces.length) [pieces[k], pieces[k + 1]] = [pieces[k + 1], pieces[k]];
        else if (k < pieces.length) pieces[k] = { ...pieces[k], glued: !pieces[k].glued };
      }
      const text = joinPieces(pieces);
      if (usesContextualKeyword(text)) continue;
      const expected = grammarAccepts(text);
      if (expected === null) continue;
      tested++;
      if (expected) accepted++;
      if (parserAccepts(text) !== expected) mismatches.push(`${expected ? "grammar accepts" : "grammar rejects"}: ${text}`);
    }
    expect(mismatches.slice(0, 10)).toEqual([]);
    // The mutants must exercise both verdicts
    expect(tested).toBeGreaterThan(5000);
    expect(accepted).toBeGreaterThan(300);
  }, 60_000);

  it("the parser accepts exactly the grammar's language on every token sequence up to length 4", () => {
    const vocabulary: Piece[] = [
      { text: "R", glued: false }, { text: "a", glued: false }, { text: "1", glued: false },
      { text: "σ", glued: false }, { text: "π", glued: false }, { text: "ρ", glued: false },
      { text: "δ", glued: false }, { text: "⋈", glued: false }, { text: "×", glued: false },
      { text: "∪", glued: false }, { text: "(", glued: false }, { text: "(", glued: true },
      { text: ")", glued: false }, { text: "[", glued: false }, { text: "]", glued: false },
      { text: "=", glued: false }, { text: ",", glued: false }, { text: "←", glued: false },
      { text: ";", glued: false }, { text: "→", glued: false },
    ];
    const mismatches: string[] = [];
    let accepted = 0;
    const visit = (pieces: Piece[]) => {
      if (pieces.length > 0) {
        const text = joinPieces(pieces);
        const expected = grammarAccepts(text);
        if (expected !== null) {
          if (expected) accepted++;
          if (parserAccepts(text) !== expected) mismatches.push(`${expected ? "grammar accepts" : "grammar rejects"}: ${text}`);
        }
      }
      if (pieces.length === 4) return;
      for (const piece of vocabulary) visit([...pieces, piece]);
    };
    visit([]);
    expect(mismatches.slice(0, 10)).toEqual([]);
    expect(accepted).toBeGreaterThan(50);
  }, 60_000);
});
