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

lemma ChainStatements(t: seq<Token>, s: int, asg: seq<Assignment>, p: int, rest: seq<Assignment>, res: RANode)
  requires Chain(t, s, asg, p) && p < |t| && !K(t, p, TokKind.SEMICOLON) && GStatements(t, p, rest, res)
  requires |asg| > 0 && !K(t, p - 1, TokKind.SEMICOLON) ==> !K(t, p, TokKind.GAMMA)
  ensures GStatements(t, s, asg + rest, res)
  decreases |asg|
{
  if |asg| > 0 {
    var q, j :| s <= q < j <= p && Chain(t, s, asg[..|asg| - 1], q) && q < |t| && !K(t, q, TokKind.SEMICOLON) &&
      GAssignment(t, q, j, asg[|asg| - 1]) && GSemis(t, j, p);
    var rest' := [asg[|asg| - 1]] + rest;
    assert rest'[1..] == rest && rest'[0] == asg[|asg| - 1];
    assert K(t, q, TokKind.IDENTIFIER);
    assert q < j <= p <= |t| && GAssignment(t, q, j, rest'[0]) && GSemis(t, j, p) &&
           p < |t| && !K(t, p, TokKind.SEMICOLON) && (!K(t, p - 1, TokKind.SEMICOLON) ==> !K(t, p, TokKind.GAMMA)) &&
           GStatements(t, p, rest'[1..], res);
    assert GStatements(t, q, rest', res);
    ChainStatements(t, s, asg[..|asg| - 1], q, rest', res);
    assert asg[..|asg| - 1] + rest' == asg + rest;
  } else {
    assert asg + rest == rest;
  }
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
