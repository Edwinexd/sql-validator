/*
Relational Algebra engine for sql-validator
Copyright (C) 2026 Edwin Sundberg

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

*/

/**
 * Shared constants and utilities for RA highlighting and preview rendering.
 */

/**
 * Look-alike characters that commonly arrive when RA is pasted from Word,
 * lecture slides or other editors, mapped to the canonical character the
 * engine understands. Every entry maps one character to one character.
 */
export const SYMBOL_ALIASES: Record<string, string> = {
  "⨝": "⋈", // U+2A1D JOIN
  "∖": "−", // U+2216 SET MINUS
  "Π": "π", // capital pi
  "Σ": "σ", // capital sigma
  "⟵": "←", // U+27F5 LONG LEFTWARDS ARROW
  "‘": "'", "’": "'", // curly single quotes
  "“": "'", "”": "'", // curly double quotes
  "\u00A0": " ", "\u202F": " ", // no-break spaces
  "⋃": "∪", "⋂": "∩", // n-ary union and intersection (PowerPoint)
  "⇐": "←", "⇦": "←", "⟸": "←", // left arrows used for assignment
  "ƒ": "γ", "ℱ": "γ", // the aggregation symbol in some lecture notes
  "∗": "*", // asterisk operator
  ...symbolFontCharacters(),
};

/**
 * Text copied from PowerPoint or a PDF made from it keeps the Symbol and
 * Wingdings fonts' private-use code points: U+F0xx, where xx is the byte in the
 * font. In Symbol, letters stand for Greek letters and the upper half for math
 * symbols; Wingdings' left arrow (U+F0DF) is how ← arrives from the slides.
 */
function symbolFontCharacters(): Record<string, string> {
  const out: Record<string, string> = {};
  const greek: Record<string, string> = {
    p: "π", s: "σ", r: "ρ", g: "γ", t: "τ", d: "δ", q: "θ", P: "π", S: "σ",
  };
  for (let byte = 0x20; byte <= 0x7e; byte++) {
    const ch = String.fromCharCode(byte);
    if (/[A-Za-z]/.test(ch) && !greek[ch]) continue;
    out[String.fromCharCode(0xf000 + byte)] = greek[ch] ?? ch;
  }
  const upper: Record<number, string> = {
    0xb4: "×", 0xb8: "÷", 0xb9: "≠", 0xa3: "≤", 0xb3: "≥", 0xc7: "∩", 0xc8: "∪",
    0xac: "←", 0xdc: "←", 0xdf: "←", 0xe7: "←", 0xa0: " ",
  };
  for (const [byte, ch] of Object.entries(upper)) out[String.fromCharCode(0xf000 + Number(byte))] = ch;
  return out;
}

/** Zero-width characters that are invisible in editors and must be ignored */
const ZERO_WIDTH = /\u200B|\u200C|\u200D|\uFEFF/g;

/** Characters accepted as string-literal delimiters (before normalisation) */
export const QUOTE_CHARS = new Set(["'", "‘", "’", "“", "”"]);

/**
 * Normalise pasted RA text: map look-alike symbols and curly quotes to their
 * canonical form and strip zero-width characters. Used by the parser and the
 * preview so both see the same input.
 */
export function normalizeRA(input: string): string {
  let out = "";
  for (const ch of input.replace(ZERO_WIDTH, "")) {
    out += SYMBOL_ALIASES[ch] ?? ch;
  }
  return out;
}

// RA operator symbol sets (aliases included so highlighting matches parsing)
export const UNARY_SYMBOLS = new Set(["σ", "π", "ρ", "γ", "τ", "δ", "Σ", "Π"]);
export const BINARY_SYMBOLS = new Set(["×", "⋈", "⨝", "∪", "∩", "−", "∖", "÷", "⟕", "⟖", "⟗", "⋉", "⋊", "▷", "←", "⟵"]);

