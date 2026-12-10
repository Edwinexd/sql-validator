// Relational Algebra engine for sql-validator: the lexer's specification.
// Copyright (C) 2026 Edwin Sundberg
// SPDX-License-Identifier: GPL-3.0-or-later
//
// How normalised input splits into tokens, stated independently of the
// lexer's loops: Lexes(s, i, toks) says the text from i splits into skipped
// text (spaces, comments) and the tokens toks, in order. Every token class is
// described by what it matches (a maximal run of digits, a quoted string with
// \ escapes, …); the classes start with different characters, so there is at
// most one way to split (LexDeterministic). The character tables (isSpace,
// isDigit, isIdentStart, isIdentChar, symbolKind, canonicalChar) are part of
// the definition, as terminals are part of a grammar.

/** The character code at i */
ghost predicate At(s: string, i: int, c: int) { 0 <= i < |s| && s[i] as int == c }

ghost predicate IsDigitOrDot(s: string, k: int) { 0 <= k < |s| && (isDigit(s[k] as int) || s[k] as int == 46) }
ghost predicate IsIdentCharAt(s: string, k: int) { 0 <= k < |s| && isIdentChar(s[k] as int) }
ghost predicate IsSpaceAt(s: string, k: int) { 0 <= k < |s| && isSpace(s[k] as int) }

/** "--" starts a comment, which runs to the end of the line (the line break is then a space) */
ghost predicate CommentStart(s: string, i: int) { At(s, i, 45) && At(s, i + 1, 45) }

/** Skipped text from i to j: a comment, a space, or "_" (LaTeX decoration, as in σ_{…}) */
ghost predicate Skip(s: string, i: int, j: int)
{
  0 <= i < |s| &&
  ((CommentStart(s, i) && i + 2 <= j <= |s| && (forall k :: i + 2 <= k < j ==> !At(s, k, 10)) && (j == |s| || At(s, j, 10))) ||
   (!CommentStart(s, i) && (isSpace(s[i] as int) || s[i] as int == 95) && j == i + 1))
}

// ─── Keywords ───────────────────────────────────────────────────────────────

ghost function Lower(c: int): int { if 65 <= c <= 90 then c + 32 else c }

/** s spells the lower-case ASCII word kw, ignoring ASCII case */
ghost predicate EqKw(s: string, kw: string)
{
  |s| == |kw| && forall k :: 0 <= k < |s| ==> Lower(s[k] as int) == kw[k] as int
}

/** The operator a word spells, or IDENTIFIER */
ghost function KwKind(w: string): TokKind
{
  if EqKw(w, "sigma") || EqKw(w, "select") then TokKind.SIGMA
  else if EqKw(w, "pi") || EqKw(w, "project") then TokKind.PI
  else if EqKw(w, "rho") || EqKw(w, "rename") then TokKind.RHO
  else if EqKw(w, "gamma") then TokKind.GAMMA
  else if EqKw(w, "tau") || EqKw(w, "sort") then TokKind.TAU
  else if EqKw(w, "delta") || EqKw(w, "distinct") then TokKind.DELTA
  else if EqKw(w, "cross") then TokKind.CROSS
  else if EqKw(w, "natjoin") then TokKind.NATJOIN
  else if EqKw(w, "join") then TokKind.JOIN
  else if EqKw(w, "union") then TokKind.UNION
  else if EqKw(w, "intersect") then TokKind.INTERSECT
  else if EqKw(w, "minus") || EqKw(w, "difference") then TokKind.MINUS
  else if EqKw(w, "divide") then TokKind.DIVIDE
  else if EqKw(w, "leftjoin") then TokKind.LEFTJOIN
  else if EqKw(w, "rightjoin") then TokKind.RIGHTJOIN
  else if EqKw(w, "fulljoin") then TokKind.FULLJOIN
  else if EqKw(w, "leftsemijoin") then TokKind.LEFTSEMIJOIN
  else if EqKw(w, "rightsemijoin") then TokKind.RIGHTSEMIJOIN
  else if EqKw(w, "antijoin") then TokKind.ANTIJOIN
  else if EqKw(w, "and") then TokKind.AND
  else if EqKw(w, "or") then TokKind.OR
  else if EqKw(w, "not") then TokKind.NOT
  else if EqKw(w, "as") then TokKind.AS
  else if EqKw(w, "asc") then TokKind.ASC
  else if EqKw(w, "desc") then TokKind.DESC
  else TokKind.IDENTIFIER
}

// ─── Token classes ──────────────────────────────────────────────────────────

/** "|X|" and "|><|": natural join */
ghost predicate PipeJoin(s: string, i: int, t: Token)
{
  At(s, i, 124) &&
  (((At(s, i + 1, 88) || At(s, i + 1, 120)) && At(s, i + 2, 124) && t == Token(TokKind.JOIN, "|X|", i, i + 3)) ||
   (At(s, i + 1, 62) && At(s, i + 2, 60) && At(s, i + 3, 124) && t == Token(TokKind.JOIN, "|><|", i, i + 4)))
}

/** The two-character operators: -> <- <> != <= >= */
ghost function TwoKind(c: int, d: int): TokKind
{
  if c == 45 && d == 62 then TokKind.ARROW
  else if c == 60 && d == 45 then TokKind.ASSIGN
  else if c == 60 && d == 62 then TokKind.NEQ
  else if c == 33 && d == 61 then TokKind.NEQ
  else if c == 60 && d == 61 then TokKind.LTE
  else if c == 62 && d == 61 then TokKind.GTE
  else TokKind.IDENTIFIER
}

ghost predicate TwoAt(s: string, i: int) { 0 <= i && i + 1 < |s| && TwoKind(s[i] as int, s[i + 1] as int) != TokKind.IDENTIFIER }

