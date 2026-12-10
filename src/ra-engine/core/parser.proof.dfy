// Proof that the parser (parser.ts) meets the grammar (parser.spec.dfy).
// Verified together with parser.dfy (lemmascript.json: proof-files).

// ─── Programs: the assignments read so far ──────────────────────────────────

/**
 * The assignments asg, read from position s, each followed by its ";"s, end at p.
 * Every assignment starts on a token that is not ";".
 */
ghost predicate Chain(t: seq<Token>, s: int, asg: seq<Assignment>, p: int)
  decreases |asg|
{
  (|asg| == 0 && p == s) ||
  (|asg| > 0 && (exists q, j :: s <= q < j <= p && Chain(t, s, asg[..|asg| - 1], q) && q < |t| && !K(t, q, TokKind.SEMICOLON) &&
                   GAssignment(t, q, j, asg[|asg| - 1]) && GSemis(t, j, p)))
}

lemma {:fuel GAssignment, 0, 0} {:fuel GExpr, 0, 0} {:fuel GStatements, 0, 0} ChainStatements(t: seq<Token>, s: int, asg: seq<Assignment>, p: int, rest: seq<Assignment>, res: RANode)
  requires Chain(t, s, asg, p) && p < |t| && !K(t, p, TokKind.SEMICOLON) && GStatements(t, p, rest, res)
  requires |asg| > 0 && !K(t, p - 1, TokKind.SEMICOLON) ==> !K(t, p, TokKind.GAMMA) && !K(t, p, TokKind.LPAREN)
  ensures GStatements(t, s, asg + rest, res)
  decreases |asg|
{
  if |asg| > 0 {
    var q, j :| s <= q < j <= p && Chain(t, s, asg[..|asg| - 1], q) && q < |t| && !K(t, q, TokKind.SEMICOLON) &&
      GAssignment(t, q, j, asg[|asg| - 1]) && GSemis(t, j, p);
    var rest' := [asg[|asg| - 1]] + rest;
    assert rest'[1..] == rest && rest'[0] == asg[|asg| - 1];
    AssignmentStart(t, q, j, asg[|asg| - 1]);
    StatementsCons(t, q, j, p, asg[|asg| - 1], rest, res);
    assert rest' == [asg[|asg| - 1]] + rest;
    ChainStatements(t, s, asg[..|asg| - 1], q, rest', res);
    assert asg[..|asg| - 1] + rest' == asg + rest;
  } else {
    assert asg + rest == rest;
  }
}

/** One more statement in front: an assignment, its ";"s, then the rest */
lemma {:fuel GAssignment, 0, 0} {:fuel GExpr, 0, 0} StatementsCons(t: seq<Token>, q: int, j: int, p: int, a: Assignment, rest: seq<Assignment>, res: RANode)
  requires q < j <= p < |t| && GAssignment(t, q, j, a) && GSemis(t, j, p) && !K(t, p, TokKind.SEMICOLON)
  requires !K(t, p - 1, TokKind.SEMICOLON) ==> !K(t, p, TokKind.GAMMA) && !K(t, p, TokKind.LPAREN)
  requires GStatements(t, p, rest, res)
  ensures GStatements(t, q, [a] + rest, res)
{
  var l := [a] + rest;
  assert l[0] == a && l[1..] == rest;
  assert q < j <= p <= |t| && GAssignment(t, q, j, l[0]) && GSemis(t, j, p) &&
         p < |t| && !K(t, p, TokKind.SEMICOLON) && (!K(t, p - 1, TokKind.SEMICOLON) ==> !K(t, p, TokKind.GAMMA) && !K(t, p, TokKind.LPAREN)) &&
         GStatements(t, p, l[1..], res);
}

lemma AssignmentStart(t: seq<Token>, i: int, j: int, a: Assignment)
  requires GAssignment(t, i, j, a)
  ensures K(t, i, TokKind.IDENTIFIER)
{
}

lemma ChainEnd(t: seq<Token>, s: int, asg: seq<Assignment>)
  requires Chain(t, s, asg, |t|) && |asg| > 0
  ensures GStatements(t, s, asg, RANode.table(asg[|asg| - 1].name))
  ensures s < |t| && !K(t, s, TokKind.SEMICOLON)
{
  var q, j :| s <= q < j <= |t| && Chain(t, s, asg[..|asg| - 1], q) && q < |t| && !K(t, q, TokKind.SEMICOLON) &&
    GAssignment(t, q, j, asg[|asg| - 1]) && GSemis(t, j, |t|);
  var last := [asg[|asg| - 1]];
  assert GStatements(t, q, last, RANode.table(asg[|asg| - 1].name));
  ChainStatements(t, s, asg[..|asg| - 1], q, last, RANode.table(asg[|asg| - 1].name));
  assert asg[..|asg| - 1] + last == asg;
  ChainStart(t, s, asg, |t|);
}

lemma ChainStart(t: seq<Token>, s: int, asg: seq<Assignment>, p: int)
  requires Chain(t, s, asg, p) && |asg| > 0
  ensures s < |t| && !K(t, s, TokKind.SEMICOLON)
  decreases |asg|
{
  var q, j :| s <= q < j <= p && Chain(t, s, asg[..|asg| - 1], q) && q < |t| && !K(t, q, TokKind.SEMICOLON) &&
    GAssignment(t, q, j, asg[|asg| - 1]) && GSemis(t, j, p);
  if |asg| > 1 { ChainStart(t, s, asg[..|asg| - 1], q); }
}

// ─── Name lists ─────────────────────────────────────────────────────────────

/** A list of names alternates identifiers and commas, so its length fixes its end */
lemma NamesShape(t: seq<Token>, a: int, e: int, ns: seq<string>)
  requires GNames(t, a, e, ns)
  ensures |ns| >= 1 && e == a + 2 * |ns| - 1
  ensures forall m :: 0 <= m < |ns| ==> K(t, a + 2 * m, TokKind.IDENTIFIER) && ns[m] == W(t, a + 2 * m)
  ensures forall m :: 0 <= m < |ns| - 1 ==> K(t, a + 2 * m + 1, TokKind.COMMA)
  decreases e - a
{
  if |ns| > 1 {
    NamesShape(t, a, e - 2, ns[..|ns| - 1]);
    forall m | 0 <= m < |ns| ensures K(t, a + 2 * m, TokKind.IDENTIFIER) && ns[m] == W(t, a + 2 * m) {
      if m < |ns| - 1 { assert ns[m] == ns[..|ns| - 1][m]; }
    }
  }
}
