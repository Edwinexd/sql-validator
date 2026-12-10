// The specification of the checker (engine.ts: compileProgram, checkRel, …):
// which relational-algebra programs are valid, and which resolved expression
// (RA, with columns by position) and result column names each one means.
//
// It is written from the textbook rules, operator by operator, and does not
// follow the checker's code: names are resolved by what a reference denotes,
// not by search loops, and lists are described by what they contain. The
// theorem on compileProgram is that the checker accepts exactly the programs
// this file calls valid, and returns exactly the meaning given here. With
// compileCorrect, the SQL then returns that expression's relational-algebra
// result (evalRA), under these names.
//
// Course rules that are stricter than some textbooks are marked COURSE RULE.

// ─── Columns and names ──────────────────────────────────────────────────────

// A column is a name and the relation names that may qualify it (Col).
// Identifiers compare as in SQL: ASCII letters ignore case (identEq).

/** Column i is the one reference r can mean: the same name, and, when r is qualified, a relation name of that column */
ghost predicate Denotes(cols: seq<Col>, r: ColumnRef, i: int)
{
  0 <= i < |cols| && identEq(cols[i].name, r.column) &&
  (r.table.Some? ==> exists q :: q in cols[i].quals && identEq(q, r.table.value))
}

/** The positions below n that r can mean, in order */
ghost function DenotedBelow(cols: seq<Col>, r: ColumnRef, n: nat): seq<int>
  decreases n
{
  if n == 0 then [] else DenotedBelow(cols, r, n - 1) + (if Denotes(cols, r, n - 1) then [n - 1] else [])
}

lemma DenotedFacts(cols: seq<Col>, r: ColumnRef, n: nat)
  ensures forall k :: 0 <= k < |DenotedBelow(cols, r, n)| ==> Denotes(cols, r, DenotedBelow(cols, r, n)[k]) && DenotedBelow(cols, r, n)[k] < n
{
  if n > 0 { DenotedFacts(cols, r, n - 1); }
}

/** A reference is valid when it means exactly one column (unknown and ambiguous references are not) */
ghost function SpecResolve(cols: seq<Col>, r: ColumnRef): Option<int>
  ensures SpecResolve(cols, r).Some? ==> 0 <= SpecResolve(cols, r).value < |cols|
{
  DenotedFacts(cols, r, |cols|);
  var d := DenotedBelow(cols, r, |cols|);
  if |d| == 1 then Some(d[0]) else None
}

/** References that must all be valid, as in π and γ */
ghost function SpecRefs(cols: seq<Col>, refs: seq<ColumnRef>): Option<seq<int>>
{
  if forall k :: 0 <= k < |refs| ==> SpecResolve(cols, refs[k]).Some?
  then Some(seq(|refs|, k requires 0 <= k < |refs| => SpecResolve(cols, refs[k]).value))
  else None
}

/** How many of the first n columns are called name */
ghost function OccBelow(cols: seq<Col>, name: string, n: nat): nat
  requires n <= |cols|
  decreases n
{
  if n == 0 then 0 else OccBelow(cols, name, n - 1) + (if identEq(cols[n - 1].name, name) then 1 else 0)
}

ghost function Occ(cols: seq<Col>, name: string): nat
{
  OccBelow(cols, name, |cols|)
}

/** The first column called name (used where the name occurs exactly once) */
ghost function IndexOf(cols: seq<Col>, name: string): int
  decreases |cols|
{
  if |cols| == 0 then -1
  else if identEq(cols[0].name, name) then 0
  else var k := IndexOf(cols[1..], name); if k < 0 then -1 else k + 1
}

/** The columns with new relation names (ρ S, assignments) */
ghost function Requalify(cols: seq<Col>, quals: seq<string>): seq<Col>
{
  seq(|cols|, k requires 0 <= k < |cols| => Col(cols[k].name, quals))
}

/** New columns from names, each qualified by quals */
ghost function FromNames(names: seq<string>, quals: seq<string>): seq<Col>
{
  seq(|names|, k requires 0 <= k < |names| => Col(names[k], quals))
}

// ─── Scalars and conditions ─────────────────────────────────────────────────

ghost predicate IsDigit(c: char) { 0x30 <= c as int <= 0x39 }

/** A number literal: digits, with at most one '.', which has digits on both sides */
ghost predicate SpecNumber(s: string)
{
  |s| > 0 &&
  (forall k :: 0 <= k < |s| ==> IsDigit(s[k]) || s[k] as int == 0x2e) &&
  s[0] as int != 0x2e && s[|s| - 1] as int != 0x2e &&
  (forall j, k :: 0 <= j < k < |s| && s[j] as int == 0x2e ==> s[k] as int != 0x2e)
}

