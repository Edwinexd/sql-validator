/**
 * Relational Algebra engine for sql-validator: verified core, lexer.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Pure TypeScript in the LemmaScript subset: no regular expressions, no
 * exceptions. `lsc` translates it to Dafny (lexer.dfy), where termination,
 * bounds and the token properties stated in the //@ contracts are proven.
 */

export type TokKind =
  | "SIGMA" | "PI" | "RHO" | "GAMMA" | "TAU" | "DELTA"
  | "CROSS" | "STAR" | "NATJOIN" | "JOIN" | "UNION" | "INTERSECT" | "MINUS" | "DIVIDE"
  | "LEFTJOIN" | "RIGHTJOIN" | "FULLJOIN" | "LEFTSEMIJOIN" | "RIGHTSEMIJOIN" | "ANTIJOIN"
  | "LPAREN" | "RPAREN" | "LBRACKET" | "RBRACKET" | "COMMA" | "DOT" | "SEMICOLON"
  | "IDENTIFIER" | "NUMBER" | "STRING"
  | "EQ" | "NEQ" | "LT" | "GT" | "LTE" | "GTE" | "AND" | "OR" | "NOT" | "AS" | "ASC" | "DESC"
  | "ARROW" | "ASSIGN"
  | "EOF"; // never emitted: the parser's lookahead past the last token

/**
 * A token. `text` is the identifier or number as written, or a string
 * literal's content with escapes resolved. It spans [pos, end) of the
 * normalised input.
 */
export type Token = { kind: TokKind; text: string; pos: number; end: number };

export type LexResult =
  | { tag: "ok"; tokens: Token[]; source: string }
  | { tag: "err"; message: string; pos: number };

// ─── Normalisation ──────────────────────────────────────────────────────────

/** The canonical character for a pasted look-alike, or the character itself. */
export function canonicalChar(c: number): number {
  //@ verify
  //@ ensures 0 <= c && c < 65536 ==> 0 <= \result && \result < 65536
  if (c === 0x2a1d) return 0x22c8; // ⨝ → ⋈
  if (c === 0x2216) return 0x2212; // ∖ → −
  if (c === 0x03a0) return 0x03c0; // Π → π
  if (c === 0x03a3) return 0x03c3; // Σ → σ
  if (c === 0x27f5 || c === 0x21d0 || c === 0x21e6 || c === 0x27f8) return 0x2190; // ⟵ ⇐ ⇦ ⟸ → ←
  if (c === 0x2018 || c === 0x2019 || c === 0x201c || c === 0x201d) return 0x27; // curly quotes → '
  if (c === 0x00a0 || c === 0x202f) return 0x20; // no-break spaces
  if (c === 0x22c3) return 0x222a; // ⋃ → ∪
  if (c === 0x22c2) return 0x2229; // ⋂ → ∩
  if (c === 0x0192 || c === 0x2131) return 0x03b3; // ƒ ℱ → γ
  if (c === 0x2217) return 0x2a; // ∗ → *
  // PowerPoint's Symbol and Wingdings fonts: U+F0xx, where xx is the byte in the font
  if (c >= 0xf020 && c <= 0xf0ff) return symbolFontChar(c - 0xf000);
  return c;
}