// RA keyword sets (lowercase)
export const UNARY_KEYWORDS = new Set([
  "sigma", "select", "pi", "project", "rho", "rename",
  "gamma", "tau", "sort", "delta", "distinct",
]);
export const BINARY_KEYWORDS = new Set([
  "cross", "natjoin", "join", "union", "intersect", "minus", "difference",
  "divide", "leftjoin", "rightjoin", "fulljoin",
  "leftsemijoin", "rightsemijoin", "antijoin",
]);
export const LOGIC_KEYWORDS = new Set(["and", "or", "not"]);
export const MODIFIER_KEYWORDS = new Set(["asc", "desc", "as"]);
export const AGGREGATE_KEYWORDS = new Set(["count", "sum", "avg", "min", "max"]);

// Keyword to Unicode symbol mappings (used by RAPreview for pretty-printing)
export const UNARY_KEYWORD_SYMBOLS: Record<string, string> = {
  sigma: "σ", select: "σ",
  pi: "π", project: "π",
  rho: "ρ", rename: "ρ",
  gamma: "γ",
  tau: "τ", sort: "τ",
  delta: "δ", distinct: "δ",
};
export const BINARY_KEYWORD_SYMBOLS: Record<string, string> = {
  cross: "×",
  natjoin: "⋈", join: "⋈",
  union: "∪",
  intersect: "∩",
  minus: "−",
  divide: "÷",
  leftjoin: "⟕",
  rightjoin: "⟖",
  fulljoin: "⟗",
  leftsemijoin: "⋉",
  rightsemijoin: "⋊",
  antijoin: "▷",
};

/** Escape HTML special characters */
export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Skip all whitespace, line breaks included */
export function skipBlank(code: string, i: number): number {
  while (i < code.length && /\s/.test(code[i])) i++;
  return i;
}

/** Skip horizontal whitespace (spaces and tabs, not newlines) */
export function skipWs(code: string, i: number): number {
  while (i < code.length && (code[i] === " " || code[i] === "\t")) i++;
  return i;
}

/** Regex patterns for identifier characters */
// Latin letters incl. å ä ö é ü …, but not × (U+00D7) and ÷ (U+00F7), which sit in that block
export const IDENT_START = /[a-zA-Z_\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]/;
export const IDENT_CHAR = /[a-zA-Z0-9_\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]/;

/**
 * A wrapper function that produces a styled HTML span.
 * Takes a semantic token type and the escaped text.
 */
export type StyleWrapper = (type: "op" | "logic" | "str" | "num" | "ident", text: string) => string;

/**
 * Tokenize and highlight subscript content (conditions, column lists, etc.)
 * using the provided style wrapper for output.
 */
export function highlightSubContent(content: string, wrap: StyleWrapper): string {
  const parts: string[] = [];
  let i = 0;

  while (i < content.length) {
    // String literals
    if (content[i] === "'") {
      let str = "'";
      i++;
      while (i < content.length && content[i] !== "'") { str += content[i]; i++; }
      if (i < content.length) { str += "'"; i++; }
      parts.push(wrap("str", esc(str)));
      continue;
    }
    // Numbers
    if (/\d/.test(content[i])) {
      let num = "";
      while (i < content.length && /[\d.]/.test(content[i])) { num += content[i]; i++; }
      parts.push(wrap("num", esc(num)));
      continue;
    }
    // Keywords and identifiers
    if (IDENT_START.test(content[i])) {
      let ident = "";
      while (i < content.length && IDENT_CHAR.test(content[i])) { ident += content[i]; i++; }
      const lower = ident.toLowerCase();
      if (LOGIC_KEYWORDS.has(lower) || MODIFIER_KEYWORDS.has(lower)) {
        parts.push(wrap("logic", esc(ident)));
      } else if (AGGREGATE_KEYWORDS.has(lower)) {
        parts.push(wrap("op", esc(ident)));
      } else {
        parts.push(esc(ident));
      }
      continue;
    }
    // Arrow → or ->
    if (content[i] === "→") {
      parts.push(wrap("op", "→"));
      i++;
      continue;
    }
    if (content[i] === "-" && i + 1 < content.length && content[i + 1] === ">") {
      parts.push(wrap("op", esc("->")));
      i += 2;
      continue;
    }
    // Comparison ops
    if ("<>!=".includes(content[i])) {
      let op = content[i]; i++;
      if (i < content.length && (content[i] === "=" || content[i] === ">")) { op += content[i]; i++; }
      parts.push(wrap("logic", esc(op)));
      continue;
    }
    // Everything else
    parts.push(esc(content[i]));
    i++;
  }

  return parts.join("");
}

