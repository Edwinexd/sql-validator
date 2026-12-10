// Relational Algebra engine for sql-validator: the lexer's proof.
// Copyright (C) 2026 Edwin Sundberg
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The specification lexer.spec.dfy splits text in at most one way
// (SkipUnique, TokUnique, SkipNotTok). With the lexer's steps proven to be
// steps of the specification (the proof lines in lexer.dfy), this makes the
// lexer complete: a text that splits is split exactly that way.

// ─── Characters: the token classes start with different characters ─────────

lemma SymbolChar(c: int)
  requires symbolKind(c) != TokKind.IDENTIFIER
  ensures !isSpace(c) && !isDigit(c) && !isIdentStart(c)
  ensures c != 124 && c != 45 && c != 60 && c != 33 && c != 62 && c != 39 && c != 95
{
}

lemma TwoKindChar(c: int, d: int)
  requires TwoKind(c, d) != TokKind.IDENTIFIER
  ensures c == 45 || c == 60 || c == 33 || c == 62
{
}

/** What each class starts with */
lemma TokFirst(s: string, i: int, t: Token)
  requires TokAt(s, i, t)
  ensures 0 <= i < |s|
  ensures PipeJoin(s, i, t) ==> s[i] as int == 124
  ensures TwoChar(s, i, t) ==> s[i] as int in {45, 60, 33, 62}
  ensures OneOp(s, i, t) ==> s[i] as int in {45, 60, 62}
  ensures StringLit(s, i, t) ==> s[i] as int == 39
  ensures Number(s, i, t) ==> isDigit(s[i] as int)
  ensures Word(s, i, t) ==> isIdentStart(s[i] as int) && s[i] as int != 95
{
  if TwoChar(s, i, t) { TwoKindChar(s[i] as int, s[i + 1] as int); }
}

lemma CharClasses(c: int)
  ensures isDigit(c) ==> !isIdentStart(c) && !isSpace(c) && c != 39 && c != 124 && c != 45 && c != 60 && c != 33 && c != 62 && c != 95
  ensures isIdentStart(c) ==> !isSpace(c) && c != 39 && c != 124 && c != 45 && c != 60 && c != 33 && c != 62
  ensures isSpace(c) ==> c != 39 && c != 124 && c != 45 && c != 60 && c != 33 && c != 62 && c != 95
{
}

// ─── At most one split ──────────────────────────────────────────────────────

lemma SkipUnique(s: string, i: int, j: int, j': int)
  requires Skip(s, i, j) && Skip(s, i, j')
  ensures j == j'
{
  if CommentStart(s, i) {
    if j < j' { assert !At(s, j, 10); }
    if j' < j { assert !At(s, j', 10); }
  }
}

lemma SkipNotTok(s: string, i: int, j: int, t: Token)
  requires Skip(s, i, j)
  ensures !TokAt(s, i, t)
{
  if TokAt(s, i, t) {
    TokFirst(s, i, t);
    CharClasses(s[i] as int);
    if Symbol(s, i, t) { SymbolChar(s[i] as int); }
    if TwoChar(s, i, t) { TwoKindChar(s[i] as int, s[i + 1] as int); }
  }
}

lemma StrBodyUnique(s: string, a: int, e: int, T: string, e': int, T': string)
  requires StrBody(s, a, e, T) && At(s, e, 39) && StrBody(s, a, e', T') && At(s, e', 39)
  ensures e == e' && T == T'
  decreases e - a
{
  if a == e || a == e' {
  } else if At(s, a, 92) && a + 1 < |s| {
    StrBodyUnique(s, a + 2, e, T[1..], e', T'[1..]);
    assert T == [T[0]] + T[1..] && T' == [T'[0]] + T'[1..];
  } else {
    StrBodyUnique(s, a + 1, e, T[1..], e', T'[1..]);
    assert T == [T[0]] + T[1..] && T' == [T'[0]] + T'[1..];
  }
}

lemma RunUnique(s: string, i: int, j: int, j': int)
  requires IdentRun(s, i, j) && IdentRun(s, i, j')
  ensures j == j'
{
  if j < j' { assert IsIdentCharAt(s, j); }
  if j' < j { assert IsIdentCharAt(s, j'); }
}

