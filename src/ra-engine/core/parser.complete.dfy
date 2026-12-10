// Completeness of the parser (parser.ts): whenever the tokens derive a program
// by the grammar (parser.spec.dfy), the parser returns exactly that program.
// Verified together with parser.dfy (lemmascript.json: proof-files).

// ─── Lists and chains, read from the front ──────────────────────────────────
//
// The grammar writes lists and left-associative chains from the back (the last
// element split off); the parser reads them from the front. Rest(p, j, acc, x)
// says: from p to j come more "tails", each turning the result so far (acc)
// into a longer one, ending with x.

ghost predicate Rest<T(!new)>(p: int, j: int, acc: T, x: T, tail: (int, int, T, T) -> bool)
  decreases j - p
{
  (p == j && x == acc) ||
  (exists e, acc' :: p < e <= j && tail(p, e, acc, acc') && Rest(e, j, acc', x, tail))
}

lemma RestNone<T(!new)>(j: int, acc: T, x: T, tail: (int, int, T, T) -> bool)
  requires Rest(j, j, acc, x, tail)
  ensures x == acc
{
}

/** One more tail at the end */
lemma RestSnoc<T(!new)>(p: int, k: int, j: int, acc: T, y: T, x: T, tail: (int, int, T, T) -> bool)
  requires Rest(p, k, acc, y, tail) && k < j && tail(k, j, y, x)
  ensures Rest(p, j, acc, x, tail)
  decreases k - p
{
  if p == k {
    assert Rest(j, j, x, x, tail);
  } else {
    var e, acc' :| p < e <= k && tail(p, e, acc, acc') && Rest(e, k, acc', y, tail);
    RestSnoc(e, k, j, acc', y, x, tail);
  }
}

// ─── Columns ────────────────────────────────────────────────────────────────

lemma ColumnRefComplete(t: seq<Token>, pos: int, end: int, j: int, c: ColumnRef)
  requires 0 <= pos <= |t| && GColumn(t, pos, j, c) && !K(t, j, TokKind.DOT)
  ensures parseColumnRef(t, pos, end) == ColRes.ok(c, j)
{
}

ghost function ColumnsTail(t: seq<Token>): (int, int, seq<ColumnRef>, seq<ColumnRef>) -> bool
{
  (p: int, e: int, acc: seq<ColumnRef>, acc': seq<ColumnRef>) =>
    K(t, p, TokKind.COMMA) && exists c :: GColumn(t, p + 1, e, c) && acc' == acc + [c]
}

lemma ColumnsSplit(t: seq<Token>, i: int, j: int, cs: seq<ColumnRef>)
  requires GColumns(t, i, j, cs)
  ensures |cs| >= 1
  ensures exists e :: i < e <= j && GColumn(t, i, e, cs[0]) && Rest(e, j, [cs[0]], cs, ColumnsTail(t))
  decreases j - i
{
  if |cs| == 1 {
    assert cs == [cs[0]];
    assert GColumn(t, i, j, cs[0]) && Rest(j, j, [cs[0]], cs, ColumnsTail(t));
  } else {
    var k :| i < k < j && GColumns(t, i, k, cs[..|cs| - 1]) && K(t, k, TokKind.COMMA) && GColumn(t, k + 1, j, cs[|cs| - 1]);
    ColumnsSplit(t, i, k, cs[..|cs| - 1]);
    var e :| i < e <= k && GColumn(t, i, e, cs[..|cs| - 1][0]) && Rest(e, k, [cs[..|cs| - 1][0]], cs[..|cs| - 1], ColumnsTail(t));
    assert cs[..|cs| - 1][0] == cs[0];
    assert cs == cs[..|cs| - 1] + [cs[|cs| - 1]];
    assert ColumnsTail(t)(k, j, cs[..|cs| - 1], cs);
    RestSnoc(e, k, j, [cs[0]], cs[..|cs| - 1], cs, ColumnsTail(t));
  }
}

/** A column (or a column list) ends where no "." (or ",") follows */
lemma ColumnEnd(t: seq<Token>, i: int, e: int, c: ColumnRef)
  requires GColumn(t, i, e, c)
  ensures i < e <= |t|
{
}

/** After a column of a list comes "," or the end of the list */
lemma ColumnsRestStart(t: seq<Token>, e: int, j: int, acc: seq<ColumnRef>, cs: seq<ColumnRef>)
  requires Rest(e, j, acc, cs, ColumnsTail(t)) && e < j
  ensures K(t, e, TokKind.COMMA)
{
}

/** The next column of a list: the parser's parseColumnRef reads it */
lemma ColumnsStep(t: seq<Token>, pos: int, p: int, end: int, cols: seq<ColumnRef>, j: int, cs: seq<ColumnRef>)
  requires 0 <= pos <= p <= |t| && !K(t, j, TokKind.COMMA) && !K(t, j, TokKind.DOT)
  requires (|cols| == 0 && p == pos && GColumns(t, pos, j, cs)) || (|cols| > 0 && p - 1 < j && Rest(p - 1, j, cols, cs, ColumnsTail(t)))
  ensures parseColumnRef(t, p, end).ok?
  ensures Rest(parseColumnRef(t, p, end).pos, j, cols + [parseColumnRef(t, p, end).col], cs, ColumnsTail(t))
{
  if |cols| == 0 {
    ColumnsSplit(t, pos, j, cs);
    var e :| pos < e <= j && GColumn(t, pos, e, cs[0]) && Rest(e, j, [cs[0]], cs, ColumnsTail(t));
    if e < j { ColumnsRestStart(t, e, j, [cs[0]], cs); }
    ColumnRefComplete(t, pos, end, e, cs[0]);
    assert cols + [cs[0]] == [cs[0]];
  } else {
    var e, acc' :| p - 1 < e <= j && ColumnsTail(t)(p - 1, e, cols, acc') && Rest(e, j, acc', cs, ColumnsTail(t));
    var c :| GColumn(t, p, e, c) && acc' == cols + [c];
    if e < j { ColumnsRestStart(t, e, j, acc', cs); }
    ColumnRefComplete(t, p, end, e, c);
  }
}

/** A list ends where no "," follows */
lemma ColumnsDone(t: seq<Token>, e: int, j: int, acc: seq<ColumnRef>, cs: seq<ColumnRef>)
  requires Rest(e, j, acc, cs, ColumnsTail(t)) && !K(t, e, TokKind.COMMA) && e <= j
  ensures e == j && cs == acc
{
  if e < j { ColumnsRestStart(t, e, j, acc, cs); }
  RestNone(j, acc, cs, ColumnsTail(t));
}

// ─── Separated lists ────────────────────────────────────────────────────────

/** One more element of a list: a separator, then an element */
ghost function ListTail<T(!new)>(t: seq<Token>, sep: TokKind, E: (int, int, T) -> bool): (int, int, seq<T>, seq<T>) -> bool
{
  (p: int, e: int, acc: seq<T>, acc': seq<T>) => K(t, p, sep) && exists x :: E(p + 1, e, x) && acc' == acc + [x]
}

lemma ListRestStart<T(!new)>(t: seq<Token>, sep: TokKind, E: (int, int, T) -> bool, e: int, j: int, acc: seq<T>, xs: seq<T>)
  requires Rest(e, j, acc, xs, ListTail(t, sep, E)) && e < j
  ensures K(t, e, sep)
{
}

lemma ListDone<T(!new)>(t: seq<Token>, sep: TokKind, E: (int, int, T) -> bool, e: int, j: int, acc: seq<T>, xs: seq<T>)
  requires Rest(e, j, acc, xs, ListTail(t, sep, E)) && !K(t, e, sep) && e <= j
  ensures e == j && xs == acc
{
  if e < j { ListRestStart(t, sep, E, e, j, acc, xs); }
  RestNone(j, acc, xs, ListTail(t, sep, E));
}

// ─── Values and conditions ──────────────────────────────────────────────────

/** What may follow a value: not "." (a.b) and not a "(" directly after it (a call) */
ghost predicate NotValueCont(t: seq<Token>, j: int) { !K(t, j, TokKind.DOT) && !CallParen(t, j) }

ghost function ValueElem(t: seq<Token>): (int, int, ValueExpr) -> bool { (a: int, b: int, v: ValueExpr) => GValue(t, a, b, v) }

ghost function ArgsTail(t: seq<Token>): (int, int, seq<ValueExpr>, seq<ValueExpr>) -> bool { ListTail(t, TokKind.COMMA, ValueElem(t)) }

lemma ArgsSplit(t: seq<Token>, i: int, j: int, args: seq<ValueExpr>)
  requires GArgs(t, i, j, args) && |args| > 0
  ensures exists e :: i < e <= j && GValue(t, i, e, args[0]) && Rest(e, j, [args[0]], args, ArgsTail(t))
  decreases j - i
{
  if |args| == 1 {
    assert args == [args[0]];
    assert Rest(j, j, [args[0]], args, ArgsTail(t));
  } else {
    var k :| i < k < j && GArgs(t, i, k, args[..|args| - 1]) && K(t, k, TokKind.COMMA) && GValue(t, k + 1, j, args[|args| - 1]);
    ArgsSplit(t, i, k, args[..|args| - 1]);
    var e :| i < e <= k && GValue(t, i, e, args[..|args| - 1][0]) && Rest(e, k, [args[..|args| - 1][0]], args[..|args| - 1], ArgsTail(t));
    assert args[..|args| - 1][0] == args[0];
    assert args == args[..|args| - 1] + [args[|args| - 1]];
    assert ValueElem(t)(k + 1, j, args[|args| - 1]);
    assert ArgsTail(t)(k, j, args[..|args| - 1], args);
    RestSnoc(e, k, j, [args[0]], args[..|args| - 1], args, ArgsTail(t));
  }
}

/** The next argument of a call: where it starts and what follows it */
lemma ArgsNext(t: seq<Token>, pos: int, p: int, args: seq<ValueExpr>, J: int, vargs: seq<ValueExpr>)
  requires K(t, J, TokKind.RPAREN)
  requires (|args| == 0 && p == pos + 2 && GArgs(t, pos + 2, J, vargs) && |vargs| > 0) ||
           (|args| > 0 && p - 1 < J && Rest(p - 1, J, args, vargs, ArgsTail(t)))
  ensures exists e, x :: p < e <= J && GValue(t, p, e, x) && NotValueCont(t, e) && Rest(e, J, args + [x], vargs, ArgsTail(t))
{
  if |args| == 0 {
    ArgsSplit(t, pos + 2, J, vargs);
    var e :| pos + 2 < e <= J && GValue(t, pos + 2, e, vargs[0]) && Rest(e, J, [vargs[0]], vargs, ArgsTail(t));
    if e < J { ListRestStart(t, TokKind.COMMA, ValueElem(t), e, J, [vargs[0]], vargs); }
    assert args + [vargs[0]] == [vargs[0]];
  } else {
    var e, acc' :| p - 1 < e <= J && ArgsTail(t)(p - 1, e, args, acc') && Rest(e, J, acc', vargs, ArgsTail(t));
    var x :| ValueElem(t)(p, e, x) && acc' == args + [x];
    if e < J { ListRestStart(t, TokKind.COMMA, ValueElem(t), e, J, acc', vargs); }
  }
}

lemma ComparatorIs(t: seq<Token>, k: int, op: string)
  requires GComparator(t, k, op)
  ensures 0 <= k && comparator(kindAt(t, k)) == op
{
}

/** What may follow a conjunction / a condition */
ghost predicate FolConj(t: seq<Token>, j: int) { NotValueCont(t, j) && !K(t, j, TokKind.AND) }
ghost predicate FolCond(t: seq<Token>, j: int) { FolConj(t, j) && !K(t, j, TokKind.OR) }

/** At the top level of a subscript written without brackets, what follows its condition: the operand */
ghost predicate TopFol(t: seq<Token>, j: int) { StartsOp(t, j) || (CallParen(t, j) && !CallViable(t, j - 1)) }

/**
 * What may follow a value, negation, conjunction and condition: inside brackets
 * and parentheses (top false), or at the top level of a subscript without brackets.
 */
ghost predicate FolValB(t: seq<Token>, j: int, top: bool)
{
  if top then CmpAt(t, j) || K(t, j, TokKind.AND) || K(t, j, TokKind.OR) || TopFol(t, j) else NotValueCont(t, j)
}
ghost predicate FolNegB(t: seq<Token>, j: int, top: bool)
{
  if top then K(t, j, TokKind.AND) || K(t, j, TokKind.OR) || TopFol(t, j) else NotValueCont(t, j)
}
ghost predicate FolConjB(t: seq<Token>, j: int, top: bool) { if top then K(t, j, TokKind.OR) || TopFol(t, j) else FolConj(t, j) }
ghost predicate FolCondB(t: seq<Token>, j: int, top: bool) { if top then TopFol(t, j) else FolCond(t, j) }

/** How the follow sets nest */
lemma FolBFacts(t: seq<Token>, j: int, top: bool)
  ensures FolCondB(t, j, top) ==> FolConjB(t, j, top) && !K(t, j, TokKind.OR)
  ensures FolConjB(t, j, top) ==> FolNegB(t, j, top) && !K(t, j, TokKind.AND)
  ensures FolNegB(t, j, top) ==> FolValB(t, j, top)
  ensures K(t, j, TokKind.OR) ==> FolConjB(t, j, top)
  ensures K(t, j, TokKind.AND) ==> FolNegB(t, j, top)
  ensures CmpAt(t, j) ==> FolValB(t, j, top)
  ensures FolValB(t, j, top) ==> !K(t, j, TokKind.DOT)
  ensures K(t, j, TokKind.RPAREN) ==> FolCond(t, j)
{
}

ghost function AndTail(t: seq<Token>): (int, int, ConditionNode, ConditionNode) -> bool
{
  (p: int, e: int, acc: ConditionNode, acc': ConditionNode) =>
    K(t, p, TokKind.AND) && exists r :: GNegation(t, p + 1, e, r) && acc' == ConditionNode.and(acc, r)
}

ghost function OrTail(t: seq<Token>): (int, int, ConditionNode, ConditionNode) -> bool
{
  (p: int, e: int, acc: ConditionNode, acc': ConditionNode) =>
    K(t, p, TokKind.OR) && exists r :: GConjunction(t, p + 1, e, r) && acc' == ConditionNode.or(acc, r)
}

lemma AndSplit(t: seq<Token>, i: int, j: int, x: ConditionNode)
  requires GConjunction(t, i, j, x)
  ensures exists e, x0 :: i < e <= j && GNegation(t, i, e, x0) && Rest(e, j, x0, x, AndTail(t))
  decreases j - i
{
  if GNegation(t, i, j, x) {
    NegationNonEmpty(t, i, j, x);
    assert Rest(j, j, x, x, AndTail(t));
  } else {
    var k :| i < k < j - 1 && GConjunction(t, i, k, x.left_and) && K(t, k, TokKind.AND) && GNegation(t, k + 1, j, x.right_and);
    AndSplit(t, i, k, x.left_and);
    var e, x0 :| i < e <= k && GNegation(t, i, e, x0) && Rest(e, k, x0, x.left_and, AndTail(t));
    assert AndTail(t)(k, j, x.left_and, x);
    RestSnoc(e, k, j, x0, x.left_and, x, AndTail(t));
  }
}

lemma OrSplit(t: seq<Token>, i: int, j: int, x: ConditionNode)
  requires GCond(t, i, j, x)
  ensures exists e, x0 :: i < e <= j && GConjunction(t, i, e, x0) && Rest(e, j, x0, x, OrTail(t))
  decreases j - i
{
  if GConjunction(t, i, j, x) {
    ConjunctionNonEmpty(t, i, j, x);
    assert Rest(j, j, x, x, OrTail(t));
  } else {
    var k :| i < k < j - 1 && GCond(t, i, k, x.left_or) && K(t, k, TokKind.OR) && GConjunction(t, k + 1, j, x.right_or);
    OrSplit(t, i, k, x.left_or);
    var e, x0 :| i < e <= k && GConjunction(t, i, e, x0) && Rest(e, k, x0, x.left_or, OrTail(t));
    assert OrTail(t)(k, j, x.left_or, x);
    RestSnoc(e, k, j, x0, x.left_or, x, OrTail(t));
  }
}

lemma ValueNonEmpty(t: seq<Token>, i: int, j: int, v: ValueExpr)
  requires GValue(t, i, j, v)
  ensures i < j
{
}

lemma ComparisonNonEmpty(t: seq<Token>, i: int, j: int, x: ConditionNode)
  requires GComparison(t, i, j, x)
  ensures i < j
{
}

lemma NegationNonEmpty(t: seq<Token>, i: int, j: int, x: ConditionNode)
  requires GNegation(t, i, j, x)
  ensures i < j
{
  if !(x.not? && K(t, i, TokKind.NOT) && i + 1 < j && GNegation(t, i + 1, j, x.operand)) { ComparisonNonEmpty(t, i, j, x); }
}

lemma ConjunctionNonEmpty(t: seq<Token>, i: int, j: int, x: ConditionNode)
  requires GConjunction(t, i, j, x)
  ensures i < j
{
  if GNegation(t, i, j, x) { NegationNonEmpty(t, i, j, x); }
}

lemma AndRestStart(t: seq<Token>, e: int, j: int, acc: ConditionNode, x: ConditionNode)
  requires Rest(e, j, acc, x, AndTail(t)) && e < j
  ensures K(t, e, TokKind.AND)
{
}

lemma OrRestStart(t: seq<Token>, e: int, j: int, acc: ConditionNode, x: ConditionNode)
  requires Rest(e, j, acc, x, OrTail(t)) && e < j
  ensures K(t, e, TokKind.OR)
{
}

/** A comparison of two values: where the comparator is, and that it ends the left value */
lemma CmpSplit(t: seq<Token>, pos: int, j: int, x: ConditionNode)
  requires GComparison(t, pos, j, x) && !K(t, pos, TokKind.LPAREN)
  ensures x.comparison?
  ensures exists k :: pos < k < j - 1 && GValue(t, pos, k, x.left_comparison) && GComparator(t, k, x.op) &&
                      GValue(t, k + 1, j, x.right_comparison) && NotValueCont(t, k)
{
}

// ─── Operands ───────────────────────────────────────────────────────────────

/** What may follow a unary expression in a valid program */
ghost predicate FolU(t: seq<Token>, j: int)
{
  j == |t| ||
  (0 <= j < |t| && t[j].kind in {TokKind.CROSS, TokKind.STAR, TokKind.NATJOIN, TokKind.JOIN, TokKind.DIVIDE,
     TokKind.LEFTJOIN, TokKind.RIGHTJOIN, TokKind.FULLJOIN, TokKind.LEFTSEMIJOIN, TokKind.RIGHTSEMIJOIN, TokKind.ANTIJOIN,
     TokKind.INTERSECT, TokKind.UNION, TokKind.MINUS, TokKind.RPAREN, TokKind.SEMICOLON,
     TokKind.IDENTIFIER, TokKind.SIGMA, TokKind.PI, TokKind.RHO, TokKind.TAU, TokKind.DELTA})
}


lemma CallParenIs(t: seq<Token>, p: int)
  requires 0 <= p
  ensures isCallParen(t, p) == CallParen(t, p)
{
}

lemma ColumnsNonEmpty(t: seq<Token>, i: int, j: int, cs: seq<ColumnRef>)
  requires GColumns(t, i, j, cs)
  ensures i < j && |cs| >= 1
  decreases j - i
{
  if |cs| > 1 {
    var k :| i < k < j && GColumns(t, i, k, cs[..|cs| - 1]) && K(t, k, TokKind.COMMA) && GColumn(t, k + 1, j, cs[|cs| - 1]);
  }
}

lemma ColumnsFirst(t: seq<Token>, i: int, j: int, cs: seq<ColumnRef>)
  requires GColumns(t, i, j, cs)
  ensures K(t, i, TokKind.IDENTIFIER)
  decreases j - i
{
  if |cs| > 1 {
    var k :| i < k < j && GColumns(t, i, k, cs[..|cs| - 1]) && K(t, k, TokKind.COMMA) && GColumn(t, k + 1, j, cs[|cs| - 1]);
    ColumnsFirst(t, i, k, cs[..|cs| - 1]);
  }
}

/** A column list goes on with "." or ",", or ends */
lemma ColumnsSecond(t: seq<Token>, i: int, j: int, cs: seq<ColumnRef>)
  requires GColumns(t, i, j, cs)
  ensures i + 1 == j || K(t, i + 1, TokKind.DOT) || K(t, i + 1, TokKind.COMMA)
  decreases j - i
{
  if |cs| > 1 {
    var k :| i < k < j && GColumns(t, i, k, cs[..|cs| - 1]) && K(t, k, TokKind.COMMA) && GColumn(t, k + 1, j, cs[|cs| - 1]);
    ColumnsSecond(t, i, k, cs[..|cs| - 1]);
  }
}

/** A unary expression starts where an operand can */
lemma UnaryStartsAny(t: seq<Token>, k: int, m: int, u: RANode)
  requires GUnary(t, k, m, u)
  ensures StartsOpAny(t, k)
  ensures !CallParen(t, k) ==> StartsOp(t, k)
{
  if !CallParen(t, k) { UnaryStartsOp(t, k, m, u); }
}

/** A unary expression starts where startsOperand says an operand can */
lemma UnaryStartsOp(t: seq<Token>, k: int, m: int, u: RANode)
  requires GUnary(t, k, m, u) && !CallParen(t, k)
  ensures StartsOp(t, k)
{
  if K(t, k, TokKind.IDENTIFIER) && u.group? {
    var kk, mm :| k < kk && kk + 1 < mm < m && GColumns(t, k, kk, u.groupBy) && K(t, kk, TokKind.GAMMA) &&
      GSubAggregates(t, kk + 1, mm, u.aggregates) && GUnary(t, mm, m, u.relation) && GroupParenOK(t, mm);
    ColumnsSecond(t, k, kk, u.groupBy);
    assert K(t, k + 1, TokKind.GAMMA) || K(t, k + 1, TokKind.DOT) || K(t, k + 1, TokKind.COMMA);
    if AssignStart(t, k) && !K(t, k + 1, TokKind.ASSIGN) {
      var k', ns :| GParenNames(t, k + 1, k', ns) && K(t, k', TokKind.ASSIGN);
    }
    assert StartsOp(t, k);
  } else if K(t, k, TokKind.LPAREN) {
    assert StartsOp(t, k);
  } else if u.table? {
    assert StartsOp(t, k);
  } else if u.selection? {
    assert K(t, k, TokKind.SIGMA);
  } else if u.projection? {
    assert K(t, k, TokKind.PI);
  } else if u.rename? {
    assert K(t, k, TokKind.RHO);
  } else if u.group? {
    if !K(t, k, TokKind.GAMMA) {
      var kk, mm :| k < kk && kk + 1 < mm < m && GColumns(t, k, kk, u.groupBy) && K(t, kk, TokKind.GAMMA) &&
        GSubAggregates(t, kk + 1, mm, u.aggregates) && GUnary(t, mm, m, u.relation) && GroupParenOK(t, mm);
      ColumnsFirst(t, k, kk, u.groupBy);
    }
  } else if u.sort? {
    assert K(t, k, TokKind.TAU);
  } else if u.distinct? {
    assert K(t, k, TokKind.DELTA);
  } else {
    assert false;
  }
}

lemma StartsOpFolCond(t: seq<Token>, k: int)
  requires StartsOp(t, k) && !CallParen(t, k)
  ensures FolCond(t, k)
{
}

/** A subscript condition followed by an operand (or in brackets) */
ghost predicate SubCondThenOperand(t: seq<Token>, pos: int, k: int, x: ConditionNode)
{
  (Bracketed(t, pos, k) && GCond(t, pos + 1, k - 1, x)) ||
  (!K(t, pos, TokKind.LBRACKET) && GCond(t, pos, k, x) && TopFol(t, k))
}

/** An operand starts at j (after a subscript), followed by what may follow it */
ghost predicate OperandAt(t: seq<Token>, j: int)
{
  exists m, u :: GUnary(t, j, m, u) && FolU(t, m)
}

lemma OperandAtStarts(t: seq<Token>, j: int)
  requires OperandAt(t, j)
  ensures StartsOpAny(t, j) && (!CallParen(t, j) ==> StartsOp(t, j))
  ensures K(t, j, TokKind.IDENTIFIER) ==> !K(t, j + 1, TokKind.LPAREN)
{
  var m, u :| GUnary(t, j, m, u) && FolU(t, m);
  UnaryStartsAny(t, j, m, u);
  if K(t, j, TokKind.IDENTIFIER) {
    if u.group? && !K(t, j, TokKind.GAMMA) {
      var kk, mm :| j < kk && kk + 1 < mm < m && GColumns(t, j, kk, u.groupBy) && K(t, kk, TokKind.GAMMA) &&
        GSubAggregates(t, kk + 1, mm, u.aggregates) && GUnary(t, mm, m, u.relation) && GroupParenOK(t, mm);
      ColumnsSecond(t, j, kk, u.groupBy);
    } else if u.table? {
      assert m == j + 1 && FolU(t, j + 1);
    } else {
      UnaryIdentIs(t, j, m, u);
    }
  }
}

/** A unary expression that starts with a name is a table or the prefix γ form */
lemma UnaryIdentIs(t: seq<Token>, j: int, m: int, u: RANode)
  requires GUnary(t, j, m, u) && K(t, j, TokKind.IDENTIFIER)
  ensures u.table? || (u.group? && !K(t, j, TokKind.GAMMA))
{
}

// ─── Subscript lists: names and mappings have fixed shapes ──────────────────

lemma ParenNamesShape(t: seq<Token>, pos: int, j: int, ns: seq<string>)
  requires GParenNames(t, pos, j, ns)
  ensures |ns| >= 1 && j == pos + 2 * |ns| + 1 && K(t, pos, TokKind.LPAREN) && K(t, j - 1, TokKind.RPAREN)
  ensures forall m :: 0 <= m < |ns| ==> K(t, pos + 1 + 2 * m, TokKind.IDENTIFIER) && ns[m] == W(t, pos + 1 + 2 * m)
  ensures forall m :: 0 <= m < |ns| - 1 ==> K(t, pos + 2 + 2 * m, TokKind.COMMA)
{
  NamesShape(t, pos + 1, j - 1, ns);
}

lemma MappingsShape(t: seq<Token>, i: int, j: int, ms: seq<RenameMapping>)
  requires GMappings(t, i, j, ms)
  ensures |ms| >= 1 && j == i + 4 * |ms| - 1
  ensures forall m :: 0 <= m < |ms| ==> K(t, i + 4 * m, TokKind.IDENTIFIER) && K(t, i + 4 * m + 1, TokKind.ARROW) && K(t, i + 4 * m + 2, TokKind.IDENTIFIER) && ms[m] == RenameMapping(W(t, i + 4 * m), W(t, i + 4 * m + 2))
  ensures forall m :: 0 <= m < |ms| - 1 ==> K(t, i + 4 * m + 3, TokKind.COMMA)
  decreases j - i
{
  if |ms| > 1 {
    MappingsShape(t, i, j - 4, ms[..|ms| - 1]);
    forall m | 0 <= m < |ms| ensures K(t, i + 4 * m, TokKind.IDENTIFIER) && K(t, i + 4 * m + 1, TokKind.ARROW) &&
            K(t, i + 4 * m + 2, TokKind.IDENTIFIER) && ms[m] == RenameMapping(W(t, i + 4 * m), W(t, i + 4 * m + 2)) {
      if m < |ms| - 1 { assert ms[m] == ms[..|ms| - 1][m]; }
    }
  }
}

/** ρ's relation rename, followed by the operand (or in brackets) */
ghost predicate RelRenameThenOperand(t: seq<Token>, pos: int, j: int, n: string, cols: Option<seq<string>>)
{
  (Bracketed(t, pos, j) && GRenaming(t, pos + 1, j - 1, [], Some(n), cols)) ||
  (!K(t, pos, TokKind.LBRACKET) && GRenaming(t, pos, j, [], Some(n), cols) && (StartsOp(t, j) || (CallParen(t, j) && !ListViable(t, j))))
}

/** ρ's column mappings (or in brackets) */
ghost predicate MappingsSub(t: seq<Token>, pos: int, j: int, ms: seq<RenameMapping>)
{
  (Bracketed(t, pos, j) && GMappings(t, pos + 1, j - 1, ms)) || (!K(t, pos, TokKind.LBRACKET) && GMappings(t, pos, j, ms))
}

/** The next mapping of a list: its three tokens */
lemma MappingsAt(t: seq<Token>, st: int, j: int, ms: seq<RenameMapping>, n: int)
  requires GMappings(t, st, j, ms) && 0 <= n < |ms|
  ensures K(t, st + 4 * n, TokKind.IDENTIFIER) && K(t, st + 4 * n + 1, TokKind.ARROW) && K(t, st + 4 * n + 2, TokKind.IDENTIFIER)
  ensures ms[n] == RenameMapping(W(t, st + 4 * n), W(t, st + 4 * n + 2))
  ensures n < |ms| - 1 ==> K(t, st + 4 * n + 3, TokKind.COMMA)
  ensures n == |ms| - 1 ==> j == st + 4 * n + 3
{
  MappingsShape(t, st, j, ms);
}

/** ρ's column mappings, ended where no "," follows */
ghost predicate MappingsSubF(t: seq<Token>, pos: int, j: int, ms: seq<RenameMapping>)
{
  MappingsSub(t, pos, j, ms) && (!K(t, pos, TokKind.LBRACKET) ==> !K(t, j, TokKind.COMMA))
}

/** The next element of a list after a separator, and what follows it */
lemma ListNextRest<T(!new)>(t: seq<Token>, sep: TokKind, E: (int, int, T) -> bool, p: int, J: int, acc: seq<T>, xs: seq<T>)
  requires p - 1 < J && Rest(p - 1, J, acc, xs, ListTail(t, sep, E))
  requires forall a, b, x :: E(a, b, x) ==> a < b
  ensures exists e, x :: p < e <= J && E(p, e, x) && Rest(e, J, acc + [x], xs, ListTail(t, sep, E)) && (e < J ==> K(t, e, sep))
{
  var tail := ListTail(t, sep, E);
  assert Rest(p - 1, J, acc, xs, tail);
  assert !(p - 1 == J);
  var e, acc' :| p - 1 < e <= J && tail(p - 1, e, acc, acc') && Rest(e, J, acc', xs, tail);
  var x :| E(p, e, x) && acc' == acc + [x];
  if e < J { ListRestStart(t, sep, E, e, J, acc', xs); }
}

// ─── τ: sort keys ───────────────────────────────────────────────────────────

ghost function SortElem(t: seq<Token>): (int, int, SortColumn) -> bool { (a: int, b: int, s: SortColumn) => GSortKey(t, a, b, s) }
ghost function SortsTail(t: seq<Token>): (int, int, seq<SortColumn>, seq<SortColumn>) -> bool { ListTail(t, TokKind.COMMA, SortElem(t)) }

lemma SortsSplit(t: seq<Token>, i: int, j: int, ss: seq<SortColumn>)
  requires GSorting(t, i, j, ss)
  ensures |ss| >= 1 && exists e :: i < e <= j && GSortKey(t, i, e, ss[0]) && Rest(e, j, [ss[0]], ss, SortsTail(t))
  decreases j - i
{
  if |ss| == 1 {
    assert ss == [ss[0]];
    assert Rest(j, j, [ss[0]], ss, SortsTail(t));
    var k :| i < k <= j && GColumn(t, i, k, ss[0].column);
  } else {
    var k :| i < k < j && GSorting(t, i, k, ss[..|ss| - 1]) && K(t, k, TokKind.COMMA) && GSortKey(t, k + 1, j, ss[|ss| - 1]);
    SortsSplit(t, i, k, ss[..|ss| - 1]);
    var e :| i < e <= k && GSortKey(t, i, e, ss[..|ss| - 1][0]) && Rest(e, k, [ss[..|ss| - 1][0]], ss[..|ss| - 1], SortsTail(t));
    assert ss[..|ss| - 1][0] == ss[0];
    assert ss == ss[..|ss| - 1] + [ss[|ss| - 1]];
    assert SortElem(t)(k + 1, j, ss[|ss| - 1]);
    assert SortsTail(t)(k, j, ss[..|ss| - 1], ss);
    RestSnoc(e, k, j, [ss[0]], ss[..|ss| - 1], ss, SortsTail(t));
  }
}

/** What the parser reads for one sort key */
lemma SortKeyFacts(t: seq<Token>, p: int, e: int, s: SortColumn, end: int)
  requires 0 <= p <= |t| && GSortKey(t, p, e, s) && (K(t, e, TokKind.COMMA) || (!K(t, e, TokKind.DOT) && !K(t, e, TokKind.ASC) && !K(t, e, TokKind.DESC)))
  ensures parseColumnRef(t, p, end).ok? && parseColumnRef(t, p, end).col == s.column
  ensures var k := parseColumnRef(t, p, end).pos;
          (s.desc && K(t, k, TokKind.DESC) && e == k + 1) ||
          (!s.desc && K(t, k, TokKind.ASC) && e == k + 1) ||
          (!s.desc && !K(t, k, TokKind.DESC) && !K(t, k, TokKind.ASC) && e == k)
{
  var k :| p < k <= e && GColumn(t, p, k, s.column) &&
    ((e == k && !s.desc) || (e == k + 1 && K(t, k, TokKind.ASC) && !s.desc) || (e == k + 1 && K(t, k, TokKind.DESC) && s.desc));
  ColumnRefComplete(t, p, end, k, s.column);
}

/** τ's subscript, ended where the operand starts (or in brackets) */
ghost predicate SortsSubF(t: seq<Token>, pos: int, j: int, ss: seq<SortColumn>)
{
  (Bracketed(t, pos, j) && GSorting(t, pos + 1, j - 1, ss)) ||
  (!K(t, pos, TokKind.LBRACKET) && GSorting(t, pos, j, ss) &&
   !K(t, j, TokKind.COMMA) && !K(t, j, TokKind.DOT) && !K(t, j, TokKind.ASC) && !K(t, j, TokKind.DESC))
}

lemma SortKeyNonEmpty() ensures true {}

/** The next sort key of τ's list, as the parser reads it */
lemma SortsNext(t: seq<Token>, st: int, J: int, p: int, sorts: seq<SortColumn>, ss: seq<SortColumn>, end: int)
  requires 0 <= st <= p <= |t| && J <= |t|
  requires (K(t, J, TokKind.RBRACKET)) || (!K(t, J, TokKind.COMMA) && !K(t, J, TokKind.DOT) && !K(t, J, TokKind.ASC) && !K(t, J, TokKind.DESC))
  requires (|sorts| == 0 && p == st && GSorting(t, st, J, ss)) || (|sorts| > 0 && p - 1 < J && Rest(p - 1, J, sorts, ss, SortsTail(t)))
  ensures exists e, s :: p < e <= J && GSortKey(t, p, e, s) && Rest(e, J, sorts + [s], ss, SortsTail(t)) &&
                         (e < J ==> K(t, e, TokKind.COMMA)) &&
                         (K(t, e, TokKind.COMMA) || (!K(t, e, TokKind.DOT) && !K(t, e, TokKind.ASC) && !K(t, e, TokKind.DESC)))
{
  if |sorts| == 0 {
    SortsSplit(t, st, J, ss);
    var e :| st < e <= J && GSortKey(t, st, e, ss[0]) && Rest(e, J, [ss[0]], ss, SortsTail(t));
    if e < J { ListRestStart(t, TokKind.COMMA, SortElem(t), e, J, [ss[0]], ss); }
    assert sorts + [ss[0]] == [ss[0]];
  } else {
    forall a, b, x | SortElem(t)(a, b, x) ensures a < b { var k :| a < k <= b && GColumn(t, a, k, x.column); }
    ListNextRest(t, TokKind.COMMA, SortElem(t), p, J, sorts, ss);
  }
}

// ─── γ: aggregates ──────────────────────────────────────────────────────────

ghost function AggElem(t: seq<Token>): (int, int, AggregateExpr) -> bool { (a: int, b: int, x: AggregateExpr) => GAggregate(t, a, b, x) }
ghost function AggsTail(t: seq<Token>): (int, int, seq<AggregateExpr>, seq<AggregateExpr>) -> bool { ListTail(t, TokKind.COMMA, AggElem(t)) }

lemma AggsSplit(t: seq<Token>, i: int, j: int, as_: seq<AggregateExpr>)
  requires GAggregates(t, i, j, as_)
  ensures |as_| >= 1 && exists e :: i < e <= j && GAggregate(t, i, e, as_[0]) && Rest(e, j, [as_[0]], as_, AggsTail(t))
  decreases j - i
{
  if |as_| == 1 {
    assert as_ == [as_[0]];
    assert Rest(j, j, [as_[0]], as_, AggsTail(t));
  } else {
    var k :| i < k < j && GAggregates(t, i, k, as_[..|as_| - 1]) && K(t, k, TokKind.COMMA) && GAggregate(t, k + 1, j, as_[|as_| - 1]);
    AggsSplit(t, i, k, as_[..|as_| - 1]);
    var e :| i < e <= k && GAggregate(t, i, e, as_[..|as_| - 1][0]) && Rest(e, k, [as_[..|as_| - 1][0]], as_[..|as_| - 1], AggsTail(t));
    assert as_[..|as_| - 1][0] == as_[0];
    assert as_ == as_[..|as_| - 1] + [as_[|as_| - 1]];
    assert AggElem(t)(k + 1, j, as_[|as_| - 1]);
    assert AggsTail(t)(k, j, as_[..|as_| - 1], as_);
    RestSnoc(e, k, j, [as_[0]], as_[..|as_| - 1], as_, AggsTail(t));
  }
}

/** A list of aggregates, ended where no "," or "as" follows */
ghost predicate AggsF(t: seq<Token>, pos: int, j: int, as_: seq<AggregateExpr>)
{
  GAggregates(t, pos, j, as_) && !K(t, j, TokKind.COMMA) && !K(t, j, TokKind.AS)
}

/** The next aggregate of a list */
lemma AggsNext(t: seq<Token>, pos: int, p: int, aggs: seq<AggregateExpr>, j: int, as_: seq<AggregateExpr>)
  requires AggsF(t, pos, j, as_)
  requires (|aggs| == 0 && p == pos) || (|aggs| > 0 && p - 1 < j && Rest(p - 1, j, aggs, as_, AggsTail(t)))
  ensures exists e, a :: p < e <= j && GAggregate(t, p, e, a) && Rest(e, j, aggs + [a], as_, AggsTail(t)) &&
                         (e < j ==> K(t, e, TokKind.COMMA)) && !K(t, e, TokKind.AS)
{
  if |aggs| == 0 {
    AggsSplit(t, pos, j, as_);
    var e :| pos < e <= j && GAggregate(t, pos, e, as_[0]) && Rest(e, j, [as_[0]], as_, AggsTail(t));
    if e < j { ListRestStart(t, TokKind.COMMA, AggElem(t), e, j, [as_[0]], as_); }
    assert aggs + [as_[0]] == [as_[0]];
  } else {
    forall a, b, x | AggElem(t)(a, b, x) ensures a < b { }
    ListNextRest(t, TokKind.COMMA, AggElem(t), p, j, aggs, as_);
  }
}

/** What the parser reads for one aggregate */
lemma AggregateFacts(t: seq<Token>, p: int, e: int, a: AggregateExpr, end: int)
  requires GAggregate(t, p, e, a) && !K(t, e, TokKind.AS)
  ensures K(t, p, TokKind.IDENTIFIER) && CallParen(t, p + 1) && a.func == Upper(W(t, p))
  ensures exists k :: p + 2 < k < e && K(t, k, TokKind.RPAREN) &&
           ((K(t, p + 2, TokKind.STAR) && k == p + 3 && a.column == ColumnRef(None, "*")) ||
            (!K(t, p + 2, TokKind.STAR) && p + 2 <= |t| && parseColumnRef(t, p + 2, end) == ColRes.ok(a.column, k))) &&
           ((a.alias.None? && e == k + 1 && !K(t, k + 1, TokKind.AS)) ||
            (a.alias.Some? && e == k + 3 && K(t, k + 1, TokKind.AS) && K(t, k + 2, TokKind.IDENTIFIER) && a.alias.value == W(t, k + 2)))
{
  var k :| p + 2 < k < e &&
    ((K(t, p + 2, TokKind.STAR) && k == p + 3 && a.column == ColumnRef(None, "*")) || GColumn(t, p + 2, k, a.column)) &&
    K(t, k, TokKind.RPAREN) &&
    ((a.alias.None? && e == k + 1) ||
     (a.alias.Some? && e == k + 3 && K(t, k + 1, TokKind.AS) && K(t, k + 2, TokKind.IDENTIFIER) && a.alias.value == W(t, k + 2)));
  if !(K(t, p + 2, TokKind.STAR) && k == p + 3 && a.column == ColumnRef(None, "*")) {
    ColumnRefComplete(t, p + 2, end, k, a.column);
  }
}

// ─── γ: grouping ────────────────────────────────────────────────────────────

/** What may follow γ's subscript: "]" in brackets, or (top) the operand */
ghost predicate GroupFollow(t: seq<Token>, j: int, top: bool)
{
  if top then OperandAt(t, j) && GroupParenOK(t, j) else K(t, j, TokKind.RBRACKET)
}

lemma GroupFollowFacts(t: seq<Token>, j: int, top: bool)
  requires GroupFollow(t, j, top)
  ensures !K(t, j, TokKind.COMMA) && !K(t, j, TokKind.AS) && !K(t, j, TokKind.SEMICOLON) && !K(t, j, TokKind.DOT)
  ensures !(K(t, j, TokKind.IDENTIFIER) && CallParen(t, j + 1))
  ensures CallParen(t, j) ==> top && !AggViable(t, j - 1)
  ensures top ==> StartsOpAny(t, j)
{
  if top { OperandAtStarts(t, j); }
}

/** γ's grouping, ended where its follow starts */
ghost predicate GroupF(t: seq<Token>, pos: int, j: int, keys: seq<ColumnRef>, aggs: seq<AggregateExpr>, top: bool)
{
  GGrouping(t, pos, j, keys, aggs) && GroupFollow(t, j, top)
}

/** The name at p begins aggregates, as aggStart decides */
ghost predicate AggStartB(t: seq<Token>, p: int, top: bool)
{
  K(t, p, TokKind.IDENTIFIER) && CallParen(t, p + 1) && (!top || AggViable(t, p))
}

/** Where a grouping column list stops: the parser's loop stops exactly here */
ghost predicate KeysStop(t: seq<Token>, k: int, top: bool)
{
  !K(t, k, TokKind.DOT) && (CallParen(t, k) ==> top && !AggViable(t, k - 1)) &&
  (K(t, k, TokKind.COMMA) ==> K(t, k + 1, TokKind.IDENTIFIER) && AggStartB(t, k + 1, top))
}

/** A column list with a "(" directly after its first name has only that name */
lemma ColumnsCallParen(t: seq<Token>, i: int, j: int, cs: seq<ColumnRef>)
  requires GColumns(t, i, j, cs) && CallParen(t, i + 1)
  ensures j == i + 1
{
  ColumnsSecond(t, i, j, cs);
}

lemma AggregatesStart(t: seq<Token>, i: int, j: int, as_: seq<AggregateExpr>)
  requires GAggregates(t, i, j, as_)
  ensures K(t, i, TokKind.IDENTIFIER) && CallParen(t, i + 1)
  decreases j - i
{
  if |as_| > 1 {
    var k :| i < k < j && GAggregates(t, i, k, as_[..|as_| - 1]) && K(t, k, TokKind.COMMA) && GAggregate(t, k + 1, j, as_[|as_| - 1]);
    AggregatesStart(t, i, k, as_[..|as_| - 1]);
  }
}

/** The parts of a grouping: its columns end at kk, its aggregates start at ap */
lemma GroupPlan(t: seq<Token>, pos: int, j: int, keys: seq<ColumnRef>, aggs: seq<AggregateExpr>, top: bool) returns (kk: int, ap: int)
  requires GroupF(t, pos, j, keys, aggs, top)
  ensures pos <= kk <= ap <= j
  ensures |keys| == 0 ==> kk == pos && !(K(t, pos, TokKind.IDENTIFIER) && !AggStartB(t, pos, top))
  ensures |keys| > 0 ==> pos < kk && GColumns(t, pos, kk, keys) && KeysStop(t, kk, top) && K(t, pos, TokKind.IDENTIFIER) && !AggStartB(t, pos, top)
  ensures |aggs| == 0 ==> |keys| > 0 && kk == j && ap == j && GroupFollow(t, j, top)
  ensures |aggs| > 0 ==> AggsF(t, ap, j, aggs) && ((ap == kk + 1 && (K(t, kk, TokKind.SEMICOLON) || (|keys| > 0 && K(t, kk, TokKind.COMMA)))) || (ap == kk && !K(t, kk, TokKind.SEMICOLON) && !K(t, kk, TokKind.COMMA) && (|keys| > 0 ==> AggStartB(t, kk, top))))
{
  GroupFollowFacts(t, j, top);
  if |aggs| == 0 {
    ColumnsFirst(t, pos, j, keys);
    ColumnsSecond(t, pos, j, keys);
    ColumnsNonEmpty(t, pos, j, keys);
    assert !K(t, j, TokKind.DOT) && !K(t, j, TokKind.COMMA);
    assert KeysStop(t, j, top);
    if CallParen(t, pos + 1) { ColumnsCallParen(t, pos, j, keys); }
    kk, ap := j, j;
  } else if |keys| > 0 {
    kk :| pos < kk < j && GColumns(t, pos, kk, keys) &&
      (GAggregates(t, kk, j, aggs) || ((K(t, kk, TokKind.SEMICOLON) || K(t, kk, TokKind.COMMA)) && GAggregates(t, kk + 1, j, aggs)));
    ColumnsFirst(t, pos, kk, keys);
    ColumnsSecond(t, pos, kk, keys);
    if GAggregates(t, kk, j, aggs) {
      AggregatesStart(t, kk, j, aggs);
      assert K(t, kk, TokKind.IDENTIFIER) && !K(t, kk, TokKind.DOT) && !CallParen(t, kk);
      if top { assert AggViable(t, kk); }
      ap := kk;
    } else {
      AggregatesStart(t, kk + 1, j, aggs);
      assert K(t, kk, TokKind.SEMICOLON) || K(t, kk, TokKind.COMMA);
      assert !K(t, kk, TokKind.DOT) && !CallParen(t, kk);
      assert K(t, kk + 1, TokKind.IDENTIFIER) && CallParen(t, kk + 2);
      if top { assert AggViable(t, kk + 1); }
      ap := kk + 1;
    }
    assert KeysStop(t, kk, top);
    if CallParen(t, pos + 1) { ColumnsCallParen(t, pos, kk, keys); }
  } else {
    if GAggregates(t, pos, j, aggs) {
      AggregatesStart(t, pos, j, aggs);
      if top { assert AggViable(t, pos); }
      kk, ap := pos, pos;
    } else {
      kk, ap := pos, pos + 1;
    }
  }
}

/** In γ's grouping columns, the parser goes on after a column exactly when the list does */
lemma KeysContinue(t: seq<Token>, e: int, kk: int, acc: seq<ColumnRef>, keys: seq<ColumnRef>, top: bool)
  requires Rest(e, kk, acc, keys, ColumnsTail(t)) && KeysStop(t, kk, top) && e <= kk
  ensures (e < kk) <==> (K(t, e, TokKind.COMMA) && K(t, e + 1, TokKind.IDENTIFIER) && !AggStartB(t, e + 1, top))
  ensures !K(t, e, TokKind.DOT)
{
  if e < kk {
    var e2, acc' :| e < e2 <= kk && ColumnsTail(t)(e, e2, acc, acc') && Rest(e2, kk, acc', keys, ColumnsTail(t));
    var c :| GColumn(t, e + 1, e2, c) && acc' == acc + [c];
    if e2 < kk { ColumnsRestStart(t, e2, kk, acc', keys); }
  }
}

/** The next grouping column, as parseColumnRef reads it */
lemma GroupColsStep(t: seq<Token>, pos: int, p: int, end: int, cols: seq<ColumnRef>, kk: int, keys: seq<ColumnRef>, top: bool)
  requires 0 <= pos <= p <= |t| && KeysStop(t, kk, top)
  requires (|cols| == 0 && p == pos && GColumns(t, pos, kk, keys)) || (|cols| > 0 && p - 1 < kk && Rest(p - 1, kk, cols, keys, ColumnsTail(t)))
  ensures parseColumnRef(t, p, end).ok? && parseColumnRef(t, p, end).pos <= kk
  ensures Rest(parseColumnRef(t, p, end).pos, kk, cols + [parseColumnRef(t, p, end).col], keys, ColumnsTail(t))
{
  if |cols| == 0 {
    ColumnsSplit(t, pos, kk, keys);
    var e :| pos < e <= kk && GColumn(t, pos, e, keys[0]) && Rest(e, kk, [keys[0]], keys, ColumnsTail(t));
    KeysContinue(t, e, kk, [keys[0]], keys, top);
    ColumnRefComplete(t, pos, end, e, keys[0]);
    assert cols + [keys[0]] == [keys[0]];
  } else {
    var e, acc' :| p - 1 < e <= kk && ColumnsTail(t)(p - 1, e, cols, acc') && Rest(e, kk, acc', keys, ColumnsTail(t));
    var c :| GColumn(t, p, e, c) && acc' == cols + [c];
    KeysContinue(t, e, kk, acc', keys, top);
    ColumnRefComplete(t, p, end, e, c);
  }
}

/** γ's subscript, followed by the operand (or in brackets) */
ghost predicate SubGroupF(t: seq<Token>, pos: int, j: int, keys: seq<ColumnRef>, aggs: seq<AggregateExpr>)
{
  (Bracketed(t, pos, j) && GGrouping(t, pos + 1, j - 1, keys, aggs)) ||
  (!K(t, pos, TokKind.LBRACKET) && GGrouping(t, pos, j, keys, aggs) && OperandAt(t, j) && GroupParenOK(t, j))
}

/** The aggregates after "columns γ", followed by the operand (or in brackets) */
ghost predicate SubAggsF(t: seq<Token>, pos: int, j: int, aggs: seq<AggregateExpr>)
{
  (Bracketed(t, pos, j) && GAggregates(t, pos + 1, j - 1, aggs)) ||
  (!K(t, pos, TokKind.LBRACKET) && GAggregates(t, pos, j, aggs) && OperandAt(t, j))
}

// ─── Unary expressions ──────────────────────────────────────────────────────

lemma FolUFacts(t: seq<Token>, j: int)
  requires FolU(t, j)
  ensures !K(t, j, TokKind.COMMA) && !K(t, j, TokKind.DOT) && !K(t, j, TokKind.GAMMA) && !K(t, j, TokKind.LPAREN)
  ensures !K(t, j, TokKind.ASC) && !K(t, j, TokKind.DESC) && !K(t, j, TokKind.AS) && !K(t, j, TokKind.RBRACKET)
  ensures !CallParen(t, j)
{
}

lemma OperandAtFrom(t: seq<Token>, k: int, j: int, r: RANode)
  requires GUnary(t, k, j, r) && FolU(t, j)
  ensures OperandAt(t, k) && StartsOpAny(t, k) && (!CallParen(t, k) ==> StartsOp(t, k))
  ensures !K(t, k, TokKind.COMMA) && !K(t, k, TokKind.DOT) && !K(t, k, TokKind.ASC) && !K(t, k, TokKind.DESC) && !K(t, k, TokKind.AS)
{
  UnaryStartsAny(t, k, j, r);
}

/** The parts of a unary expression, by its first token */
lemma UnaryCases(t: seq<Token>, pos: int, j: int, n: RANode) returns (k: int, m: int)
  requires GUnary(t, pos, j, n) && FolU(t, j)
  ensures K(t, pos, TokKind.SIGMA) ==> n.selection? && pos + 1 < k < j && GUnary(t, k, j, n.relation) && CondParenOK(t, k) && SubCondThenOperand(t, pos + 1, k, n.condition) && (K(t, pos + 1, TokKind.LPAREN) ==> GCond(t, pos + 1, k, n.condition))
  ensures K(t, pos, TokKind.PI) ==> n.projection? && pos + 1 < k < j && GUnary(t, k, j, n.relation) && !K(t, pos + 1, TokKind.LPAREN) && ColsSubF(t, pos + 1, k, n.columns_projection)
  ensures K(t, pos, TokKind.RHO) ==> n.rename? && pos + 1 < k < j && GUnary(t, k, j, n.relation) && RenameParenOK(t, k) && (n.relationName.Some? ==> n.mappings == [] && RelRenameThenOperand(t, pos + 1, k, n.relationName.value, n.columnNames)) && (n.relationName.None? ==> n.columnNames.None? && MappingsSubF(t, pos + 1, k, n.mappings) && MappingsSub(t, pos + 1, k, n.mappings) && !K(t, pos + 1, TokKind.LPAREN))
  ensures K(t, pos, TokKind.GAMMA) ==> n.group? && pos + 1 < k < j && GUnary(t, k, j, n.relation) && GroupParenOK(t, k) && SubGroupF(t, pos + 1, k, n.groupBy, n.aggregates) && !K(t, pos + 1, TokKind.LPAREN)
  ensures K(t, pos, TokKind.TAU) ==> n.sort? && pos + 1 < k < j && GUnary(t, k, j, n.relation) && SortsSubF(t, pos + 1, k, n.columns_sort) && !K(t, pos + 1, TokKind.LPAREN)
  ensures K(t, pos, TokKind.DELTA) ==> n.distinct? && GUnary(t, pos + 1, j, n.relation)
  ensures K(t, pos, TokKind.IDENTIFIER) ==>
            (n.table? && j == pos + 1 && n.name == W(t, pos) && !AssignStart(t, pos) &&
             GColumns(t, pos, pos + 1, [ColumnRef(None, W(t, pos))]) && !K(t, pos + 1, TokKind.COMMA) && !K(t, pos + 1, TokKind.DOT) &&
             !K(t, pos + 1, TokKind.GAMMA)) ||
            (n.group? && pos < k && k + 1 < m < j && GColumns(t, pos, k, n.groupBy) && !K(t, k, TokKind.COMMA) && !K(t, k, TokKind.DOT) &&
             K(t, k, TokKind.GAMMA) && SubAggsF(t, k + 1, m, n.aggregates) && GUnary(t, m, j, n.relation) && GroupParenOK(t, m))
  ensures K(t, pos, TokKind.LPAREN) ==> K(t, j - 1, TokKind.RPAREN) && pos + 1 < j - 1 && GExpr(t, pos + 1, j - 1, n)
  ensures K(t, pos, TokKind.SIGMA) || K(t, pos, TokKind.PI) || K(t, pos, TokKind.RHO) || K(t, pos, TokKind.GAMMA) ||
          K(t, pos, TokKind.TAU) || K(t, pos, TokKind.DELTA) || K(t, pos, TokKind.IDENTIFIER) || K(t, pos, TokKind.LPAREN)
{
  FolUFacts(t, j);
  k, m := pos, pos;
  if K(t, pos, TokKind.LPAREN) {
    if !(K(t, j - 1, TokKind.RPAREN) && pos + 1 < j - 1 && GExpr(t, pos + 1, j - 1, n)) {
      assert n.group?;
      var kk, mm :| pos < kk && kk + 1 < mm < j && GColumns(t, pos, kk, n.groupBy) && K(t, kk, TokKind.GAMMA) &&
         GSubAggregates(t, kk + 1, mm, n.aggregates) && GUnary(t, mm, j, n.relation) && GroupParenOK(t, mm);
      ColumnsFirst(t, pos, kk, n.groupBy);
    }
  } else if n.selection? {
    k :| pos + 1 < k < j && GSubCond(t, pos + 1, k, n.condition) && GUnary(t, k, j, n.relation) && CondParenOK(t, k);
    OperandAtFrom(t, k, j, n.relation);
    if !Bracketed(t, pos + 1, k) || !GCond(t, pos + 2, k - 1, n.condition) { CondFirst(t, pos + 1, k, n.condition); }
  } else if n.projection? {
    k :| pos + 1 < k < j && GSubColumns(t, pos + 1, k, n.columns_projection) && GUnary(t, k, j, n.relation);
    UnaryFirst(t, k, j, n.relation);
    if !Bracketed(t, pos + 1, k) || !GColumns(t, pos + 2, k - 1, n.columns_projection) { ColumnsFirst(t, pos + 1, k, n.columns_projection); }
    else { }
  } else if n.rename? {
    k :| pos + 1 < k < j && GSubRenaming(t, pos + 1, k, n.mappings, n.relationName, n.columnNames) && GUnary(t, k, j, n.relation) && RenameParenOK(t, k);
    OperandAtFrom(t, k, j, n.relation);
    if n.relationName.None? {
      if Bracketed(t, pos + 1, k) && GRenaming(t, pos + 2, k - 1, n.mappings, n.relationName, n.columnNames) { }
      else { MappingsAt(t, pos + 1, k, n.mappings, 0); }
    }
  } else if n.group? && K(t, pos, TokKind.GAMMA) {
    if !(exists k :: pos + 1 < k < j && GSubGrouping(t, pos + 1, k, n.groupBy, n.aggregates) && GUnary(t, k, j, n.relation) && GroupParenOK(t, k)) {
      var kk, mm :| pos < kk && kk + 1 < mm < j && GColumns(t, pos, kk, n.groupBy) && K(t, kk, TokKind.GAMMA) &&
         GSubAggregates(t, kk + 1, mm, n.aggregates) && GUnary(t, mm, j, n.relation) && GroupParenOK(t, mm);
      ColumnsFirst(t, pos, kk, n.groupBy);
    }
    k :| pos + 1 < k < j && GSubGrouping(t, pos + 1, k, n.groupBy, n.aggregates) && GUnary(t, k, j, n.relation) && GroupParenOK(t, k);
    OperandAtFrom(t, k, j, n.relation);
    if !(Bracketed(t, pos + 1, k) && GGrouping(t, pos + 2, k - 1, n.groupBy, n.aggregates)) {
      GroupingFirst(t, pos + 1, k, n.groupBy, n.aggregates);
    }
  } else if n.group? {
    k, m :| pos < k && k + 1 < m < j && GColumns(t, pos, k, n.groupBy) && K(t, k, TokKind.GAMMA) &&
       GSubAggregates(t, k + 1, m, n.aggregates) && GUnary(t, m, j, n.relation) && GroupParenOK(t, m);
    OperandAtFrom(t, m, j, n.relation);
    ColumnsFirst(t, pos, k, n.groupBy);
    if !(Bracketed(t, k + 1, m) && GAggregates(t, k + 2, m - 1, n.aggregates)) { AggregatesStart(t, k + 1, m, n.aggregates); }
  } else if n.sort? {
    k :| pos + 1 < k < j && GSubSorting(t, pos + 1, k, n.columns_sort) && GUnary(t, k, j, n.relation);
    UnaryFirst(t, k, j, n.relation);
    if !(Bracketed(t, pos + 1, k) && GSorting(t, pos + 2, k - 1, n.columns_sort)) {
      SortsSplit(t, pos + 1, k, n.columns_sort);
      var e :| pos + 1 < e <= k && GSortKey(t, pos + 1, e, n.columns_sort[0]) && Rest(e, k, [n.columns_sort[0]], n.columns_sort, SortsTail(t));
      var c :| pos + 1 < c <= e && GColumn(t, pos + 1, c, n.columns_sort[0].column);
    }
  } else if n.table? {
    assert GColumn(t, pos, pos + 1, ColumnRef(None, W(t, pos)));
  }
}

/** The first token of a condition */
lemma CondFirst(t: seq<Token>, i: int, j: int, c: ConditionNode)
  requires GCond(t, i, j, c)
  ensures K(t, i, TokKind.NOT) || K(t, i, TokKind.LPAREN) || K(t, i, TokKind.STRING) || K(t, i, TokKind.NUMBER) || K(t, i, TokKind.IDENTIFIER)
  decreases j - i, 3
{
  if GConjunction(t, i, j, c) { ConjFirst(t, i, j, c); }
  else {
    var k :| i < k < j - 1 && GCond(t, i, k, c.left_or) && K(t, k, TokKind.OR) && GConjunction(t, k + 1, j, c.right_or);
    CondFirst(t, i, k, c.left_or);
  }
}

lemma ConjFirst(t: seq<Token>, i: int, j: int, c: ConditionNode)
  requires GConjunction(t, i, j, c)
  ensures K(t, i, TokKind.NOT) || K(t, i, TokKind.LPAREN) || K(t, i, TokKind.STRING) || K(t, i, TokKind.NUMBER) || K(t, i, TokKind.IDENTIFIER)
  decreases j - i, 2
{
  if !GNegation(t, i, j, c) {
    var k :| i < k < j - 1 && GConjunction(t, i, k, c.left_and) && K(t, k, TokKind.AND) && GNegation(t, k + 1, j, c.right_and);
    ConjFirst(t, i, k, c.left_and);
  } else if !K(t, i, TokKind.NOT) && !K(t, i, TokKind.LPAREN) {
    assert GComparison(t, i, j, c);
    var k :| i < k < j - 1 && GValue(t, i, k, c.left_comparison) && GComparator(t, k, c.op) && GValue(t, k + 1, j, c.right_comparison);
  }
}

/** The first token of a unary expression */
lemma UnaryFirst(t: seq<Token>, k: int, m: int, u: RANode)
  requires GUnary(t, k, m, u)
  ensures K(t, k, TokKind.IDENTIFIER) || K(t, k, TokKind.LPAREN) || K(t, k, TokKind.SIGMA) || K(t, k, TokKind.PI) ||
          K(t, k, TokKind.RHO) || K(t, k, TokKind.GAMMA) || K(t, k, TokKind.TAU) || K(t, k, TokKind.DELTA)
{
  if u.group? && !K(t, k, TokKind.GAMMA) && !K(t, k, TokKind.LPAREN) {
    var kk, mm :| k < kk && kk + 1 < mm < m && GColumns(t, k, kk, u.groupBy) && K(t, kk, TokKind.GAMMA) &&
      GSubAggregates(t, kk + 1, mm, u.aggregates) && GUnary(t, mm, m, u.relation) && GroupParenOK(t, mm);
    ColumnsFirst(t, k, kk, u.groupBy);
  }
}

lemma GroupingFirst(t: seq<Token>, i: int, j: int, keys: seq<ColumnRef>, aggs: seq<AggregateExpr>)
  requires GGrouping(t, i, j, keys, aggs)
  ensures K(t, i, TokKind.IDENTIFIER) || K(t, i, TokKind.SEMICOLON)
{
  if |keys| > 0 {
    if |aggs| == 0 { ColumnsFirst(t, i, j, keys); }
    else {
      var k :| i < k < j && GColumns(t, i, k, keys) &&
        (GAggregates(t, k, j, aggs) || ((K(t, k, TokKind.SEMICOLON) || K(t, k, TokKind.COMMA)) && GAggregates(t, k + 1, j, aggs)));
      ColumnsFirst(t, i, k, keys);
    }
  } else {
    if GAggregates(t, i, j, aggs) { AggregatesStart(t, i, j, aggs); }
  }
}

// ─── Joins and expressions: what may follow ─────────────────────────────────

ghost predicate JoinOpAt(t: seq<Token>, j: int)
{
  0 <= j < |t| && t[j].kind in {TokKind.CROSS, TokKind.STAR, TokKind.NATJOIN, TokKind.JOIN, TokKind.DIVIDE,
     TokKind.LEFTJOIN, TokKind.RIGHTJOIN, TokKind.FULLJOIN, TokKind.LEFTSEMIJOIN, TokKind.RIGHTSEMIJOIN, TokKind.ANTIJOIN}
}

ghost predicate FolJ(t: seq<Token>, j: int) { FolU(t, j) && !JoinOpAt(t, j) }
ghost predicate FolI(t: seq<Token>, j: int) { FolJ(t, j) && !K(t, j, TokKind.INTERSECT) }
ghost predicate FolE(t: seq<Token>, j: int) { FolI(t, j) && !K(t, j, TokKind.UNION) && !K(t, j, TokKind.MINUS) }

/** π's subscript, ended where the operand starts (or in brackets) */
ghost predicate ColsSubF(t: seq<Token>, pos: int, j: int, cs: seq<ColumnRef>)
{
  (Bracketed(t, pos, j) && GColumns(t, pos + 1, j - 1, cs)) ||
  (!K(t, pos, TokKind.LBRACKET) && GColumns(t, pos, j, cs) && !K(t, j, TokKind.COMMA) && !K(t, j, TokKind.DOT))
}

// ─── A relation and a condition never start at the same token ───────────────

ghost predicate IsComparatorAt(t: seq<Token>, k: int)
{
  K(t, k, TokKind.EQ) || K(t, k, TokKind.NEQ) || K(t, k, TokKind.LT) || K(t, k, TokKind.GT) || K(t, k, TokKind.LTE) || K(t, k, TokKind.GTE)
}

/** The leftmost comparison of a condition (or it starts with "not") */
lemma LeftmostCmp(t: seq<Token>, x: int, z: int, c: ConditionNode) returns (c1: int, C1: ConditionNode)
  requires GCond(t, x, z, c)
  ensures K(t, x, TokKind.NOT) || GComparison(t, x, c1, C1)
  decreases z - x, 3
{
  if GConjunction(t, x, z, c) { c1, C1 := LeftmostCmpConj(t, x, z, c); }
  else {
    var k :| x < k < z - 1 && GCond(t, x, k, c.left_or) && K(t, k, TokKind.OR) && GConjunction(t, k + 1, z, c.right_or);
    c1, C1 := LeftmostCmp(t, x, k, c.left_or);
  }
}

lemma LeftmostCmpConj(t: seq<Token>, x: int, z: int, c: ConditionNode) returns (c1: int, C1: ConditionNode)
  requires GConjunction(t, x, z, c)
  ensures K(t, x, TokKind.NOT) || GComparison(t, x, c1, C1)
  decreases z - x, 2
{
  c1, C1 := z, c;
  if !GNegation(t, x, z, c) {
    var k :| x < k < z - 1 && GConjunction(t, x, k, c.left_and) && K(t, k, TokKind.AND) && GNegation(t, k + 1, z, c.right_and);
    c1, C1 := LeftmostCmpConj(t, x, k, c.left_and);
  }
}

/** The leftmost unary expression of an expression, and that what follows it may follow a unary */
lemma LeftmostUnary(t: seq<Token>, x: int, y: int, e: RANode) returns (b1: int, U1: RANode)
  requires GExpr(t, x, y, e) && FolU(t, y)
  ensures x < b1 <= y && GUnary(t, x, b1, U1) && FolU(t, b1)
  decreases y - x, 3
{
  if GInter(t, x, y, e) { b1, U1 := LeftmostUnaryInter(t, x, y, e); }
  else {
    var k :| x < k < y - 1 && GExpr(t, x, k, e.left) &&
      ((e.union? && K(t, k, TokKind.UNION)) || (e.difference? && K(t, k, TokKind.MINUS))) && GInter(t, k + 1, y, e.right);
    b1, U1 := LeftmostUnary(t, x, k, e.left);
  }
}

lemma LeftmostUnaryInter(t: seq<Token>, x: int, y: int, e: RANode) returns (b1: int, U1: RANode)
  requires GInter(t, x, y, e) && FolU(t, y)
  ensures x < b1 <= y && GUnary(t, x, b1, U1) && FolU(t, b1)
  decreases y - x, 2
{
  if GJoin(t, x, y, e) { b1, U1 := LeftmostUnaryJoin(t, x, y, e); }
  else {
    var k :| x < k < y - 1 && GInter(t, x, k, e.left) && K(t, k, TokKind.INTERSECT) && GJoin(t, k + 1, y, e.right);
    b1, U1 := LeftmostUnaryInter(t, x, k, e.left);
  }
}

lemma LeftmostUnaryJoin(t: seq<Token>, x: int, y: int, e: RANode) returns (b1: int, U1: RANode)
  requires GJoin(t, x, y, e) && FolU(t, y)
  ensures x < b1 <= y && GUnary(t, x, b1, U1) && FolU(t, b1)
  decreases y - x, 1
{
  if GUnary(t, x, y, e) { UnaryNonEmpty(t, x, y, e); b1, U1 := y, e; }
  else if e.crossProduct? || e.naturalJoin? || e.division? || e.leftSemiJoin? || e.rightSemiJoin? || e.antiJoin? {
    var k :| x < k < y - 1 && GJoin(t, x, k, e.left) && PlainJoinOp(t, k, e) && GUnary(t, k + 1, y, e.right);
    b1, U1 := LeftmostUnaryJoin(t, x, k, e.left);
  } else {
    var k, m :| x < k && k + 1 < m < y && GJoin(t, x, k, e.left) && CondJoinOp(t, k, e) &&
      GSubCond(t, k + 1, m, e.condition) && GUnary(t, m, y, e.right) && CondParenOK(t, m);
    b1, U1 := LeftmostUnaryJoin(t, x, k, e.left);
  }
}

lemma UnaryNonEmpty(t: seq<Token>, x: int, y: int, u: RANode)
  requires GUnary(t, x, y, u)
  ensures x < y
{
  if u.group? && !K(t, x, TokKind.GAMMA) && !(K(t, x, TokKind.LPAREN) && K(t, y - 1, TokKind.RPAREN) && x + 1 < y - 1 && GExpr(t, x + 1, y - 1, u)) {
    var kk, mm :| x < kk && kk + 1 < mm < y && GColumns(t, x, kk, u.groupBy) && K(t, kk, TokKind.GAMMA) &&
      GSubAggregates(t, kk + 1, mm, u.aggregates) && GUnary(t, mm, y, u.relation) && GroupParenOK(t, mm);
  }
}

lemma ColumnsFourth(t: seq<Token>, i: int, j: int, cs: seq<ColumnRef>)
  requires GColumns(t, i, j, cs) && K(t, i + 1, TokKind.DOT) && !K(t, j, TokKind.DOT)
  ensures i + 3 == j || K(t, i + 3, TokKind.COMMA)
  decreases j - i
{
  if |cs| > 1 {
    var k :| i < k < j && GColumns(t, i, k, cs[..|cs| - 1]) && K(t, k, TokKind.COMMA) && GColumn(t, k + 1, j, cs[|cs| - 1]);
    ColumnsFourth(t, i, k, cs[..|cs| - 1]);
  }
}

/** The token after the value that starts a comparison */
lemma ValueThenComparator(t: seq<Token>, x: int, k: int, v: ValueExpr)
  requires GValue(t, x, k, v) && IsComparatorAt(t, k) && K(t, x, TokKind.IDENTIFIER)
  ensures IsComparatorAt(t, x + 1) || (K(t, x + 1, TokKind.DOT) && IsComparatorAt(t, x + 3)) || CallParen(t, x + 1)
{
}

/** No span starts both a condition and a unary expression followed by what may follow it */
lemma NoCondUnary(t: seq<Token>, x: int, z: int, c: ConditionNode, b: int, u: RANode)
  requires GCond(t, x, z, c) && GUnary(t, x, b, u) && FolU(t, b)
  ensures false
  decreases |t| - x
{
  var c1, C1 := LeftmostCmp(t, x, z, c);
  var kk, mm := UnaryCases(t, x, b, u);
  if K(t, x, TokKind.NOT) { return; }
  if K(t, x, TokKind.LPAREN) && K(t, c1 - 1, TokKind.RPAREN) && x + 1 < c1 - 1 && GCond(t, x + 1, c1 - 1, C1) {
    var b1, U1 := LeftmostUnary(t, x + 1, b - 1, u);
    NoCondUnary(t, x + 1, c1 - 1, C1, b1, U1);
  } else {
    var k :| x < k < c1 - 1 && GValue(t, x, k, C1.left_comparison) && GComparator(t, k, C1.op) && GValue(t, k + 1, c1, C1.right_comparison);
    assert IsComparatorAt(t, k);
    assert K(t, x, TokKind.IDENTIFIER);
    ValueThenComparator(t, x, k, C1.left_comparison);
    if !(u.table? && b == x + 1) {
      ColumnsSecond(t, x, kk, u.groupBy);
      if K(t, x + 1, TokKind.DOT) { ColumnsFourth(t, x, kk, u.groupBy); }
    }
  }
}

// ─── Joins: the parser reads a left-nested derivation left to right ─────────

/** One join step from the operator at p: (left op [cond] right) ends at k; a condition ends at m */
ghost predicate JoinStep(t: seq<Token>, p: int, k: int, m: int, l: RANode, n: RANode)
{
  ((n.crossProduct? || n.naturalJoin? || n.division? || n.leftSemiJoin? || n.rightSemiJoin? || n.antiJoin?) &&
   n.left == l && PlainJoinOp(t, p, n) && m == p + 1 && p + 1 < k && GUnary(t, p + 1, k, n.right)) ||
  ((n.thetaJoin? || n.leftJoin? || n.rightJoin? || n.fullJoin?) &&
   n.left == l && CondJoinOp(t, p, n) && p + 1 < m < k && GSubCond(t, p + 1, m, n.condition) && GUnary(t, m, k, n.right) && CondParenOK(t, m))
}

/** The steps from (p, l) to (j, n) */
ghost predicate Spine(t: seq<Token>, p: int, l: RANode, j: int, n: RANode)
  decreases j - p
{
  (p == j && l == n) ||
  (p < j && exists k, m, n' :: p < k <= j && JoinStep(t, p, k, m, l, n') && Spine(t, k, n', j, n))
}

lemma SpineSnoc(t: seq<Token>, p: int, l: RANode, k: int, n1: RANode, j: int, m: int, n: RANode)
  requires p <= k < j && Spine(t, p, l, k, n1) && JoinStep(t, k, j, m, n1, n)
  ensures Spine(t, p, l, j, n)
  decreases k - p
{
  if p == k {
    assert Spine(t, j, n, j, n);
  } else {
    var k2, m2, n2 :| p < k2 <= k && JoinStep(t, p, k2, m2, l, n2) && Spine(t, k2, n2, k, n1);
    SpineSnoc(t, k2, n2, k, n1, j, m, n);
  }
}

lemma JoinToSpine(t: seq<Token>, i: int, j: int, n: RANode) returns (b: int, u: RANode)
  requires GJoin(t, i, j, n)
  ensures i < b <= j && GUnary(t, i, b, u) && Spine(t, b, u, j, n)
  decreases j - i
{
  if GUnary(t, i, j, n) {
    UnaryNonEmpty(t, i, j, n);
    b, u := j, n;
  } else if n.crossProduct? || n.naturalJoin? || n.division? || n.leftSemiJoin? || n.rightSemiJoin? || n.antiJoin? {
    var k :| i < k < j - 1 && GJoin(t, i, k, n.left) && PlainJoinOp(t, k, n) && GUnary(t, k + 1, j, n.right);
    b, u := JoinToSpine(t, i, k, n.left);
    assert JoinStep(t, k, j, k + 1, n.left, n);
    SpineSnoc(t, b, u, k, n.left, j, k + 1, n);
  } else {
    var k, m :| i < k && k + 1 < m < j && GJoin(t, i, k, n.left) && CondJoinOp(t, k, n) &&
      GSubCond(t, k + 1, m, n.condition) && GUnary(t, m, j, n.right) && CondParenOK(t, m);
    b, u := JoinToSpine(t, i, k, n.left);
    assert JoinStep(t, k, j, m, n.left, n);
    SpineSnoc(t, b, u, k, n.left, j, m, n);
  }
}

/** Where a spine stands: a join operator, or its end */
lemma SpineAt(t: seq<Token>, p: int, l: RANode, j: int, n: RANode)
  requires Spine(t, p, l, j, n) && FolJ(t, j)
  ensures p <= j && FolU(t, p)
  ensures p < j <==> JoinOpAt(t, p)
  ensures p == j ==> l == n
  decreases j - p
{
  if p < j {
    var k, m, n' :| p < k <= j && JoinStep(t, p, k, m, l, n') && Spine(t, k, n', j, n);
  }
}

/** The next step of a spine, with what the parser needs to read it */
lemma SpineNext(t: seq<Token>, p: int, l: RANode, j: int, n: RANode) returns (k: int, m: int, n': RANode)
  requires Spine(t, p, l, j, n) && FolJ(t, j) && p < j
  ensures p < k <= j && JoinStep(t, p, k, m, l, n') && Spine(t, k, n', j, n) && FolU(t, k)
  ensures K(t, p, TokKind.NATJOIN) || K(t, p, TokKind.JOIN) ==>
            (n'.naturalJoin? && n' == naturalJoin(l, n'.right) && !K(t, p + 1, TokKind.LBRACKET) &&
             (forall z, x {:trigger GCond(t, p + 1, z, x)} :: !GCond(t, p + 1, z, x))) ||
            (n'.thetaJoin? && n' == thetaJoin(n'.condition, l, n'.right) &&
             (K(t, p + 1, TokKind.LBRACKET) ==> Bracketed(t, p + 1, m) && GCond(t, p + 2, m - 1, n'.condition)) &&
             (!K(t, p + 1, TokKind.LBRACKET) ==> GCond(t, p + 1, m, n'.condition) && TopFol(t, m)))
  ensures K(t, p, TokKind.LEFTJOIN) || K(t, p, TokKind.RIGHTJOIN) || K(t, p, TokKind.FULLJOIN) ==>
            SubCondThenOperand(t, p + 1, m, n'.condition) &&
            (K(t, p, TokKind.LEFTJOIN) ==> n' == leftJoin(n'.condition, l, n'.right)) &&
            (K(t, p, TokKind.RIGHTJOIN) ==> n' == rightJoin(n'.condition, l, n'.right)) &&
            (K(t, p, TokKind.FULLJOIN) ==> n' == fullJoin(n'.condition, l, n'.right))
{
  k, m, n' :| p < k <= j && JoinStep(t, p, k, m, l, n') && Spine(t, k, n', j, n);
  SpineAt(t, k, n', j, n);
  if n'.naturalJoin? {
    UnaryFirst(t, p + 1, k, n'.right);
    forall z, x {:trigger GCond(t, p + 1, z, x)} ensures !GCond(t, p + 1, z, x) {
      if GCond(t, p + 1, z, x) { NoCondUnary(t, p + 1, z, x, k, n'.right); }
    }
  }
  if CondJoinOp(t, p, n') {
    UnaryStartsAny(t, m, k, n'.right);
    if K(t, p + 1, TokKind.LBRACKET) {
      if !(Bracketed(t, p + 1, m) && GCond(t, p + 2, m - 1, n'.condition)) { CondFirst(t, p + 1, m, n'.condition); }
    }
  }
}

/** "[ condition ]" from i to j */
ghost predicate BrCond(t: seq<Token>, i: int, j: int, x: ConditionNode) { Bracketed(t, i, j) && GCond(t, i + 1, j - 1, x) }

// ─── ∩ and ∪/−: the same left-to-right reading ──────────────────────────────

ghost predicate ISpine(t: seq<Token>, p: int, l: RANode, j: int, n: RANode)
  decreases j - p
{
  (p == j && l == n) ||
  (p < j && exists k, rr :: p + 1 < k <= j && K(t, p, TokKind.INTERSECT) && GJoin(t, p + 1, k, rr) && ISpine(t, k, intersect(l, rr), j, n))
}

lemma ISpineSnoc(t: seq<Token>, p: int, l: RANode, k: int, n1: RANode, j: int, rr: RANode)
  requires p <= k && k + 1 < j && ISpine(t, p, l, k, n1) && K(t, k, TokKind.INTERSECT) && GJoin(t, k + 1, j, rr)
  ensures ISpine(t, p, l, j, intersect(n1, rr))
  decreases k - p
{
  if p == k { assert ISpine(t, j, intersect(n1, rr), j, intersect(n1, rr)); }
  else {
    var k2, r2 :| p + 1 < k2 <= k && K(t, p, TokKind.INTERSECT) && GJoin(t, p + 1, k2, r2) && ISpine(t, k2, intersect(l, r2), k, n1);
    ISpineSnoc(t, k2, intersect(l, r2), k, n1, j, rr);
  }
}

lemma InterToSpine(t: seq<Token>, i: int, j: int, n: RANode) returns (b: int, u: RANode)
  requires GInter(t, i, j, n)
  ensures i < b <= j && GJoin(t, i, b, u) && ISpine(t, b, u, j, n)
  decreases j - i
{
  if GJoin(t, i, j, n) {
    var b0, u0 := JoinToSpine(t, i, j, n);
    b, u := j, n;
  } else {
    var k :| i < k < j - 1 && GInter(t, i, k, n.left) && K(t, k, TokKind.INTERSECT) && GJoin(t, k + 1, j, n.right);
    b, u := InterToSpine(t, i, k, n.left);
    ISpineSnoc(t, b, u, k, n.left, j, n.right);
  }
}

lemma ISpineAt(t: seq<Token>, p: int, l: RANode, j: int, n: RANode)
  requires ISpine(t, p, l, j, n) && FolI(t, j)
  ensures p <= j && FolJ(t, p)
  ensures p < j <==> K(t, p, TokKind.INTERSECT)
  ensures p == j ==> l == n
  decreases j - p
{
  if p < j {
    var k, rr :| p + 1 < k <= j && K(t, p, TokKind.INTERSECT) && GJoin(t, p + 1, k, rr) && ISpine(t, k, intersect(l, rr), j, n);
    ISpineAt(t, k, intersect(l, rr), j, n);
  }
}

lemma ISpineNext(t: seq<Token>, p: int, l: RANode, j: int, n: RANode) returns (k: int, rr: RANode)
  requires ISpine(t, p, l, j, n) && FolI(t, j) && p < j
  ensures p + 1 < k <= j && GJoin(t, p + 1, k, rr) && ISpine(t, k, intersect(l, rr), j, n) && FolJ(t, k)
{
  k, rr :| p + 1 < k <= j && K(t, p, TokKind.INTERSECT) && GJoin(t, p + 1, k, rr) && ISpine(t, k, intersect(l, rr), j, n);
  ISpineAt(t, k, intersect(l, rr), j, n);
}

ghost function SetOp(isUnion: bool, l: RANode, r: RANode): RANode { if isUnion then union(l, r) else difference(l, r) }

ghost predicate ESpine(t: seq<Token>, p: int, l: RANode, j: int, n: RANode)
  decreases j - p
{
  (p == j && l == n) ||
  (p < j && exists k, rr :: p + 1 < k <= j && (K(t, p, TokKind.UNION) || K(t, p, TokKind.MINUS)) && GInter(t, p + 1, k, rr) && ESpine(t, k, SetOp(K(t, p, TokKind.UNION), l, rr), j, n))
}

lemma ESpineSnoc(t: seq<Token>, p: int, l: RANode, k: int, n1: RANode, j: int, rr: RANode)
  requires p <= k && k + 1 < j && ESpine(t, p, l, k, n1) && (K(t, k, TokKind.UNION) || K(t, k, TokKind.MINUS)) && GInter(t, k + 1, j, rr)
  ensures ESpine(t, p, l, j, SetOp(K(t, k, TokKind.UNION), n1, rr))
  decreases k - p
{
  if p == k { assert ESpine(t, j, SetOp(K(t, k, TokKind.UNION), n1, rr), j, SetOp(K(t, k, TokKind.UNION), n1, rr)); }
  else {
    var k2, r2 :| p + 1 < k2 <= k && (K(t, p, TokKind.UNION) || K(t, p, TokKind.MINUS)) && GInter(t, p + 1, k2, r2) &&
       ESpine(t, k2, SetOp(K(t, p, TokKind.UNION), l, r2), k, n1);
    ESpineSnoc(t, k2, SetOp(K(t, p, TokKind.UNION), l, r2), k, n1, j, rr);
  }
}

lemma ExprToSpine(t: seq<Token>, i: int, j: int, n: RANode) returns (b: int, u: RANode)
  requires GExpr(t, i, j, n)
  ensures i < b <= j && GInter(t, i, b, u) && ESpine(t, b, u, j, n)
  decreases j - i
{
  if GInter(t, i, j, n) {
    var b0, u0 := InterToSpine(t, i, j, n);
    b, u := j, n;
  } else {
    var k :| i < k < j - 1 && GExpr(t, i, k, n.left) &&
      ((n.union? && K(t, k, TokKind.UNION)) || (n.difference? && K(t, k, TokKind.MINUS))) && GInter(t, k + 1, j, n.right);
    b, u := ExprToSpine(t, i, k, n.left);
    ESpineSnoc(t, b, u, k, n.left, j, n.right);
    assert SetOp(K(t, k, TokKind.UNION), n.left, n.right) == n;
  }
}

lemma ESpineAt(t: seq<Token>, p: int, l: RANode, j: int, n: RANode)
  requires ESpine(t, p, l, j, n) && FolE(t, j)
  ensures p <= j && FolI(t, p)
  ensures p < j <==> (K(t, p, TokKind.UNION) || K(t, p, TokKind.MINUS))
  ensures p == j ==> l == n
  decreases j - p
{
  if p < j {
    var k, rr :| p + 1 < k <= j && (K(t, p, TokKind.UNION) || K(t, p, TokKind.MINUS)) && GInter(t, p + 1, k, rr) &&
       ESpine(t, k, SetOp(K(t, p, TokKind.UNION), l, rr), j, n);
    ESpineAt(t, k, SetOp(K(t, p, TokKind.UNION), l, rr), j, n);
  }
}

lemma ESpineNext(t: seq<Token>, p: int, l: RANode, j: int, n: RANode) returns (k: int, rr: RANode)
  requires ESpine(t, p, l, j, n) && FolE(t, j) && p < j
  ensures p + 1 < k <= j && GInter(t, p + 1, k, rr) && ESpine(t, k, SetOp(K(t, p, TokKind.UNION), l, rr), j, n) && FolI(t, k)
{
  k, rr :| p + 1 < k <= j && (K(t, p, TokKind.UNION) || K(t, p, TokKind.MINUS)) && GInter(t, p + 1, k, rr) &&
     ESpine(t, k, SetOp(K(t, p, TokKind.UNION), l, rr), j, n);
  ESpineAt(t, k, SetOp(K(t, p, TokKind.UNION), l, rr), j, n);
}

// ─── Programs ───────────────────────────────────────────────────────────────

/** An expression never starts like an assignment */
lemma ExprNotAssign(t: seq<Token>, p: int, j: int, e: RANode)
  requires GExpr(t, p, j, e) && FolU(t, j)
  ensures !AssignStart(t, p)
{
  var b, u := LeftmostUnary(t, p, j, e);
  var kk, mm := UnaryCases(t, p, b, u);
  if K(t, p, TokKind.IDENTIFIER) && !(u.table? && b == p + 1) {
    ColumnsSecond(t, p, kk, u.groupBy);
  }
  if AssignStart(t, p) && !K(t, p + 1, TokKind.ASSIGN) {
    var k, ns :| GParenNames(t, p + 1, k, ns) && K(t, k, TokKind.ASSIGN);
    ParenNamesShape(t, p + 1, k, ns);
  }
}

/** What may follow a statement's expression: ";", the end, or the next statement */
lemma StatementFollow(t: seq<Token>, k: int, rest: seq<Assignment>, res: RANode)
  requires GStatements(t, k, rest, res) && !K(t, k, TokKind.GAMMA) && !K(t, k, TokKind.LPAREN)
  ensures FolE(t, k)
{
  if |rest| == 0 {
    var j :| k < j <= |t| && GExpr(t, k, j, res) && GSemis(t, j, |t|);
    var b, u := ExprStartsUnary(t, k, j, res);
    var kk, mm := UnaryCases(t, k, b, u);
  } else {
    var j, k2 :| k < j <= k2 <= |t| && GAssignment(t, k, j, rest[0]) && GSemis(t, j, k2) &&
      ((k2 == |t| && |rest| == 1 && res == RANode.table(rest[0].name)) ||
       (k2 < |t| && !K(t, k2, TokKind.SEMICOLON) && (!K(t, k2 - 1, TokKind.SEMICOLON) ==> !K(t, k2, TokKind.GAMMA) && !K(t, k2, TokKind.LPAREN)) &&
        GStatements(t, k2, rest[1..], res)));
  }
}

/** An expression followed by ";" or the end: its leftmost unary is followed by what may follow one */
lemma ExprStartsUnary(t: seq<Token>, k: int, j: int, e: RANode) returns (b: int, u: RANode)
  requires GExpr(t, k, j, e) && (j == |t| || K(t, j, TokKind.SEMICOLON))
  ensures k < b <= j && GUnary(t, k, b, u) && FolU(t, b)
{
  b, u := LeftmostUnary(t, k, j, e);
}

/** Where the parser stands in a program: before the next statement, or at the end after an assignment */
ghost predicate PState(t: seq<Token>, p: int, acc: seq<Assignment>, P: Program)
{
  (p < |t| && !K(t, p, TokKind.SEMICOLON) && |acc| <= |P.assignments| && acc == P.assignments[..|acc|] &&
   GStatements(t, p, P.assignments[|acc|..], P.result) &&
   (|acc| > 0 && !K(t, p - 1, TokKind.SEMICOLON) ==> !K(t, p, TokKind.GAMMA) && !K(t, p, TokKind.LPAREN))) ||
  (p == |t| && acc == P.assignments && |acc| > 0 && P.result == RANode.table(acc[|acc| - 1].name))
}

/** The parser skips exactly the ";"s */
lemma SemisStop(t: seq<Token>, j: int, k: int, p: int)
  requires GSemis(t, j, k) && (k == |t| || !K(t, k, TokKind.SEMICOLON))
  requires GSemis(t, j, p) && (p == |t| || !K(t, p, TokKind.SEMICOLON))
  ensures p == k
{
  if p < k { assert K(t, p, TokKind.SEMICOLON); }
  if k < p { assert K(t, k, TokKind.SEMICOLON); }
}

/** A statement that is an expression */
lemma StmtExpr(t: seq<Token>, p: int, acc: seq<Assignment>, P: Program) returns (j: int)
  requires PState(t, p, acc, P) && p < |t| && |acc| == |P.assignments|
  ensures p < j <= |t| && GExpr(t, p, j, P.result) && GSemis(t, j, |t|) && FolE(t, j) && !AssignStart(t, p)
  ensures acc == P.assignments
{
  assert P.assignments[|acc|..] == [];
  assert P.assignments[..|acc|] == P.assignments;
  assert GStatements(t, p, [], P.result);
  j :| p < j <= |t| && GExpr(t, p, j, P.result) && GSemis(t, j, |t|);
  if j < |t| { assert K(t, j, TokKind.SEMICOLON); }
  ExprNotAssign(t, p, j, P.result);
}

/** A statement that is an assignment */
lemma StmtAssign(t: seq<Token>, p: int, acc: seq<Assignment>, P: Program) returns (k': int, j: int, k: int)
  requires PState(t, p, acc, P) && p < |t| && |acc| < |P.assignments|
  ensures var a := P.assignments[|acc|];
          AssignStart(t, p) && a.name == W(t, p) && p < k' < j - 1 && K(t, k', TokKind.ASSIGN) &&
          ((a.columns.None? && k' == p + 1) || (a.columns.Some? && GParenNames(t, p + 1, k', a.columns.value))) &&
          GExpr(t, k' + 1, j, a.expr) && FolE(t, j) &&
          j <= k <= |t| && GSemis(t, j, k) && (k == |t| || !K(t, k, TokKind.SEMICOLON)) &&
          (k == j ==> k == |t| || (!K(t, k, TokKind.GAMMA) && !K(t, k, TokKind.LPAREN))) &&
          PState(t, k, acc + [a], P)
{
  var rest := P.assignments[|acc|..];
  var a := rest[0];
  assert a == P.assignments[|acc|];
  j, k :| p < j <= k <= |t| && GAssignment(t, p, j, a) && GSemis(t, j, k) &&
      ((k == |t| && |rest| == 1 && P.result == RANode.table(a.name)) ||
       (k < |t| && !K(t, k, TokKind.SEMICOLON) && (!K(t, k - 1, TokKind.SEMICOLON) ==> !K(t, k, TokKind.GAMMA) && !K(t, k, TokKind.LPAREN)) &&
        GStatements(t, k, rest[1..], P.result)));
  k' :| p < k' < j - 1 && K(t, k', TokKind.ASSIGN) &&
    ((a.columns.None? && k' == p + 1) || (a.columns.Some? && GParenNames(t, p + 1, k', a.columns.value))) &&
    GExpr(t, k' + 1, j, a.expr);
  if a.columns.Some? { ParenNamesShape(t, p + 1, k', a.columns.value); }
  assert AssignStart(t, p);
  var acc' := acc + [a];
  assert acc' == P.assignments[..|acc'|];
  if k < |t| {
    assert rest[1..] == P.assignments[|acc'|..];
    ExprLast(t, k' + 1, j, a.expr);
    assert GStatements(t, k, rest[1..], P.result);
    if j < k { assert K(t, j, TokKind.SEMICOLON); }
    else {
      assert !K(t, k - 1, TokKind.SEMICOLON);
      assert !K(t, k, TokKind.GAMMA) && !K(t, k, TokKind.LPAREN);
      StatementFollow(t, k, rest[1..], P.result);
    }
    if j < k { assert K(t, k - 1, TokKind.SEMICOLON); }
  } else {
    assert acc' == P.assignments;
    if j < k { assert K(t, j, TokKind.SEMICOLON); }
  }
}

/** A relation ends with a name or ")" */
lemma UnaryLast(t: seq<Token>, i: int, j: int, u: RANode)
  requires GUnary(t, i, j, u)
  ensures K(t, j - 1, TokKind.IDENTIFIER) || K(t, j - 1, TokKind.RPAREN)
  decreases j - i
{
  if K(t, i, TokKind.LPAREN) && K(t, j - 1, TokKind.RPAREN) && i + 1 < j - 1 && GExpr(t, i + 1, j - 1, u) {
  } else if u.table? {
  } else if u.distinct? {
    UnaryLast(t, i + 1, j, u.relation);
  } else if u.group? && !(K(t, i, TokKind.GAMMA) && exists k :: i + 1 < k < j && GSubGrouping(t, i + 1, k, u.groupBy, u.aggregates) && GUnary(t, k, j, u.relation) && GroupParenOK(t, k)) {
    var k, m :| i < k && k + 1 < m < j && GColumns(t, i, k, u.groupBy) && K(t, k, TokKind.GAMMA) &&
       GSubAggregates(t, k + 1, m, u.aggregates) && GUnary(t, m, j, u.relation) && GroupParenOK(t, m);
    UnaryLast(t, m, j, u.relation);
  } else {
    var k :| i < k < j && GUnary(t, k, j, u.relation);
    UnaryLast(t, k, j, u.relation);
  }
}

lemma ExprLast(t: seq<Token>, i: int, j: int, e: RANode)
  requires GExpr(t, i, j, e)
  ensures K(t, j - 1, TokKind.IDENTIFIER) || K(t, j - 1, TokKind.RPAREN)
  decreases j - i
{
  if GInter(t, i, j, e) { InterLast(t, i, j, e); }
  else {
    var k :| i < k < j - 1 && GExpr(t, i, k, e.left) &&
      ((e.union? && K(t, k, TokKind.UNION)) || (e.difference? && K(t, k, TokKind.MINUS))) && GInter(t, k + 1, j, e.right);
    InterLast(t, k + 1, j, e.right);
  }
}

lemma InterLast(t: seq<Token>, i: int, j: int, e: RANode)
  requires GInter(t, i, j, e)
  ensures K(t, j - 1, TokKind.IDENTIFIER) || K(t, j - 1, TokKind.RPAREN)
  decreases j - i
{
  if GJoin(t, i, j, e) { JoinLast(t, i, j, e); }
  else {
    var k :| i < k < j - 1 && GInter(t, i, k, e.left) && K(t, k, TokKind.INTERSECT) && GJoin(t, k + 1, j, e.right);
    JoinLast(t, k + 1, j, e.right);
  }
}

lemma JoinLast(t: seq<Token>, i: int, j: int, e: RANode)
  requires GJoin(t, i, j, e)
  ensures K(t, j - 1, TokKind.IDENTIFIER) || K(t, j - 1, TokKind.RPAREN)
{
  var b, u := JoinToSpine(t, i, j, e);
  SpineLast(t, b, u, j, e, i);
}

lemma SpineLast(t: seq<Token>, p: int, l: RANode, j: int, n: RANode, i: int)
  requires Spine(t, p, l, j, n) && i < p && GUnary(t, i, p, l)
  ensures K(t, j - 1, TokKind.IDENTIFIER) || K(t, j - 1, TokKind.RPAREN)
  decreases j - p
{
  if p == j { UnaryLast(t, i, p, l); }
  else {
    var k, m, n' :| p < k <= j && JoinStep(t, p, k, m, l, n') && Spine(t, k, n', j, n);
    if k == j { UnaryLast(t, m, k, n'.right); if PlainJoinOp(t, p, n') { UnaryLast(t, p + 1, k, n'.right); } }
    else {
      var k2, m2, n2 :| k < k2 <= j && JoinStep(t, k, k2, m2, n', n2) && Spine(t, k2, n2, j, n);
      SpineLastFrom(t, k, n', j, n);
    }
  }
}

lemma SpineLastFrom(t: seq<Token>, p: int, l: RANode, j: int, n: RANode)
  requires Spine(t, p, l, j, n) && p < j
  ensures K(t, j - 1, TokKind.IDENTIFIER) || K(t, j - 1, TokKind.RPAREN)
  decreases j - p
{
  var k, m, n' :| p < k <= j && JoinStep(t, p, k, m, l, n') && Spine(t, k, n', j, n);
  if k == j {
    if PlainJoinOp(t, p, n') { UnaryLast(t, p + 1, k, n'.right); } else { UnaryLast(t, m, k, n'.right); }
  } else {
    SpineLastFrom(t, k, n', j, n);
  }
}

/** After the parser reads an assignment: where it stands, given what its parts returned */
lemma AfterAssign(t: seq<Token>, q0: int, asg0: seq<Assignment>, P: Program, q: int, r: RelRes, p: int)
  requires PState(t, q0, asg0, P) && q0 < |t| && |asg0| < |P.assignments|
  requires K(t, q0 + 1, TokKind.LPAREN) ==> forall k2, ns {:trigger GParenNames(t, q0 + 1, k2, ns)} :: GParenNames(t, q0 + 1, k2, ns) ==> q == k2
  requires !K(t, q0 + 1, TokKind.LPAREN) ==> q == q0 + 1
  requires forall j, n :: GExpr(t, q + 1, j, n) && FolE(t, j) ==> r == RelRes.ok(n, j)
  requires r.ok? && GSemis(t, r.pos, p) && (p == |t| || !K(t, p, TokKind.SEMICOLON))
  ensures r.node == P.assignments[|asg0|].expr
  ensures PState(t, p, asg0 + [P.assignments[|asg0|]], P)
  ensures p == r.pos ==> p == |t| || (!K(t, p, TokKind.GAMMA) && !K(t, p, TokKind.LPAREN))
{
  var k', j, k := StmtAssign(t, q0, asg0, P);
  var a := P.assignments[|asg0|];
  if a.columns.Some? { ParenNamesShape(t, q0 + 1, k', a.columns.value); assert q == k'; }
  assert r == RelRes.ok(a.expr, j);
  SemisStop(t, j, k, p);
}

/** A statement that starts like an assignment is one */
lemma StmtIsAssign(t: seq<Token>, q0: int, asg0: seq<Assignment>, P: Program)
  requires PState(t, q0, asg0, P) && q0 < |t| && AssignStart(t, q0)
  ensures |asg0| < |P.assignments|
{
  if |asg0| >= |P.assignments| { var j := StmtExpr(t, q0, asg0, P); }
}

/** The parenthesised column names after an assignment's name parse when the derivation has them */
lemma AssignNames(t: seq<Token>, q0: int, asg0: seq<Assignment>, P: Program)
  requires PState(t, q0, asg0, P) && q0 < |t| && AssignStart(t, q0) && K(t, q0 + 1, TokKind.LPAREN)
  ensures exists k2, ns {:trigger GParenNames(t, q0 + 1, k2, ns)} :: GParenNames(t, q0 + 1, k2, ns)
{
  StmtIsAssign(t, q0, asg0, P);
  var k', j, k := StmtAssign(t, q0, asg0, P);
  assert GParenNames(t, q0 + 1, k', P.assignments[|asg0|].columns.value);
}

/** An assignment's ":=" stands where the parser looks for it, and its expression parses */
lemma AssignExpr(t: seq<Token>, q0: int, asg0: seq<Assignment>, P: Program, q: int, r: RelRes)
  requires PState(t, q0, asg0, P) && q0 < |t| && AssignStart(t, q0)
  requires K(t, q0 + 1, TokKind.LPAREN) ==> forall k2, ns {:trigger GParenNames(t, q0 + 1, k2, ns)} :: GParenNames(t, q0 + 1, k2, ns) ==> q == k2
  requires !K(t, q0 + 1, TokKind.LPAREN) ==> q == q0 + 1
  ensures |asg0| < |P.assignments| && K(t, q, TokKind.ASSIGN)
  ensures (forall j, n :: GExpr(t, q + 1, j, n) && FolE(t, j) ==> r == RelRes.ok(n, j)) ==> r.ok? && r.node == P.assignments[|asg0|].expr
{
  StmtIsAssign(t, q0, asg0, P);
  var k', j, k := StmtAssign(t, q0, asg0, P);
  var a := P.assignments[|asg0|];
  if a.columns.Some? { ParenNamesShape(t, q0 + 1, k', a.columns.value); assert q == k'; } else { assert q == k'; }
  assert GExpr(t, q + 1, j, a.expr) && FolE(t, j);
  if forall j', n :: GExpr(t, q + 1, j', n) && FolE(t, j') ==> r == RelRes.ok(n, j') {
    assert r == RelRes.ok(a.expr, j);
  }
}

/** A statement that is an expression: the parser reads it and reaches the end */
lemma ExprStmtEnd(t: seq<Token>, q0: int, asg0: seq<Assignment>, P: Program, r: RelRes, p: int)
  requires PState(t, q0, asg0, P) && q0 < |t| && !AssignStart(t, q0)
  requires forall j, n :: GExpr(t, q0, j, n) && FolE(t, j) ==> r == RelRes.ok(n, j)
  ensures r.ok? && r.node == P.result && |asg0| == |P.assignments| && asg0 == P.assignments
  ensures GSemis(t, r.pos, p) && (p == |t| || !K(t, p, TokKind.SEMICOLON)) ==> p == |t|
{
  if |asg0| < |P.assignments| { var a1, a2, a3 := StmtAssign(t, q0, asg0, P); }
  var j := StmtExpr(t, q0, asg0, P);
  if GSemis(t, r.pos, p) && (p == |t| || !K(t, p, TokKind.SEMICOLON)) { SemisStop(t, j, |t|, p); }
}