ghost function SpecScalar(v: ValueExpr, cols: seq<Col>): Option<Scalar>
  decreases v
{
  match v
  case string_(s) => Some(Scalar.lit(Literal.text(s)))
  case number(s) => if SpecNumber(s) then Some(Scalar.lit(Literal.num(s))) else None
  case columnRef(r) => (match SpecResolve(cols, r) case Some(i) => Some(Scalar.col(i)) case None => None)
  case functionCall(name, args) =>
    var a := SpecArgs(args, cols);
    if a.Some? then Some(Scalar.call(name, a.value)) else None
}

/** A function's arguments: all must be valid */
ghost function SpecArgs(args: seq<ValueExpr>, cols: seq<Col>): Option<seq<Scalar>>
  decreases args
{
  if forall k :: 0 <= k < |args| ==> SpecScalar(args[k], cols).Some?
  then Some(seq(|args|, k requires 0 <= k < |args| => SpecScalar(args[k], cols).value))
  else None
}

ghost function SpecCond(c: ConditionNode, cols: seq<Col>): Option<Cond>
  decreases c
{
  match c
  case comparison(l, op, r) =>
    var a := SpecScalar(l, cols);
    var b := SpecScalar(r, cols);
    if a.Some? && b.Some? then Some(Cond.cmp(cmpOp(op), a.value, b.value)) else None
  case and(l, r) =>
    var a := SpecCond(l, cols);
    var b := SpecCond(r, cols);
    if a.Some? && b.Some? then Some(Cond.and(a.value, b.value)) else None
  case or(l, r) =>
    var a := SpecCond(l, cols);
    var b := SpecCond(r, cols);
    if a.Some? && b.Some? then Some(Cond.or(a.value, b.value)) else None
  case not(x) =>
    var a := SpecCond(x, cols);
    if a.Some? then Some(Cond.not(a.value)) else None
}

// ─── Column lists of the operators ──────────────────────────────────────────

/** ρ a→b, c→d: applied in order; each old name must mean exactly one column (unqualified) */
ghost function SpecRenames(cols: seq<Col>, maps: seq<RenameMapping>): Option<seq<Col>>
  decreases |maps|
{
  if |maps| == 0 then Some(cols)
  else match SpecResolve(cols, ColumnRef(None, maps[0].from))
    case None => None
    case Some(i) => SpecRenames(cols[i := Col(maps[0].to, cols[i].quals)], maps[1..])
}

/** γ's aggregates: COUNT(*) has no column (-1); otherwise the column must be valid. Named by its alias, else F(col) */
ghost function SpecAgg(a: AggregateExpr, cols: seq<Col>): Option<(Agg, string)>
{
  var name := if a.alias.Some? then a.alias.value
              else if a.column.column == "*" then a.func + "(*)" else a.func + "(" + a.column.column + ")";
  if a.column.column == "*" then Some((Agg(a.func, -1), name))
  else match SpecResolve(cols, a.column)
    case Some(i) => Some((Agg(a.func, i), name))
    case None => None
}

ghost function SpecAggs(aggs: seq<AggregateExpr>, cols: seq<Col>): Option<(seq<Agg>, seq<string>)>
{
  if forall k :: 0 <= k < |aggs| ==> SpecAgg(aggs[k], cols).Some?
  then Some((seq(|aggs|, k requires 0 <= k < |aggs| => SpecAgg(aggs[k], cols).value.0),
             seq(|aggs|, k requires 0 <= k < |aggs| => SpecAgg(aggs[k], cols).value.1)))
  else None
}

/** ⋈ ⋉ ⋊ ▷: a name both sides have must occur once on each side */
ghost predicate SharedOnce(l: seq<Col>, r: seq<Col>)
{
  forall j :: 0 <= j < |r| && Occ(l, r[j].name) > 0 ==> Occ(l, r[j].name) == 1 && Occ(r, r[j].name) == 1
}

/** The shared columns, in the right side's order: (its position on the left, on the right) */
ghost function SharedBelow(l: seq<Col>, r: seq<Col>, n: nat): seq<Pair>
  requires n <= |r|
  decreases n
{
  if n == 0 then []
  else SharedBelow(l, r, n - 1) + (if Occ(l, r[n - 1].name) > 0 then [Pair(IndexOf(l, r[n - 1].name), n - 1)] else [])
}