/**
 * Extract bracket content from code starting at position i.
 * Handles [..], {..}, and _{..} patterns.
 * Returns [newIndex, extractedContent] or [originalIndex, null] if no bracket found.
 */
export function extractBracketContent(code: string, startI: number): [number, string | null] {
  let i = skipWs(code, startI);
  if (i >= code.length) return [startI, null];

  // Handle _{ or _[ prefix — only if followed by a bracket
  if (code[i] === "_") {
    const afterUnderscore = skipWs(code, i + 1);
    if (afterUnderscore < code.length && (code[afterUnderscore] === "{" || code[afterUnderscore] === "[")) {
      i = afterUnderscore;
    }
  }

  if (code[i] === "[" || code[i] === "{") {
    i++; // past opening bracket
    let depth = 1;
    let content = "";
    while (i < code.length && depth > 0) {
      if (code[i] === "[" || code[i] === "{") depth++;
      if (code[i] === "]" || code[i] === "}") depth--;
      if (depth > 0) content += code[i];
      i++;
    }
    // Only treat as bracket content if the bracket was actually closed
    if (depth === 0) {
      return [i, content];
    }
    return [startI, null];
  }

  return [startI, null];
}

/**
 * Length of `word` without a trailing `_` decoration when the word is an RA
 * operator keyword written LaTeX-style before a bracket (sigma_{cond}),
 * otherwise the full length.
 */
