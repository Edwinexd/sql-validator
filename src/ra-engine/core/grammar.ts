/**
 * Relational Algebra engine for sql-validator
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Test tooling for the formal grammar in docs/ra-grammar.ebnf: an ISO EBNF
 * reader, its translation to BNF, an Earley recognizer, and a generator of
 * random sentences. raGrammar.test.ts uses them to check that the parser
 * accepts exactly the language the grammar describes.
 */

import type { Token } from "./lexer";

// ─── EBNF → BNF ─────────────────────────────────────────────────────────────

export interface Production { lhs: string; rhs: string[] }

export interface Grammar {
  start: string;
  productions: Production[];
  /** Nonterminals: every rule's left-hand side */
  nonterminals: Set<string>;
  /** Token classes declared with a special sequence (`X = ? … ? ;`) */
  tokenClasses: Set<string>;
  /** Quoted terminals ("σ", "(", …) */
  literals: Set<string>;
}

type EToken = { kind: "id" | "lit" | "special" | "punct"; text: string };

function lexEBNF(src: string): EToken[] {
  const out: EToken[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (src.startsWith("(*", i)) {
      const end = src.indexOf("*)", i + 2);
      if (end < 0) throw new Error("Unterminated EBNF comment");
      i = end + 2;
      continue;
    }
    if (ch === '"') {
      const end = src.indexOf('"', i + 1);
      out.push({ kind: "lit", text: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    if (ch === "?") {
      const end = src.indexOf("?", i + 1);
      out.push({ kind: "special", text: src.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { out.push({ kind: "id", text: id[0] }); i += id[0].length; continue; }
    if ("=,|;[]{}()".includes(ch)) { out.push({ kind: "punct", text: ch }); i++; continue; }
    throw new Error(`Unexpected character '${ch}' in EBNF at ${i}`);
  }
  return out;
}

type ENode =
  | { t: "sym"; name: string; literal: boolean }
  | { t: "seq"; items: ENode[] }
  | { t: "alt"; alts: ENode[] }
  | { t: "opt"; body: ENode }
  | { t: "rep"; body: ENode };

/** Read an ISO 14977 EBNF grammar and translate it to BNF. */
export function parseEBNF(src: string, start: string): Grammar {
  const toks = lexEBNF(src);
  let p = 0;
  const peek = () => toks[p];
  const expect = (text: string) => {
    if (toks[p]?.text !== text) throw new Error(`EBNF: expected '${text}', got '${toks[p]?.text}'`);
    p++;
  };

  const parseAlt = (): ENode => {
    const alts = [parseSeq()];
    while (peek()?.text === "|" && peek().kind === "punct") { p++; alts.push(parseSeq()); }
    return alts.length === 1 ? alts[0] : { t: "alt", alts };
  };
  const parseSeq = (): ENode => {
    const items = [parseItem()];
    while (peek()?.text === "," && peek().kind === "punct") { p++; items.push(parseItem()); }
    return items.length === 1 ? items[0] : { t: "seq", items };
  };
  const parseItem = (): ENode => {
    const tok = toks[p++];
    if (tok.kind === "lit") return { t: "sym", name: tok.text, literal: true };
    if (tok.kind === "id") return { t: "sym", name: tok.text, literal: false };
    if (tok.text === "[") { const body = parseAlt(); expect("]"); return { t: "opt", body }; }
    if (tok.text === "{") { const body = parseAlt(); expect("}"); return { t: "rep", body }; }
    if (tok.text === "(") { const body = parseAlt(); expect(")"); return body; }
    throw new Error(`EBNF: unexpected '${tok.text}'`);
  };

  const rules: { name: string; body: ENode }[] = [];
  const tokenClasses = new Set<string>();
  while (p < toks.length) {
    const name = toks[p++];
    if (name.kind !== "id") throw new Error(`EBNF: expected a rule name, got '${name.text}'`);
    expect("=");
    if (peek()?.kind === "special") {
      p++;
      tokenClasses.add(name.text);
    } else {
      rules.push({ name: name.text, body: parseAlt() });
    }
    expect(";");
  }

  const productions: Production[] = [];
  const nonterminals = new Set(rules.map(r => r.name));
  const literals = new Set<string>();
  let fresh = 0;

  // Translate a node to a list of alternatives (each a symbol sequence),
  // introducing helper nonterminals for options and repetitions.
  const lower = (node: ENode, owner: string): string[][] => {
    switch (node.t) {
      case "sym":
        if (node.literal) literals.add(node.name);
        return [[node.name]];
      case "alt":
        return node.alts.flatMap(a => lower(a, owner));
      case "seq": {
        let acc: string[][] = [[]];
        for (const item of node.items) {
          const alts = lower(item, owner);
          if (alts.length === 1) {
            acc = acc.map(a => [...a, ...alts[0]]);
          } else {
            const helper = `${owner}~${++fresh}`;
            nonterminals.add(helper);
            for (const alt of alts) productions.push({ lhs: helper, rhs: alt });
            acc = acc.map(a => [...a, helper]);
          }
        }
        return acc;
      }
      case "opt": {
        const helper = `${owner}~opt${++fresh}`;
        nonterminals.add(helper);
        productions.push({ lhs: helper, rhs: [] });
        for (const alt of lower(node.body, owner)) productions.push({ lhs: helper, rhs: alt });
        return [[helper]];
      }
      case "rep": {
        const helper = `${owner}~rep${++fresh}`;
        nonterminals.add(helper);
        productions.push({ lhs: helper, rhs: [] });
        for (const alt of lower(node.body, owner)) productions.push({ lhs: helper, rhs: [...alt, helper] });
        return [[helper]];
      }
    }
  };

  for (const rule of rules) {
    for (const alt of lower(rule.body, rule.name)) productions.push({ lhs: rule.name, rhs: alt });
  }

  for (const prod of productions) {
    for (const sym of prod.rhs) {
      if (!nonterminals.has(sym) && !tokenClasses.has(sym) && !literals.has(sym)) {
        throw new Error(`EBNF: '${sym}' (in ${prod.lhs}) is neither a rule nor a token class`);
      }
    }
  }
  if (!nonterminals.has(start)) throw new Error(`EBNF: no rule '${start}'`);
  return { start, productions, nonterminals, tokenClasses, literals };
}

// ─── Tokens → grammar terminals ─────────────────────────────────────────────

const TOKEN_TERMINAL: Record<string, string> = {
  SIGMA: "σ", PI: "π", RHO: "ρ", GAMMA: "γ", TAU: "τ", DELTA: "δ",
  CROSS: "×", STAR: "*", NATJOIN: "⋈", JOIN: "⋈", UNION: "∪", INTERSECT: "∩", MINUS: "−", DIVIDE: "÷",
  LEFTJOIN: "⟕", RIGHTJOIN: "⟖", FULLJOIN: "⟗",
  LEFTSEMIJOIN: "⋉", RIGHTSEMIJOIN: "⋊", ANTIJOIN: "▷",
  RPAREN: ")", LBRACKET: "[", RBRACKET: "]", COMMA: ",", DOT: ".", SEMICOLON: ";",
  EQ: "=", NEQ: "<>", LT: "<", GT: ">", LTE: "<=", GTE: ">=",
  AND: "and", OR: "or", NOT: "not", AS: "as", ASC: "asc", DESC: "desc", ARROW: "→", ASSIGN: "←",
  NUMBER: "NUMBER", STRING: "STRING",
};

/** The grammar terminal of every token (the end-of-input token dropped), "(" after a name as CALL_LPAREN. */
function baseTerminalsOf(tokens: Token[]): string[] {
  const out: string[] = [];
  tokens.forEach((tok, k) => {
    if (tok.kind === "EOF") return;
    if (tok.kind === "IDENTIFIER") {
      out.push("IDENT");
      return;
    }
    if (tok.kind === "LPAREN") {
      const prev = tokens[k - 1];
      const adjacent = prev?.kind === "IDENTIFIER" && prev.end === tok.pos;
      out.push(adjacent ? "CALL_LPAREN" : "(");
      return;
    }
    const terminal = TOKEN_TERMINAL[tok.kind];
    if (!terminal) throw new Error(`No grammar terminal for token ${tok.kind}`);
    out.push(terminal);
  });
  return out;
}

const COMPARATORS = new Set(["=", "<>", "<", ">", "<=", ">="]);
const UNARY_SYMBOLS = new Set(["σ", "π", "ρ", "γ", "τ", "δ"]);
const subRecognizers = new WeakMap<Grammar, Map<string, Recognizer>>();

/** A recognizer for one nonterminal of the grammar */
function recognizerFor(g: Grammar, start: string): Recognizer {
  let byStart = subRecognizers.get(g);
  if (!byStart) { byStart = new Map(); subRecognizers.set(g, byStart); }
  let rec = byStart.get(start);
  if (!rec) { rec = new Recognizer({ ...g, start }); byStart.set(start, rec); }
  return rec;
}

/**
 * The terminal classes of every token: one class each, except that a
 * CALL_LPAREN is also a COND_LPAREN, LIST_LPAREN or AGG_LPAREN where the
 * grammar's token-class definitions say so. Those are decided here from the
 * grammar's own rules for values and aggregates (with g), not by the parser.
 */
export function terminalsOf(tokens: Token[], g?: Grammar): string[][] {
  const base = baseTerminalsOf(tokens);
  const out = base.map(t => [t]);
  if (!g) return out;
  const n = base.length;
  const isOpen = (k: number) => base[k] === "(" || base[k] === "CALL_LPAREN";
  /** After "( IDENT { , IDENT } )" starting at k, or -1 */
  const namesEnd = (k: number): number => {
    if (!isOpen(k) || base[k + 1] !== "IDENT") return -1;
    let m = k + 2;
    while (base[m] === "," && base[m + 1] === "IDENT") m += 2;
    return base[m] === ")" ? m + 1 : -1;
  };
  const assignStart = (k: number) =>
    base[k] === "IDENT" && (base[k + 1] === "←" || (namesEnd(k + 1) >= 0 && base[namesEnd(k + 1)] === "←"));
  const startsOperand = (m: number) =>
    m < n && ((base[m] === "IDENT" && !assignStart(m)) || isOpen(m) || UNARY_SYMBOLS.has(base[m]));
  const value = recognizerFor(g, "value");
  const aggregates = recognizerFor(g, "aggregates");
  base.forEach((t, k) => {
    if (t !== "CALL_LPAREN") return;
    const i = k - 1;
    const callViable = value.prefixEnds(base, i).some(m =>
      m > k && (COMPARATORS.has(base[m]) || base[m] === "and" || base[m] === "or" || startsOperand(m)));
    const listViable = namesEnd(k) >= 0 && startsOperand(namesEnd(k));
    const aggViable = aggregates.prefixEnds(base, i).some(m => startsOperand(m));
    if (!callViable) out[k].push("COND_LPAREN");
    if (!listViable) out[k].push("LIST_LPAREN");
    if (!aggViable) out[k].push("AGG_LPAREN");
  });
  return out;
}

// ─── Earley recognizer ──────────────────────────────────────────────────────

/** Nonterminals that derive the empty string */
function nullableSet(g: Grammar): Set<string> {
  const nullable = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const prod of g.productions) {
      if (!nullable.has(prod.lhs) && prod.rhs.every(s => nullable.has(s))) {
        nullable.add(prod.lhs);
        changed = true;
      }
    }
  }
  return nullable;
}

export class Recognizer {
  private byLhs = new Map<string, number[]>();
  private nullable: Set<string>;

  constructor(private g: Grammar) {
    g.productions.forEach((prod, k) => {
      const list = this.byLhs.get(prod.lhs) ?? [];
      list.push(k);
      this.byLhs.set(prod.lhs, list);
    });
    this.nullable = nullableSet(g);
  }

  /** Whether the grammar derives exactly this terminal sequence from its start symbol. */
  accepts(input: (string | string[])[]): boolean {
    return this.run(input, 0).includes(input.length);
  }

  /** Every m such that the start symbol derives input[from..m) */
  prefixEnds(input: (string | string[])[], from: number): number[] {
    return this.run(input, from);
  }

  /** Earley from position `from`: the positions where a derivation of the start symbol ends */
  private run(input: (string | string[])[], from: number): number[] {
    input = input.slice(from);
    const { productions } = this.g;
    // An item is (production, dot, origin), encoded as a string key per set.
    type Item = { prod: number; dot: number; origin: number };
    const sets: Item[][] = [];
    const seen: Set<string>[] = [];
    const add = (k: number, item: Item) => {
      const key = `${item.prod}:${item.dot}:${item.origin}`;
      if (seen[k].has(key)) return;
      seen[k].add(key);
      sets[k].push(item);
    };
    for (let k = 0; k <= input.length; k++) { sets.push([]); seen.push(new Set()); }
    for (const prod of this.byLhs.get(this.g.start) ?? []) add(0, { prod, dot: 0, origin: 0 });

    for (let k = 0; k <= input.length; k++) {
      const set = sets[k];
      for (let n = 0; n < set.length; n++) {
        const item = set[n];
        const rhs = productions[item.prod].rhs;
        if (item.dot < rhs.length) {
          const next = rhs[item.dot];
          if (this.byLhs.has(next)) {
            // Predict; a nullable symbol may also be skipped (Aycock–Horspool)
            for (const prod of this.byLhs.get(next)!) add(k, { prod, dot: 0, origin: k });
            if (this.nullable.has(next)) add(k, { ...item, dot: item.dot + 1 });
          } else if (k < input.length && (Array.isArray(input[k]) ? (input[k] as string[]).includes(next) : input[k] === next)) {
            add(k + 1, { ...item, dot: item.dot + 1 });
          }
        } else {
          // Complete
          const lhs = productions[item.prod].lhs;
          for (const waiting of sets[item.origin]) {
            const wr = productions[waiting.prod].rhs;
            if (waiting.dot < wr.length && wr[waiting.dot] === lhs) {
              add(k, { ...waiting, dot: waiting.dot + 1 });
            }
          }
        }
      }
    }
    const ends: number[] = [];
    sets.forEach((set, k) => {
      if (set.some(item => item.origin === 0 && productions[item.prod].lhs === this.g.start && item.dot === productions[item.prod].rhs.length)) {
        ends.push(from + k);
      }
    });
    return ends;
  }
}

// ─── Sentence generation ────────────────────────────────────────────────────

/** Shortest derivation height of every nonterminal, for bounded generation */
function minHeights(g: Grammar): Map<string, number> {
  const h = new Map<string, number>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const prod of g.productions) {
      let height = 0;
      let ok = true;
      for (const sym of prod.rhs) {
        if (g.nonterminals.has(sym)) {
          const sh = h.get(sym);
          if (sh === undefined) { ok = false; break; }
          height = Math.max(height, sh);
        }
      }
      if (ok && (h.get(prod.lhs) === undefined || height + 1 < h.get(prod.lhs)!)) {
        h.set(prod.lhs, height + 1);
        changed = true;
      }
    }
  }
  return h;
}

export class SentenceGenerator {
  private byLhs = new Map<string, Production[]>();
  private heights: Map<string, number>;

  constructor(private g: Grammar, private random: () => number) {
    for (const prod of g.productions) {
      const list = this.byLhs.get(prod.lhs) ?? [];
      list.push(prod);
      this.byLhs.set(prod.lhs, list);
    }
    this.heights = minHeights(g);
    for (const nt of g.nonterminals) {
      if (!this.heights.has(nt)) throw new Error(`Grammar: '${nt}' derives no finite sentence`);
    }
  }

  private height(prod: Production): number {
    return Math.max(0, ...prod.rhs.map(s => this.heights.get(s) ?? 0));
  }

  /** A random terminal sequence derived from the start symbol. */
  generate(maxDepth = 9): string[] {
    const out: string[] = [];
    const expand = (sym: string, depth: number) => {
      const prods = this.byLhs.get(sym);
      if (!prods) { out.push(sym); return; }
      let choices = prods;
      if (depth >= maxDepth) {
        const best = Math.min(...prods.map(p => this.height(p)));
        choices = prods.filter(p => this.height(p) === best);
      }
      const prod = choices[Math.floor(this.random() * choices.length)];
      for (const s of prod.rhs) expand(s, depth + 1);
    };
    expand(this.g.start, 0);
    return out;
  }
}

// ─── Rendering terminals as text ────────────────────────────────────────────

/** The spellings of every terminal, as listed in docs/ra-grammar.ebnf */
export const SPELLINGS: Record<string, string[]> = {
  "σ": ["σ", "sigma", "select", "SELECT", "\uF073"], "π": ["π", "pi", "project", "\uF070"], "ρ": ["ρ", "rho", "rename"],
  "γ": ["γ", "gamma", "ƒ"], "τ": ["τ", "tau", "sort"], "δ": ["δ", "delta", "distinct"],
  "×": ["×", "cross"], "*": ["*", "∗"], "⋈": ["⋈", "natjoin", "join", "natural join", "NATURAL JOIN", "|X|", "|><|"],
  "∪": ["∪", "union", "⋃", "\uF0C8"],
  "∩": ["∩", "intersect", "⋂", "\uF0C7"], "−": ["−", "-", "\\", "minus", "difference"], "÷": ["÷", "divide", "\uF0B8"],
  "⟕": ["⟕", "leftjoin"], "⟖": ["⟖", "rightjoin"], "⟗": ["⟗", "fulljoin"],
  "⋉": ["⋉", "leftsemijoin"], "⋊": ["⋊", "rightsemijoin"], "▷": ["▷", "antijoin"],
  "←": ["←", "<-", "⟵", "⇐", "\uF0DF"], "→": ["→", "->"],
  "(": ["("], ")": [")"], "[": ["[", "{"], "]": ["]", "}"], ",": [","], ".": ["."], ";": [";"],
  "=": ["="], "<>": ["<>", "!=", "≠", "\uF0B9"], "<": ["<"], ">": [">"], "<=": ["<=", "≤"], ">=": [">=", "≥"],
  "and": ["and", "AND"], "or": ["or", "OR"], "not": ["not", "NOT"],
  "as": ["as", "AS"], "asc": ["asc", "ASC"], "desc": ["desc", "DESC"],
  IDENT: ["R", "S", "T", "a", "b", "c", "Person", "namn", "ålder", "YEAR"],
  NUMBER: ["1", "20", "2.5"],
  STRING: ["'x'", "'Solna'", "'gamla stan'", "'a\\'b'"],
};

/** The token classes of a "(" after a name that a subscript cannot use */
export const FREE_PARENS = new Set(["COND_LPAREN", "LIST_LPAREN", "AGG_LPAREN"]);

/** A token as text, and whether it is written directly after the previous one. */
export interface Piece { text: string; glued: boolean }

/** Render terminals as source text pieces, with a random spelling for each. */
export function renderTerminals(terminals: string[], random: () => number): Piece[] {
  return terminals.map(t => {
    if (FREE_PARENS.has(t) || t === "CALL_LPAREN") return { text: "(", glued: true };
    const options = SPELLINGS[t];
    if (!options) throw new Error(`No spelling for terminal '${t}'`);
    return { text: options[Math.floor(random() * options.length)], glued: false };
  });
}

export function joinPieces(pieces: Piece[]): string {
  return pieces.map((piece, k) => (k === 0 || piece.glued ? "" : " ") + piece.text).join("");
}