/** The right side's columns the left side does not have */
ghost function UnsharedBelow(l: seq<Col>, r: seq<Col>, n: nat): seq<int>
  requires n <= |r|
  decreases n
{
  if n == 0 then [] else UnsharedBelow(l, r, n - 1) + (if Occ(l, r[n - 1].name) == 0 then [n - 1] else [])
}

/** ∪ ∩ −: matched by name when the left names are distinct and each is on the right once; else by position */
ghost predicate ByName(l: seq<Col>, r: seq<Col>)
{
  (forall i, j :: 0 <= i < j < |l| ==> !identEq(l[i].name, l[j].name)) &&
  (forall i :: 0 <= i < |l| ==> Occ(r, l[i].name) == 1)
}

ghost function SpecAlign(l: seq<Col>, r: seq<Col>): seq<int>
{
  if ByName(l, r) then seq(|l|, i requires 0 <= i < |l| => IndexOf(r, l[i].name))
  else seq(|l|, i requires 0 <= i < |l| => i)
}

/** ÷: each divisor column must be a dividend column, by a name the dividend has once */
ghost predicate DivisorOk(l: seq<Col>, r: seq<Col>)
{
  forall j :: 0 <= j < |r| ==> Occ(l, r[j].name) == 1
}

/** The quotient's columns: the dividend's columns the divisor does not have */
ghost function QuotientBelow(l: seq<Col>, r: seq<Col>, n: nat): seq<int>
  requires n <= |l|
  decreases n
{
  if n == 0 then [] else QuotientBelow(l, r, n - 1) + (if Occ(r, l[n - 1].name) == 0 then [n - 1] else [])
}

// ─── Relations ──────────────────────────────────────────────────────────────

/** A valid relation: what it means (positional RA) and its columns */
datatype SRel = SRel(e: RA, cols: seq<Col>)

/** The last binding of a variable name, or -1 */
ghost function LastBinding(env: seq<Binding>, name: string): int
  decreases |env|
{
  if |env| == 0 then -1
  else if identEq(env[|env| - 1].name, name) then |env| - 1
  else LastBinding(env[..|env| - 1], name)
}

/** The first catalog table of that name, or -1 */
ghost function FirstTable(tables: seq<TableInfo>, name: string): int
  decreases |tables|
{
  if |tables| == 0 then -1
  else if identEq(tables[0].name, name) then 0
  else var k := FirstTable(tables[1..], name); if k < 0 then -1 else k + 1
}

/**
 * A relation expression: valid, with its meaning, or None.
 * A name is a variable (its last assignment) before it is a table; a table's
 * columns are qualified by the table's name. δ and an inner τ do not change a
 * relation (relations are sets).
 */
ghost function SpecRel(node: RANode, db: Database, env: seq<Binding>): Option<SRel>
  decreases node
{
  match node
  case table(name) =>
    var b := LastBinding(env, name);
    if 0 <= b < |env| then Some(SRel(env[b].e, env[b].cols))
    else
      var t := FirstTable(db.tables, name);
      if 0 <= t < |db.tables| then Some(SRel(RA.table(t), FromNames(db.tables[t].columns, [db.tables[t].name]))) else None
  case selection(c, rel) =>
    (match SpecRel(rel, db, env)
     case None => None
     case Some(r) => match SpecCond(c, r.cols) case None => None case Some(cc) => Some(SRel(RA.select(cc, r.e), r.cols)))
  case projection(refs, rel) =>
    (match SpecRel(rel, db, env)
     case None => None
     case Some(r) =>
       match SpecRefs(r.cols, refs)
       case None => None
       case Some(ix) => Some(SRel(RA.project(ix, r.e), SpecPickRefs(r.cols, ix))))
  case rename(maps, rel, relName, colNames) =>
    (match SpecRel(rel, db, env)
     case None => None
     case Some(r) =>
       if relName.Some? then
         if colNames.None? then Some(SRel(r.e, Requalify(r.cols, [relName.value])))
         else if |colNames.value| == |r.cols| then Some(SRel(r.e, FromNames(colNames.value, [relName.value])))
         else None
       else match SpecRenames(r.cols, maps) case None => None case Some(cs) => Some(SRel(r.e, cs)))
  case distinct(rel) => SpecRel(rel, db, env)
  case sort(_, rel) => SpecRel(rel, db, env)
  case group(keys, aggs, rel) =>
    (match SpecRel(rel, db, env)
     case None => None
     case Some(r) =>
       match SpecRefs(r.cols, keys)
       case None => None
       case Some(ks) =>
         match SpecAggs(aggs, r.cols)
         case None => None
         case Some(ag) => Some(SRel(RA.group(ks, ag.0, r.e), SpecPickRefs(r.cols, ks) + FromNames(ag.1, []))))
  case crossProduct(left, right) => SpecBinary(node, db, env)
  case naturalJoin(left, right) => SpecBinary(node, db, env)
  case thetaJoin(c, left, right) => SpecBinary(node, db, env)
  case leftJoin(c, left, right) => SpecBinary(node, db, env)
  case rightJoin(c, left, right) => SpecBinary(node, db, env)
  case fullJoin(c, left, right) => SpecBinary(node, db, env)
  case leftSemiJoin(left, right) => SpecBinary(node, db, env)
  case rightSemiJoin(left, right) => SpecBinary(node, db, env)
  case antiJoin(left, right) => SpecBinary(node, db, env)
  case union(left, right) => SpecBinary(node, db, env)
  case intersect(left, right) => SpecBinary(node, db, env)
  case difference(left, right) => SpecBinary(node, db, env)
  case division(left, right) => SpecBinary(node, db, env)
}