export function keywordLength(word: string, rest: string): number {
  const bare = word.replace(/_+$/, "");
  if (bare === word || !/^\s*[[{]/.test(rest)) return word.length;
  const lower = bare.toLowerCase();
  return UNARY_KEYWORDS.has(lower) || BINARY_KEYWORDS.has(lower) ? bare.length : word.length;
}

/** Index just past the string literal that starts (with a quote) at i */
function skipString(code: string, i: number): number {
  i++;
  while (i < code.length && code[i] !== "'") i++;
  return Math.min(i + 1, code.length);
}

/** Index of the parenthesis matching the one at i, or -1 if it is never closed */
export function matchParen(code: string, i: number): number {
  let depth = 0;
  for (let k = i; k < code.length; k++) {
    if (code[k] === "'") { k = skipString(code, k) - 1; continue; }
    if (code[k] === "(") depth++;
    if (code[k] === ")" && --depth === 0) return k;
  }
  return -1;
}

/** A comparison operator outside string literals: what makes text a condition */
export function hasComparison(text: string): boolean {
  return /[=<>]/.test(text.replace(/'[^']*'?/g, ""));
}

/** Text that cannot end a subscript: it still needs its right-hand side */
const INCOMPLETE_END = /(?:[=<>!,;.]|→|->|\b(?:and|or|not|as))$/i;

/** operand: a group or word that may be the operand; call: a name's argument list */
type Item = "operand" | "call" | "other";

/** The last item scanned; `word` marks a plain word, `afterWord` one that directly follows another (`city Person`) */
interface Last { start: number; kind: Item; word?: boolean; afterWord?: boolean }

/**
 * Find an implicit (bracket-free) subscript starting at `start`, as written
 * in lecture notation and pasted from Word: `σ age > 20 (R)`, `π a, b R`,
 * `R ⋈ R.id = S.id S`. Mirrors the parser: the subscript is everything up to
 * the operand, which is the last parenthesised group or word before the
 * expression ends, or the next prefix operator (π a σ … R).
 *
 * - A parenthesis directly after a name is a call (COUNT(x), ρ P(a, b)).
 * - For γ, a `;` straight after the grouping columns separates them from the
 *   aggregates; any other `;` (after the operand, or a second one) ends the statement.
 * - A line break ends the scan unless the subscript is still incomplete
 *   (empty, or ending in an operator such as `=`, `,` or `and`).
 *
 * Returns [end, subscript] or null when there is no subscript.
 */
export function scanImplicitSubscript(code: string, start: number, op: string): [number, string] | null {
  let k = start;
  let last: Last | null = null;
  let operatorFollows = false;
  let gammaSeparated = false;

  // At a line break an argument list (COUNT(x) / AS n) is not taken as the operand
  const candidate = (atLineBreak = false): [number, string] | null => {
    const isOperand = last?.kind === "operand" || (last?.kind === "call" && !atLineBreak);
    if (!operatorFollows && !isOperand) return null;
    const raw = code.slice(start, operatorFollows ? k : last!.start).trimEnd();
    const text = raw.trimStart();
    return text ? [start + raw.length, text] : null;
  };

  for (;;) {
    let stopAtNewline = false;
    while (k < code.length) {
      const ch = code[k];
      if (ch === "\n" || ch === "\r") { stopAtNewline = true; break; }
      if (ch === " " || ch === "\t") { k++; continue; }
      if (ch === "-" && code[k + 1] === "-") break; // comment
      if (ch === ")") break; // closes an enclosing group
      if (ch === ";") {
        // γ's separator follows its grouping columns: a plain word that is not itself the operand
        const separator = op === "γ" && !gammaSeparated && !!last?.word && !last.afterWord;
        if (!separator) break; // statement separator
        gammaSeparated = true;
        last = { start: k, kind: "other" };
        k++;
        continue;
      }
      if (ch === "<" && code[k + 1] === "-") break; // assignment
      if (ch === "|" && /^\|(?:[Xx]|><)\|/.test(code.slice(k))) break; // |X| join
      if (UNARY_SYMBOLS.has(ch)) { operatorFollows = true; break; }
      if (BINARY_SYMBOLS.has(ch)) break;
      if (ch === "'") { last = { start: k, kind: "other" }; k = skipString(code, k); continue; }
      if (ch === "(") {
        const close = matchParen(code, k);
        if (close < 0) break;
        // A group is the operand if nothing follows it. After a name (COUNT(x),
        // ρ P(a, b)) it is an argument list, unless it ends the expression (σ a = b(R)).
        const isCall = k > start && IDENT_CHAR.test(code[k - 1]);
        last = { start: k, kind: isCall ? "call" : "operand" };
        k = close + 1;
        continue;
      }
      if (IDENT_START.test(ch)) {
        let end = k;
        while (end < code.length && IDENT_CHAR.test(code[end])) end++;
        const word = code.slice(k, end);
        const bare = word.slice(0, keywordLength(word, code.slice(end))).toLowerCase();
        if (UNARY_KEYWORDS.has(bare)) { operatorFollows = true; break; }
        if (BINARY_KEYWORDS.has(bare)) break;
        const isPlainWord = !LOGIC_KEYWORDS.has(bare) && !MODIFIER_KEYWORDS.has(bare) && code[end] !== "." && code[k - 1] !== ".";
        last = { start: k, kind: isPlainWord ? "operand" : "other", word: isPlainWord, afterWord: isPlainWord && !!last?.word };
        k = end;
        continue;
      }
      last = { start: k, kind: "other" };
      k++;
    }
    if (!stopAtNewline || operatorFollows) return candidate();
    // At a line break: continue only while the subscript is still incomplete
    const found = candidate(true);
    if (found && !INCOMPLETE_END.test(found[1])) return found;
    k++;
  }
}