/** The character a Symbol or Wingdings font byte shows, as far as RA uses them. */
function symbolFontChar(b: number): number {
  //@ verify
  //@ requires 0x20 <= b && b <= 0xff
  //@ ensures 0 <= \result && \result < 65536
  if (b === 0x70 || b === 0x50) return 0x03c0; // p P → π
  if (b === 0x73 || b === 0x53) return 0x03c3; // s S → σ
  if (b === 0x72) return 0x03c1; // r → ρ
  if (b === 0x67) return 0x03b3; // g → γ
  if (b === 0x74) return 0x03c4; // t → τ
  if (b === 0x64) return 0x03b4; // d → δ
  if (b === 0x71) return 0x03b8; // q → θ
  if (b === 0xb4) return 0x00d7; // ×
  if (b === 0xb8) return 0x00f7; // ÷
  if (b === 0xb9) return 0x2260; // ≠
  if (b === 0xa3) return 0x2264; // ≤
  if (b === 0xb3) return 0x2265; // ≥
  if (b === 0xc7) return 0x2229; // ∩
  if (b === 0xc8) return 0x222a; // ∪
  if (b === 0xac || b === 0xdc || b === 0xdf || b === 0xe7) return 0x2190; // arrows → ←
  if (b === 0xa0) return 0x20;
  if (b <= 0x7e && !isAsciiLetter(b)) return b; // punctuation and digits
  return 0xf000 + b; // anything else stays as it was
}