/** Pick, for positions that SpecRefs has checked */
ghost function SpecPickRefs(cols: seq<Col>, idx: seq<int>): seq<Col>
{
  seq(|idx|, k requires 0 <= k < |idx| => if 0 <= idx[k] < |cols| then cols[idx[k]] else Col("", []))
}

/** The binary operators: both sides valid, then how their columns combine */
ghost function SpecBinary(node: RANode, db: Database, env: seq<Binding>): Option<SRel>
  requires node.crossProduct? || node.naturalJoin? || node.thetaJoin? || node.leftJoin? || node.rightJoin? ||
           node.fullJoin? || node.leftSemiJoin? || node.rightSemiJoin? || node.antiJoin? || node.union? ||
           node.intersect? || node.difference? || node.division?
  decreases node, 0
{
  var lo := SpecRel(node.left, db, env);
  var ro := SpecRel(node.right, db, env);
  if lo.None? || ro.None? then None
  else
    var l := lo.value;
    var r := ro.value;
    match node
    case crossProduct(_, _) => Some(SRel(RA.product(l.e, r.e), l.cols + r.cols))
    case naturalJoin(_, _) =>
      // COURSE RULE: a natural join needs a shared column (write × for a product)
      if SharedOnce(l.cols, r.cols) && |SharedBelow(l.cols, r.cols, |r.cols|)| > 0
      then Some(SRel(RA.join(SharedBelow(l.cols, r.cols, |r.cols|), UnsharedBelow(l.cols, r.cols, |r.cols|), l.e, r.e),
                     SpecNaturalJoinCols(l.cols, r.cols)))
      else None
    case thetaJoin(c, _, _) => SpecJoinOn(c, l, r, None)
    case leftJoin(c, _, _) => SpecJoinOn(c, l, r, Some(OuterKind.left))
    case rightJoin(c, _, _) => SpecJoinOn(c, l, r, Some(OuterKind.right))
    case fullJoin(c, _, _) => SpecJoinOn(c, l, r, Some(OuterKind.full))
    case leftSemiJoin(_, _) =>
      if SharedOnce(l.cols, r.cols) then Some(SRel(RA.semi(false, SharedBelow(l.cols, r.cols, |r.cols|), l.e, r.e), l.cols)) else None
    case antiJoin(_, _) =>
      if SharedOnce(l.cols, r.cols) then Some(SRel(RA.semi(true, SharedBelow(l.cols, r.cols, |r.cols|), l.e, r.e), l.cols)) else None
    case rightSemiJoin(_, _) =>
      if SharedOnce(r.cols, l.cols) then Some(SRel(RA.semi(false, SharedBelow(r.cols, l.cols, |l.cols|), r.e, l.e), r.cols)) else None
    case union(_, _) => SpecSetop(SetOp.union, l, r)
    case intersect(_, _) => SpecSetop(SetOp.intersect, l, r)
    case difference(_, _) => SpecSetop(SetOp.except, l, r)
    case division(_, _) =>
      var keep := QuotientBelow(l.cols, r.cols, |l.cols|);
      if DivisorOk(l.cols, r.cols) && |keep| > 0
      then Some(SRel(RA.divide(keep, seq(|r.cols|, j requires 0 <= j < |r.cols| => Pair(IndexOf(l.cols, r.cols[j].name), j)), l.e, r.e),
                     SpecPickRefs(l.cols, keep)))
      else None
}