lemma SpacesUnique(s: string, j: int, a: int, a': int)
  requires SpacesTo(s, j, a) && SpacesTo(s, j, a')
  ensures a == a'
{
  if a < a' { assert IsSpaceAt(s, a); }
  if a' < a { assert IsSpaceAt(s, a'); }
}

lemma NumberUnique(s: string, i: int, t: Token, t': Token)
  requires Number(s, i, t) && Number(s, i, t')
  ensures t == t'
{
  if t.end < t'.end { assert IsDigitOrDot(s, t.end); }
  if t'.end < t.end { assert IsDigitOrDot(s, t'.end); }
}

lemma TokUnique(s: string, i: int, t: Token, t': Token)
  requires TokAt(s, i, t) && TokAt(s, i, t')
  ensures t == t'
{
  TokFirst(s, i, t);
  TokFirst(s, i, t');
  CharClasses(s[i] as int);
  if Symbol(s, i, t) || Symbol(s, i, t') { SymbolChar(s[i] as int); }
  if StringLit(s, i, t) && StringLit(s, i, t') {
    StrBodyUnique(s, i + 1, t.end - 1, t.text, t'.end - 1, t'.text);
  }
  if Number(s, i, t) && Number(s, i, t') { NumberUnique(s, i, t, t'); }
  if Word(s, i, t) && Word(s, i, t') {
    var j, a :| IdentRun(s, i, j) && SpacesTo(s, j, a) && WordBody(s, i, j, a, t);
    var j', a' :| IdentRun(s, i, j') && SpacesTo(s, j', a') && WordBody(s, i, j', a', t');
    RunUnique(s, i, j, j');
    SpacesUnique(s, j, a, a');
  }
}

// ─── Steps of a split ───────────────────────────────────────────────────────

lemma SkipStep(s: string, i: int, j: int, rest: seq<Token>)
  requires Lexes(s, i, rest) && i < |s| && Skip(s, i, j)
  ensures i < j <= |s| && Lexes(s, j, rest)
{
  if CommentStart(s, i) { } else { }
  if exists j' :: i < j' <= |s| && Skip(s, i, j') && Lexes(s, j', rest) {
    var j' :| i < j' <= |s| && Skip(s, i, j') && Lexes(s, j', rest);
    SkipUnique(s, i, j, j');
  } else {
    SkipNotTok(s, i, j, rest[0]);
  }
}

lemma TokStep(s: string, i: int, t: Token, rest: seq<Token>)
  requires Lexes(s, i, rest) && i < |s| && TokAt(s, i, t)
  ensures |rest| > 0 && rest[0] == t && Lexes(s, t.end, rest[1..])
{
  if exists j' :: i < j' <= |s| && Skip(s, i, j') && Lexes(s, j', rest) {
    var j' :| i < j' <= |s| && Skip(s, i, j') && Lexes(s, j', rest);
    SkipNotTok(s, i, j', t);
  } else {
    TokUnique(s, i, t, rest[0]);
  }
}

/** Splits compose: skipping, or reading a token, in front of a split */
lemma SkipBack(s: string, i: int, j: int, rest: seq<Token>)
  requires i < j <= |s| && Skip(s, i, j) && Lexes(s, j, rest)
  ensures Lexes(s, i, rest)
{
}

lemma TokBack(s: string, i: int, t: Token, rest: seq<Token>)
  requires 0 <= i < |s| && TokAt(s, i, t) && t.pos == i && i < t.end <= |s| && Lexes(s, t.end, rest)
  ensures Lexes(s, i, [t] + rest)
{
  assert ([t] + rest)[0] == t && ([t] + rest)[1..] == rest;
}

lemma LexesEnd(s: string)
  ensures Lexes(s, |s|, [])
{
}

/** No split where no move is possible */
lemma NoMove(s: string, i: int, rest: seq<Token>)
  requires Lexes(s, i, rest) && i < |s|
  requires forall j :: !Skip(s, i, j)
  requires forall t :: !TokAt(s, i, t)
  ensures false
{
  if exists j' :: i < j' <= |s| && Skip(s, i, j') && Lexes(s, j', rest) {
  } else {
    assert TokAt(s, i, rest[0]);
  }
}

// ─── The lexer's loop ───────────────────────────────────────────────────────

/** The lexer at i, having read tokens: both directions of "splits exactly as the lexer reads" */
ghost predicate LexInv(s: string, i: int, tokens: seq<Token>)
{
  0 <= i <= |s| &&
  (forall rest :: Lexes(s, i, rest) ==> Lexes(s, 0, tokens + rest)) &&
  (forall toks :: Lexes(s, 0, toks) ==> |tokens| <= |toks| && toks[..|tokens|] == tokens && Lexes(s, i, toks[|tokens|..]))
}

lemma LexInvStart(s: string)
  ensures LexInv(s, 0, [])
{
  forall rest | Lexes(s, 0, rest) ensures Lexes(s, 0, [] + rest) { assert [] + rest == rest; }
  forall toks | Lexes(s, 0, toks) ensures Lexes(s, 0, toks[0..]) { assert toks[0..] == toks; }
}

lemma AfterSkip(s: string, i0: int, i: int, tokens: seq<Token>)
  requires LexInv(s, i0, tokens) && i0 < i <= |s| && Skip(s, i0, i)
  ensures LexInv(s, i, tokens)
{
  forall rest | Lexes(s, i, rest) ensures Lexes(s, 0, tokens + rest) { SkipBack(s, i0, i, rest); }
  forall toks | Lexes(s, 0, toks) ensures Lexes(s, i, toks[|tokens|..]) { SkipStep(s, i0, i, toks[|tokens|..]); }
}

lemma AfterTok(s: string, i0: int, tokens0: seq<Token>, t: Token)
  requires LexInv(s, i0, tokens0) && i0 < |s| && TokAt(s, i0, t) && t.pos == i0 && i0 < t.end <= |s|
  ensures LexInv(s, t.end, tokens0 + [t])
{
  var tokens := tokens0 + [t];
  forall rest | Lexes(s, t.end, rest) ensures Lexes(s, 0, tokens + rest) {
    TokBack(s, i0, t, rest);
    assert tokens0 + ([t] + rest) == tokens + rest;
  }
  forall toks | Lexes(s, 0, toks) ensures |tokens| <= |toks| && toks[..|tokens|] == tokens && Lexes(s, t.end, toks[|tokens|..]) {
    var rest := toks[|tokens0|..];
    TokStep(s, i0, t, rest);
    assert toks[..|tokens|] == toks[..|tokens0|] + [rest[0]];
    assert toks[|tokens|..] == rest[1..];
  }
}

/** Where the lexer reports an error, no split exists */
lemma NoSplit(s: string, i0: int, tokens: seq<Token>)
  requires LexInv(s, i0, tokens) && i0 < |s|
  requires forall j :: !Skip(s, i0, j)
  requires forall t :: !TokAt(s, i0, t)
  ensures forall toks :: !Lexes(s, 0, toks)
{
  forall toks | Lexes(s, 0, toks) ensures false { NoMove(s, i0, toks[|tokens|..]); }
}

lemma LexFinish(s: string, tokens: seq<Token>)
  requires LexInv(s, |s|, tokens)
  ensures Lexes(s, 0, tokens)
  ensures forall toks :: Lexes(s, 0, toks) ==> toks == tokens
{
  LexesEnd(s);
  assert tokens + [] == tokens;
  forall toks | Lexes(s, 0, toks) ensures toks == tokens {
    assert toks[|tokens|..] == [];
    assert toks == toks[..|tokens|] + toks[|tokens|..];
  }
}

/** No move from a character no class starts with */
lemma NoMoveAt(s: string, i: int)
  requires 0 <= i < |s|
  requires !isSpace(s[i] as int) && s[i] as int != 95 && !CommentStart(s, i) && s[i] as int != 124 && !TwoAt(s, i)
  requires s[i] as int != 60 && s[i] as int != 62 && s[i] as int != 45
  requires symbolKind(s[i] as int) == TokKind.IDENTIFIER && s[i] as int != 39 && !isDigit(s[i] as int) && !isIdentStart(s[i] as int)
  ensures forall j :: !Skip(s, i, j)
  ensures forall t :: !TokAt(s, i, t)
{
  forall t ensures !TokAt(s, i, t) { if TokAt(s, i, t) { TokFirst(s, i, t); } }
}

lemma NormSnoc(input: string, i: int)
  requires 0 <= i < |input|
  ensures Norm(input[..i + 1]) == Norm(input[..i]) + (if isZeroWidth(input[i] as int) then "" else [canonicalChar(input[i] as int) as char])
  decreases i
{
  if i > 0 {
    assert input[..i + 1][1..] == input[1..][..i];
    assert input[..i][1..] == input[1..][..i - 1];
    NormSnoc(input[1..], i - 1);
  }
}

/** The string loop at j, having read text: the string's body from a is text and then the body from j */
ghost predicate StrInv(s: string, a: int, j: int, text: string)
{
  (forall e, T :: StrBody(s, j, e, T) ==> StrBody(s, a, e, text + T)) &&
  (forall e, T {:trigger StrBody(s, a, e, T)} :: StrBody(s, a, e, T) && At(s, e, 39) ==> exists T2 :: StrBody(s, j, e, T2))
}

lemma StrInvStart(s: string, a: int)
  ensures StrInv(s, a, a, "")
{
  forall e, T | StrBody(s, a, e, T) ensures StrBody(s, a, e, "" + T) { assert "" + T == T; }
}

lemma StrInvStep(s: string, a: int, j: int, text: string, j2: int, c: char)
  requires StrInv(s, a, j, text) && 0 <= j < |s| && !At(s, j, 39)
  requires (At(s, j, 92) && j + 1 < |s| && j2 == j + 2 && c == s[j + 1]) || (!(At(s, j, 92) && j + 1 < |s|) && j2 == j + 1 && c == s[j])
  ensures StrInv(s, a, j2, text + [c])
{
  forall e, T | StrBody(s, j2, e, T) ensures StrBody(s, a, e, (text + [c]) + T) {
    assert ([c] + T)[0] == c && ([c] + T)[1..] == T;
    assert StrBody(s, j, e, [c] + T);
    assert (text + [c]) + T == text + ([c] + T);
  }
  forall e, T | StrBody(s, a, e, T) && At(s, e, 39) ensures exists T2 :: StrBody(s, j2, e, T2) {
    var T1 :| StrBody(s, j, e, T1);
    assert StrBody(s, j2, e, T1[1..]);
  }
}

/** The token Word gives, by the case the lexer takes */
lemma WordCases(s: string, i: int, j: int, a: int, k: int)
  requires 0 <= i < |s| && isIdentStart(s[i] as int) && s[i] as int != 95
  requires IdentRun(s, i, j) && SpacesTo(s, j, a) && k == Trim(s, i, j)
  ensures var latex := k < j && KwKind(s[i..k]) != TokKind.IDENTIFIER && a < |s| && (s[a] as int == 91 || s[a] as int == 123);
          var natural := EqKw(s[i..j], "natural") && a > j && a + 4 <= |s| && EqKw(s[a..a + 4], "join") && !IsIdentCharAt(s, a + 4);
          (latex ==> Word(s, i, Token(KwKind(s[i..k]), s[i..k], i, j))) &&
          (!latex && natural ==> Word(s, i, Token(TokKind.JOIN, s[i..a + 4], i, a + 4))) &&
          (!latex && !natural ==> Word(s, i, Token(KwKind(s[i..j]), s[i..j], i, j)))
{
  var latex := k < j && KwKind(s[i..k]) != TokKind.IDENTIFIER && a < |s| && (s[a] as int == 91 || s[a] as int == 123);
  var natural := EqKw(s[i..j], "natural") && a > j && a + 4 <= |s| && EqKw(s[a..a + 4], "join") && !IsIdentCharAt(s, a + 4);
  var t := if latex then Token(KwKind(s[i..k]), s[i..k], i, j)
           else if natural then Token(TokKind.JOIN, s[i..a + 4], i, a + 4)
           else Token(KwKind(s[i..j]), s[i..j], i, j);
  assert WordBody(s, i, j, a, t);
  WordFrom(s, i, j, a, t);
}

lemma WordFrom(s: string, i: int, j: int, a: int, t: Token)
  requires 0 <= i < |s| && isIdentStart(s[i] as int) && s[i] as int != 95
  requires IdentRun(s, i, j) && SpacesTo(s, j, a) && WordBody(s, i, j, a, t)
  ensures Word(s, i, t)
{
}