ghost predicate TwoChar(s: string, i: int, t: Token)
{
  TwoAt(s, i) && t == Token(TwoKind(s[i] as int, s[i + 1] as int), s[i..i + 2], i, i + 2)
}

/** "<", ">" and "-" when no longer operator or comment starts there */
ghost predicate OneOp(s: string, i: int, t: Token)
{
  0 <= i < |s| && (s[i] as int == 60 || s[i] as int == 62 || s[i] as int == 45) && !TwoAt(s, i) && !CommentStart(s, i) &&
  t == Token(if s[i] as int == 60 then TokKind.LT else if s[i] as int == 62 then TokKind.GT else TokKind.MINUS, s[i..i + 1], i, i + 1)
}

/** One-character symbols and the Unicode operators */
ghost predicate Symbol(s: string, i: int, t: Token)
{
  0 <= i < |s| && symbolKind(s[i] as int) != TokKind.IDENTIFIER &&
  t == Token(symbolKind(s[i] as int), s[i..i + 1], i, i + 1)
}

/** A string literal's characters from a to e, where \ escapes the next character; text is the content */
ghost predicate StrBody(s: string, a: int, e: int, text: string)
  decreases e - a
{
  0 <= a <= e <= |s| &&
  ((a == e && text == "") ||
   (a < e && !At(s, a, 39) && |text| > 0 &&
    ((At(s, a, 92) && a + 1 < |s| && a + 2 <= e && text[0] == s[a + 1] && StrBody(s, a + 2, e, text[1..])) ||
     (!(At(s, a, 92) && a + 1 < |s|) && text[0] == s[a] && StrBody(s, a + 1, e, text[1..])))))
}

ghost predicate StringLit(s: string, i: int, t: Token)
{
  At(s, i, 39) && t.kind == TokKind.STRING && t.pos == i && i + 2 <= t.end <= |s| &&
  StrBody(s, i + 1, t.end - 1, t.text) && At(s, t.end - 1, 39)
}

/** A number: a digit, then digits and dots, as many as there are */
ghost predicate Number(s: string, i: int, t: Token)
{
  0 <= i < |s| && isDigit(s[i] as int) && t.kind == TokKind.NUMBER && t.pos == i && i < t.end <= |s| &&
  (forall k :: i <= k < t.end ==> IsDigitOrDot(s, k)) && !IsDigitOrDot(s, t.end) && t.text == s[i..t.end]
}

/** The end of the identifier characters from i: the run is maximal */
ghost predicate IdentRun(s: string, i: int, j: int)
{
  i < j <= |s| && (forall k :: i <= k < j ==> IsIdentCharAt(s, k)) && !IsIdentCharAt(s, j)
}

/** The first position from j that is not a space */
ghost predicate SpacesTo(s: string, j: int, a: int)
{
  j <= a <= |s| && (forall k :: j <= k < a ==> IsSpaceAt(s, k)) && !IsSpaceAt(s, a)
}

/** The word from i to j without its trailing "_"s (keeping at least one character) */
ghost function Trim(s: string, i: int, j: int): int
  requires 0 <= i < j <= |s|
  ensures i < Trim(s, i, j) <= j
  decreases j
{
  if j > i + 1 && s[j - 1] as int == 95 then Trim(s, i, j - 1) else j
}

/**
 * An identifier or keyword from i to the end j of its identifier characters;
 * a is the first non-space after it. A keyword followed by "_" and then "["
 * or "{" is the operator (σ_{…} in LaTeX). "natural join" is one token, JOIN.
 */
ghost predicate WordBody(s: string, i: int, j: int, a: int, t: Token)
  requires 0 <= i < j <= a <= |s|
{
  var k := Trim(s, i, j);
  var word := s[i..j];
  if k < j && KwKind(s[i..k]) != TokKind.IDENTIFIER && a < |s| && (s[a] as int == 91 || s[a] as int == 123) then
    t == Token(KwKind(s[i..k]), s[i..k], i, j)
  else if EqKw(word, "natural") && a > j && a + 4 <= |s| && EqKw(s[a..a + 4], "join") && !IsIdentCharAt(s, a + 4) then
    t == Token(TokKind.JOIN, s[i..a + 4], i, a + 4)
  else
    t == Token(KwKind(word), word, i, j)
}

ghost predicate Word(s: string, i: int, t: Token)
{
  0 <= i < |s| && isIdentStart(s[i] as int) && s[i] as int != 95 &&
  exists j, a :: IdentRun(s, i, j) && SpacesTo(s, j, a) && WordBody(s, i, j, a, t)
}

/** The token starting at i */
ghost predicate TokAt(s: string, i: int, t: Token)
{
  PipeJoin(s, i, t) || TwoChar(s, i, t) || OneOp(s, i, t) || Symbol(s, i, t) ||
  StringLit(s, i, t) || Number(s, i, t) || Word(s, i, t)
}

/** The text from i splits into skipped text and the tokens toks */
ghost predicate Lexes(s: string, i: int, toks: seq<Token>)
  decreases |s| - i
{
  0 <= i <= |s| &&
  ((i == |s| && toks == []) ||
   (i < |s| && exists j :: i < j <= |s| && Skip(s, i, j) && Lexes(s, j, toks)) ||
   (i < |s| && |toks| > 0 && TokAt(s, i, toks[0]) && toks[0].pos == i && i < toks[0].end <= |s| && Lexes(s, toks[0].end, toks[1..])))
}

// ─── Normalisation ──────────────────────────────────────────────────────────

/** Pasted text, normalised: zero-width characters dropped, look-alikes mapped */
ghost function Norm(input: string): string
{
  if |input| == 0 then ""
  else (if isZeroWidth(input[0] as int) then "" else [canonicalChar(input[0] as int) as char]) + Norm(input[1..])
}