/**
 * The columns of l ⋈ r: the left side's, then the right side's unshared ones.
 * A shared column can be qualified by either side's relation names.
 */
ghost function SpecNaturalJoinCols(l: seq<Col>, r: seq<Col>): seq<Col>
{
  JoinLeftCols(l, r) + SpecPickRefs(r, UnsharedBelow(l, r, |r|))
}

/** The left side's columns in l ⋈ r: a shared one also gets the right column's relation names */
ghost function JoinLeftCols(l: seq<Col>, r: seq<Col>): seq<Col>
{
  seq(|l|, i requires 0 <= i < |l| =>
    if Occ(r, l[i].name) > 0 then Col(l[i].name, l[i].quals + r[IndexOfOr0(r, l[i].name)].quals) else l[i])
}

/** IndexOf, kept in range for use as an index */
ghost function IndexOfOr0(cols: seq<Col>, name: string): int
{
  var k := IndexOf(cols, name);
  if 0 <= k < |cols| then k else 0
}

/** θ-joins and outer joins: the condition is over both sides' columns */
ghost function SpecJoinOn(c: ConditionNode, l: SRel, r: SRel, kind: Option<OuterKind>): Option<SRel>
{
  match SpecCond(c, l.cols + r.cols)
  case None => None
  case Some(cc) =>
    Some(SRel(if kind.None? then RA.theta(cc, l.e, r.e) else RA.outer(kind.value, cc, l.e, r.e), l.cols + r.cols))
}

/** ∪ ∩ −: the same number of columns; the result has the left side's columns */
ghost function SpecSetop(op: SetOp, l: SRel, r: SRel): Option<SRel>
{
  if |l.cols| == |r.cols| then Some(SRel(RA.setop(op, SpecAlign(l.cols, r.cols), l.e, r.e), l.cols)) else None
}

// ─── Programs ───────────────────────────────────────────────────────────────

/** An assignment x ← E or x(a, b) ← E: a variable whose columns are qualified by x */
ghost function SpecBind(a: Assignment, db: Database, env: seq<Binding>): Option<Binding>
{
  match SpecRel(a.expr, db, env)
  case None => None
  case Some(r) =>
    if a.columns.None? then Some(Binding(a.name, r.e, Requalify(r.cols, [a.name])))
    else if |a.columns.value| == |r.cols| then Some(Binding(a.name, r.e, FromNames(a.columns.value, [a.name])))
    else None
}

/** The variables after a list of assignments, each seeing the ones before it */
ghost function SpecEnv(asg: seq<Assignment>, db: Database): Option<seq<Binding>>
  decreases |asg|
{
  if |asg| == 0 then Some([])
  else match SpecEnv(asg[..|asg| - 1], db)
    case None => None
    case Some(env) =>
      match SpecBind(asg[|asg| - 1], db, env)
      case None => None
      case Some(b) => Some(env + [b])
}

/** A top-level τ: every sort column must be valid */
ghost function SpecOrder(cols: seq<Col>, sorts: seq<SortColumn>): Option<seq<OrderKey>>
{
  if forall k :: 0 <= k < |sorts| ==> SpecResolve(cols, sorts[k].column).Some?
  then Some(seq(|sorts|, k requires 0 <= k < |sorts| => OrderKey(SpecResolve(cols, sorts[k].column).value, sorts[k].desc)))
  else None
}

/** A whole program: valid, with its expression, result column names and order, or None */
ghost function SpecProgram(p: Program, db: Database): Option<Compiled>
{
  match SpecEnv(p.assignments, db)
  case None => None
  case Some(env) =>
    var res := p.result;
    if res.sort? then
      match SpecRel(res.relation, db, env)
      case None => None
      case Some(r) =>
        match SpecOrder(r.cols, res.columns_sort)
        case None => None
        case Some(o) => Some(Compiled.ok(r.e, seq(|r.cols|, k requires 0 <= k < |r.cols| => r.cols[k].name), o))
    else
      match SpecRel(res, db, env)
      case None => None
      case Some(r) => Some(Compiled.ok(r.e, seq(|r.cols|, k requires 0 <= k < |r.cols| => r.cols[k].name), []))
}

/** The program is valid */
ghost predicate specAccepts(p: Program, db: Database) { SpecProgram(p, db).Some? }

/** What a valid program means */
ghost function specMeaning(p: Program, db: Database): Compiled
  requires specAccepts(p, db)
{
  SpecProgram(p, db).value
}