function isAsciiLetter(c: number): boolean {
  //@ verify
  return (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
}

/** Zero-width characters, invisible in editors */
function isZeroWidth(c: number): boolean {
  //@ verify
  return c === 0x200b || c === 0x200c || c === 0x200d || c === 0xfeff;
}

/** Normalise pasted text: map look-alikes and drop zero-width characters. */
export function normalize(input: string): string {
  //@ verify
  //@ ensures \result.length <= input.length
  let out = "";
  let i = 0;
  while (i < input.length) {
    //@ invariant 0 <= i && i <= input.length
    //@ invariant out.length <= i
    //@ decreases input.length - i
    const c = input.charCodeAt(i);
    if (!isZeroWidth(c)) {
      out = out + String.fromCharCode(canonicalChar(c));
    }
    i = i + 1;
  }
  return out;
}

// ─── Character classes ──────────────────────────────────────────────────────

/** JavaScript's \s: the characters String.prototype.trim removes */
export function isSpace(c: number): boolean {
  //@ verify
  return c === 0x20 || (c >= 0x09 && c <= 0x0d) || c === 0xa0 || c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f ||
    c === 0x205f || c === 0x3000 || c === 0xfeff;
}

export function isDigit(c: number): boolean {
  //@ verify
  return c >= 0x30 && c <= 0x39;
}

/** Letters that start an identifier: ASCII, Latin-1 and Latin Extended letters (not × ÷), _ */
export function isIdentStart(c: number): boolean {
  //@ verify
  return isAsciiLetter(c) || c === 0x5f ||
    (c >= 0xc0 && c <= 0xd6) || (c >= 0xd8 && c <= 0xf6) || (c >= 0xf8 && c <= 0x24f);
}

export function isIdentChar(c: number): boolean {
  //@ verify
  return isIdentStart(c) || isDigit(c);
}

/** ASCII lower case of a character code; other characters unchanged */
function asciiLowerCode(c: number): number {
  //@ verify
  if (c >= 0x41 && c <= 0x5a) return c + 32;
  return c;
}

/** Whether `s` equals the lower-case ASCII word `kw`, ignoring ASCII case */
export function equalsKeyword(s: string, kw: string): boolean {
  //@ verify
  if (s.length !== kw.length) return false;
  let i = 0;
  while (i < s.length) {
    //@ invariant 0 <= i && i <= s.length
    //@ decreases s.length - i
    if (asciiLowerCode(s.charCodeAt(i)) !== kw.charCodeAt(i)) return false;
    i = i + 1;
  }
  return true;
}

/** The operator a keyword spells, or IDENTIFIER */
export function keywordKind(w: string): TokKind {
  //@ verify
  if (equalsKeyword(w, "sigma") || equalsKeyword(w, "select")) return "SIGMA";
  if (equalsKeyword(w, "pi") || equalsKeyword(w, "project")) return "PI";
  if (equalsKeyword(w, "rho") || equalsKeyword(w, "rename")) return "RHO";
  if (equalsKeyword(w, "gamma")) return "GAMMA";
  if (equalsKeyword(w, "tau") || equalsKeyword(w, "sort")) return "TAU";
  if (equalsKeyword(w, "delta") || equalsKeyword(w, "distinct")) return "DELTA";
  if (equalsKeyword(w, "cross")) return "CROSS";
  if (equalsKeyword(w, "natjoin")) return "NATJOIN";
  if (equalsKeyword(w, "join")) return "JOIN";
  if (equalsKeyword(w, "union")) return "UNION";
  if (equalsKeyword(w, "intersect")) return "INTERSECT";
  if (equalsKeyword(w, "minus") || equalsKeyword(w, "difference")) return "MINUS";
  if (equalsKeyword(w, "divide")) return "DIVIDE";
  if (equalsKeyword(w, "leftjoin")) return "LEFTJOIN";
  if (equalsKeyword(w, "rightjoin")) return "RIGHTJOIN";
  if (equalsKeyword(w, "fulljoin")) return "FULLJOIN";
  if (equalsKeyword(w, "leftsemijoin")) return "LEFTSEMIJOIN";
  if (equalsKeyword(w, "rightsemijoin")) return "RIGHTSEMIJOIN";
  if (equalsKeyword(w, "antijoin")) return "ANTIJOIN";
  if (equalsKeyword(w, "and")) return "AND";
  if (equalsKeyword(w, "or")) return "OR";
  if (equalsKeyword(w, "not")) return "NOT";
  // Reserved: aggregate aliases and sort directions
  if (equalsKeyword(w, "as")) return "AS";
  if (equalsKeyword(w, "asc")) return "ASC";
  if (equalsKeyword(w, "desc")) return "DESC";
  return "IDENTIFIER";
}

/** The operator a single symbol character is, or IDENTIFIER if none */
export function symbolKind(c: number): TokKind {
  //@ verify
  if (c === 0x03c3) return "SIGMA"; // σ
  if (c === 0x03c0) return "PI"; // π
  if (c === 0x03c1) return "RHO"; // ρ
  if (c === 0x03b3) return "GAMMA"; // γ
  if (c === 0x03c4) return "TAU"; // τ
  if (c === 0x03b4) return "DELTA"; // δ
  if (c === 0x00d7) return "CROSS"; // ×
  if (c === 0x22c8) return "NATJOIN"; // ⋈
  if (c === 0x222a) return "UNION"; // ∪
  if (c === 0x2229) return "INTERSECT"; // ∩
  if (c === 0x2212) return "MINUS"; // −
  if (c === 0x00f7) return "DIVIDE"; // ÷
  if (c === 0x27d5) return "LEFTJOIN"; // ⟕
  if (c === 0x27d6) return "RIGHTJOIN"; // ⟖
  if (c === 0x27d7) return "FULLJOIN"; // ⟗
  if (c === 0x22c9) return "LEFTSEMIJOIN"; // ⋉
  if (c === 0x22ca) return "RIGHTSEMIJOIN"; // ⋊
  if (c === 0x25b7) return "ANTIJOIN"; // ▷
  if (c === 0x2190) return "ASSIGN"; // ←
  if (c === 0x2260) return "NEQ"; // ≠
  if (c === 0x2264) return "LTE"; // ≤
  if (c === 0x2265) return "GTE"; // ≥
  if (c === 0x2192) return "ARROW"; // →
  if (c === 0x28) return "LPAREN";
  if (c === 0x29) return "RPAREN";
  if (c === 0x5b || c === 0x7b) return "LBRACKET"; // [ {
  if (c === 0x5d || c === 0x7d) return "RBRACKET"; // ] }
  if (c === 0x2c) return "COMMA";
  if (c === 0x2e) return "DOT";
  if (c === 0x3b) return "SEMICOLON";
  if (c === 0x5c) return "MINUS"; // \
  if (c === 0x2a) return "STAR";
  if (c === 0x3d) return "EQ";
  return "IDENTIFIER";
}

// ─── Lexer ──────────────────────────────────────────────────────────────────

/** The position after the whitespace starting at i */
function skipSpaces(s: string, i: number): number {
  //@ verify
  //@ requires 0 <= i && i <= s.length
  //@ ensures i <= \result && \result <= s.length
  let j = i;
  while (j < s.length && isSpace(s.charCodeAt(j))) {
    //@ invariant i <= j && j <= s.length
    //@ decreases s.length - j
    j = j + 1;
  }
  return j;
}

/** Whether `kw` (lower-case ASCII) is written at i, ignoring ASCII case */
function keywordAt(s: string, i: number, kw: string): boolean {
  //@ verify
  //@ requires 0 <= i && i <= s.length
  if (i + kw.length > s.length) return false;
  return equalsKeyword(s.slice(i, i + kw.length), kw);
}

/** Tokenize normalised input. */
export function lexNormalized(s: string): LexResult {
  //@ verify
  //@ ensures \result.tag === "ok" ==> \result.source === s
  //@ ensures \result.tag === "ok" ==> forall(k: nat, k < \result.tokens.length ==> 0 <= \result.tokens[k].pos && \result.tokens[k].pos < \result.tokens[k].end && \result.tokens[k].end <= s.length)
  //@ ensures \result.tag === "ok" ==> forall(k: nat, k + 1 < \result.tokens.length ==> \result.tokens[k].end <= \result.tokens[k + 1].pos)
  //@ ensures \result.tag === "err" ==> 0 <= \result.pos && \result.pos <= s.length
  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    //@ invariant 0 <= i && i <= s.length
    //@ invariant forall(k: nat, k < tokens.length ==> 0 <= tokens[k].pos && tokens[k].pos < tokens[k].end && tokens[k].end <= i)
    //@ invariant forall(k: nat, k + 1 < tokens.length ==> tokens[k].end <= tokens[k + 1].pos)
    //@ decreases s.length - i
    const c = s.charCodeAt(i);
    const pos = i;

    // Comment: -- to the end of the line
    if (c === 0x2d && i + 1 < s.length && s.charCodeAt(i + 1) === 0x2d) {
      while (i < s.length && s.charCodeAt(i) !== 0x0a) {
        //@ invariant pos <= i && i <= s.length
        //@ decreases s.length - i
        i = i + 1;
      }
      continue;
    }
    if (isSpace(c)) {
      i = i + 1;
      continue;
    }
    // LaTeX decoration: σ_{…} reads as σ{…}
    if (c === 0x5f) {
      i = i + 1;
      continue;
    }

    // |X| and |><| (natural join)
    if (c === 0x7c) {
      if (i + 2 < s.length && (s.charCodeAt(i + 1) === 0x58 || s.charCodeAt(i + 1) === 0x78) && s.charCodeAt(i + 2) === 0x7c) {
        tokens.push({ kind: "JOIN", text: "|X|", pos: pos, end: i + 3 });
        i = i + 3;
        continue;
      }
      if (i + 3 < s.length && s.charCodeAt(i + 1) === 0x3e && s.charCodeAt(i + 2) === 0x3c && s.charCodeAt(i + 3) === 0x7c) {
        tokens.push({ kind: "JOIN", text: "|><|", pos: pos, end: i + 4 });
        i = i + 4;
        continue;
      }
      return { tag: "err", message: "Unexpected character '|'", pos: pos };
    }

    // Two-character operators: -> <- <> != <= >=
    if (i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      let two: TokKind = "IDENTIFIER";
      if (c === 0x2d && d === 0x3e) two = "ARROW";
      else if (c === 0x3c && d === 0x2d) two = "ASSIGN";
      else if (c === 0x3c && d === 0x3e) two = "NEQ";
      else if (c === 0x21 && d === 0x3d) two = "NEQ";
      else if (c === 0x3c && d === 0x3d) two = "LTE";
      else if (c === 0x3e && d === 0x3d) two = "GTE";
      if (two !== "IDENTIFIER") {
        tokens.push({ kind: two, text: s.slice(i, i + 2), pos: pos, end: i + 2 });
        i = i + 2;
        continue;
      }
    }
    if (c === 0x3c || c === 0x3e || c === 0x2d) {
      const kind: TokKind = c === 0x3c ? "LT" : c === 0x3e ? "GT" : "MINUS";
      tokens.push({ kind: kind, text: s.slice(i, i + 1), pos: pos, end: i + 1 });
      i = i + 1;
      continue;
    }

    // One-character symbols and Unicode operators
    const sym = symbolKind(c);
    if (sym !== "IDENTIFIER") {
      tokens.push({ kind: sym, text: s.slice(i, i + 1), pos: pos, end: i + 1 });
      i = i + 1;
      continue;
    }

    // String literal '…', where \ escapes the next character
    if (c === 0x27) {
      let text = "";
      let j = i + 1;
      while (j < s.length && s.charCodeAt(j) !== 0x27) {
        //@ invariant i < j && j <= s.length
        //@ decreases s.length - j
        if (s.charCodeAt(j) === 0x5c && j + 1 < s.length) {
          text = text + s.slice(j + 1, j + 2);
          j = j + 2;
        } else {
          text = text + s.slice(j, j + 1);
          j = j + 1;
        }
      }
      if (j >= s.length) return { tag: "err", message: "Unterminated string literal", pos: pos };
      tokens.push({ kind: "STRING", text: text, pos: pos, end: j + 1 });
      i = j + 1;
      continue;
    }

    // Number: digits, with . among them
    if (isDigit(c)) {
      let j = i;
      while (j < s.length && (isDigit(s.charCodeAt(j)) || s.charCodeAt(j) === 0x2e)) {
        //@ invariant i <= j && j <= s.length
        //@ decreases s.length - j
        j = j + 1;
      }
      tokens.push({ kind: "NUMBER", text: s.slice(i, j), pos: pos, end: j });
      i = j;
      continue;
    }

    // Identifier or keyword
    if (isIdentStart(c)) {
      let j = i;
      while (j < s.length && isIdentChar(s.charCodeAt(j))) {
        //@ invariant i <= j && j <= s.length
        //@ decreases s.length - j
        j = j + 1;
      }
      // Trailing _ before [ or { is LaTeX decoration: sigma_{…}
      let k = j;
      while (k > i + 1 && s.charCodeAt(k - 1) === 0x5f) {
        //@ invariant i + 1 <= k && k <= j
        //@ decreases k
        k = k - 1;
      }
      const after = skipSpaces(s, j);
      const bare = keywordKind(s.slice(i, k));
      if (k < j && bare !== "IDENTIFIER" && after < s.length &&
        (s.charCodeAt(after) === 0x5b || s.charCodeAt(after) === 0x7b)) {
        tokens.push({ kind: bare, text: s.slice(i, k), pos: pos, end: j });
        i = j;
        continue;
      }
      const word = s.slice(i, j);
      // NATURAL JOIN, as in SQL
      if (equalsKeyword(word, "natural") && after > j && after + 4 <= s.length && keywordAt(s, after, "join") &&
        (after + 4 >= s.length || !isIdentChar(s.charCodeAt(after + 4)))) {
        tokens.push({ kind: "JOIN", text: s.slice(i, after + 4), pos: pos, end: after + 4 });
        i = after + 4;
        continue;
      }
      tokens.push({ kind: keywordKind(word), text: word, pos: pos, end: j });
      i = j;
      continue;
    }

    return { tag: "err", message: "Unexpected character '" + s.slice(i, i + 1) + "'", pos: pos };
  }
  return { tag: "ok", tokens: tokens, source: s };
}

/** Normalise and tokenize RA input. */
export function lex(input: string): LexResult {
  //@ verify
  return lexNormalized(normalize(input));
}
