// Proof of compileCorrect (engine.ts): the SQL returns the relational-algebra result.
// Verified together with engine.dfy (lemmascript.json: proof-files).

// ─── Equality and lists ─────────────────────────────────────────────────────

lemma ValueEqIsEq(a: Value, b: Value)
  ensures valueEq(a, b) <==> a == b
{
}

lemma RowEqIsEq(a: seq<Value>, b: seq<Value>)
  ensures rowEq(a, b) <==> a == b
  decreases |a|
{
  if |a| == |b| && |a| > 0 {
    ValueEqIsEq(a[0], b[0]);
    RowEqIsEq(a[1..], b[1..]);
    if a[0] == b[0] && a[1..] == b[1..] {
      assert a == [a[0]] + a[1..];
      assert b == [b[0]] + b[1..];
    }
  }
}

lemma ContainsIsIn(rows: seq<seq<Value>>, row: seq<Value>)
  ensures contains(rows, row) <==> row in rows
{
  if row in rows { RowEqIsEq(row, row); }
  if contains(rows, row) {
    var r :| r in rows && rowEq(r, row);
    RowEqIsEq(r, row);
  }
}

ghost predicate NoRepeats<T>(xs: seq<T>)
{
  forall i, j :: 0 <= i < j < |xs| ==> xs[i] != xs[j]
}

lemma DedupMem(rows: seq<seq<Value>>)
  ensures forall x :: x in dedup(rows) <==> x in rows
  ensures NoRepeats(dedup(rows))
  decreases |rows|
{
  if |rows| > 0 {
    DedupMem(rows[1..]);
    var rest := dedup(rows[1..]);
    ContainsIsIn(rest, rows[0]);
    assert rows == [rows[0]] + rows[1..];
  }
}

lemma ProductMem(ls: seq<seq<Value>>, rs: seq<seq<Value>>)
  ensures forall x :: x in product(ls, rs) <==> exists u, v :: u in ls && v in rs && x == u + v
  decreases |ls|
{
  if |ls| > 0 {
    ProductMem(ls[1..], rs);
    var head := seq(|rs|, i requires 0 <= i < |rs| => ls[0] + rs[i]);
    assert product(ls, rs) == head + product(ls[1..], rs);
    forall x | x in product(ls, rs)
      ensures exists u, v :: u in ls && v in rs && x == u + v
    {
      if x in head {
        var i :| 0 <= i < |rs| && head[i] == x;
        assert ls[0] in ls && rs[i] in rs && x == ls[0] + rs[i];
      } else {
        assert x in product(ls[1..], rs);
        var u, v :| u in ls[1..] && v in rs && x == u + v;
        assert u in ls;
      }
    }
    forall x | exists u, v :: u in ls && v in rs && x == u + v
      ensures x in product(ls, rs)
    {
      var u, v :| u in ls && v in rs && x == u + v;
      if u == ls[0] {
        var i :| 0 <= i < |rs| && rs[i] == v;
        assert head[i] == x;
      } else {
        assert ls == [ls[0]] + ls[1..];
        assert u in ls[1..];
      }
    }
  }
}

lemma NameEqIsEq(a: ColName, b: ColName)
  ensures nameEq(a, b) <==> a == b
{
}

lemma CountNameCons(names: seq<ColName>, x: ColName)
  requires |names| > 0
  ensures countName(names, x) == (if names[0] == x then 1 else 0) + countName(names[1..], x)
{
  NameEqIsEq(names[0], x);
}

lemma CountNameAbsent(names: seq<ColName>, x: ColName)
  requires x !in names
  ensures countName(names, x) == 0
  decreases |names|
{
  if |names| > 0 {
    CountNameCons(names, x);
    CountNameAbsent(names[1..], x);
  }
}

/** In a list of distinct names, names[i] occurs once, at i */
lemma NameUnique(names: seq<ColName>, i: int)
  requires NoRepeats(names)
  requires 0 <= i < |names|
  ensures countName(names, names[i]) == 1
  ensures indexOfName(names, names[i], 0) == i
{
  CountUnique(names, i);
  IndexFinds(names, i, 0);
}

lemma CountUnique(names: seq<ColName>, i: int)
  requires NoRepeats(names)
  requires 0 <= i < |names|
  ensures countName(names, names[i]) == 1
  decreases |names|
{
  CountNameCons(names, names[i]);
  if i == 0 {
    assert names[0] !in names[1..] by {
      forall k | 0 <= k < |names[1..]| ensures names[1..][k] != names[0] { assert names[1..][k] == names[k + 1]; }
    }
    CountNameAbsent(names[1..], names[0]);
  } else {
    assert names[1..][i - 1] == names[i];
    assert NoRepeats(names[1..]) by {
      forall a, b | 0 <= a < b < |names[1..]| ensures names[1..][a] != names[1..][b] { assert names[1..][a] == names[a + 1]; assert names[1..][b] == names[b + 1]; }
    }
    CountUnique(names[1..], i - 1);
  }
}

lemma IndexFinds(names: seq<ColName>, i: int, j: int)
  requires NoRepeats(names)
  requires 0 <= j <= i < |names|
  ensures indexOfName(names, names[i], j) == i
  decreases i - j
{
  NameEqIsEq(names[j], names[i]);
  if j < i { IndexFinds(names, i, j + 1); }
}

lemma PosNamesFacts(n: int)
  requires n >= 0
  ensures |posNames(n)| == n
  ensures forall k :: 0 <= k < n ==> posNames(n)[k] == pos(k)
  ensures NoRepeats(posNames(n))
  decreases n
{
  if n > 0 { PosNamesFacts(n - 1); }
}

lemma RangeFacts(n: int)
  requires n >= 0
  ensures |range(n)| == n
  ensures forall k :: 0 <= k < n ==> range(n)[k] == k
  decreases n
{
  if n > 0 { RangeFacts(n - 1); }
}

lemma PickRange(u: seq<Value>)
  ensures pick(u, range(|u|)) == u
{
  RangeFacts(|u|);
}

lemma NullsFacts(n: int)
  requires n >= 0
  ensures |nulls(n)| == n
  decreases n
{
  if n > 0 { NullsFacts(n - 1); }
}

// ─── Frames: generated column names resolve to the intended value ──────────

/** alias.cols[k] finds row[k] in the first frame when the alias is the first frame's */
lemma LookupHead(frames: seq<Frame>, alias: int, cols: seq<ColName>, row: seq<Value>, k: int)
  requires |frames| > 0 && frames[0] == Frame(alias, cols, row)
  requires NoRepeats(cols) && 0 <= k < |cols| && |row| == |cols|
  ensures lookup(frames, alias, cols[k]) == row[k]
{
  NameUnique(cols, k);
}

/** t<alias>.c<k> is the k-th value of the row bound to t<alias> */
lemma RefPos(frames: seq<Frame>, alias: int, row: seq<Value>, k: int)
  requires |frames| > 0 && frames[0] == Frame(alias, posNames(|row|), row)
  requires 0 <= k < |row|
  ensures evalExpr(ref(alias, k), frames) == row[k]
{
  PosNamesFacts(|row|);
  LookupHead(frames, alias, posNames(|row|), row, k);
}

/** The frames give sideRef(k) the value (u ++ v)[k] */
ghost predicate Provides(frames: seq<Frame>, u: seq<Value>, v: seq<Value>)
{
  forall k :: 0 <= k < |u| + |v| ==> evalExpr(sideRef(k, |u|, 0, 1), frames) == (u + v)[k]
}

lemma ProvidesOne(u: seq<Value>, outer: seq<Frame>)
  ensures Provides([Frame(0, posNames(|u|), u)] + outer, u, [])
{
  forall k | 0 <= k < |u|
    ensures evalExpr(sideRef(k, |u|, 0, 1), [Frame(0, posNames(|u|), u)] + outer) == (u + [])[k]
  {
    RefPos([Frame(0, posNames(|u|), u)] + outer, 0, u, k);
  }
}

/** Two frames: t1 bound to v, then t0 bound to u */
lemma ProvidesTwo(u: seq<Value>, v: seq<Value>, outer: seq<Frame>)
  ensures Provides([Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + outer, u, v)
{
  var frames := [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + outer;
  forall k | 0 <= k < |u| + |v|
    ensures evalExpr(sideRef(k, |u|, 0, 1), frames) == (u + v)[k]
  {
    if k < |u| {
      assert lookup(frames, 0, pos(k)) == lookup(frames[1..], 0, pos(k));
      RefPos(frames[1..], 0, u, k);
    } else {
      RefPos(frames, 1, v, k - |u|);
    }
  }
}

lemma ArgsOk(name: string, args: seq<Scalar>, n: int)
  requires scalarOk(Scalar.call(name, args), n)
  ensures forall i :: 0 <= i < |args| ==> scalarOk(args[i], n)
{
  var oks := seq(|args|, i_map requires 0 <= i_map < |args| => var a := args[i_map]; scalarOk(a, n));
  forall i | 0 <= i < |args| ensures scalarOk(args[i], n) {
    assert oks[i] in oks;
  }
}

lemma ScalarTrans(s: Scalar, frames: seq<Frame>, u: seq<Value>, v: seq<Value>)
  requires scalarOk(s, |u| + |v|)
  requires Provides(frames, u, v)
  ensures evalExpr(translateScalar(s, |u|, 0, 1), frames) == evalScalar(s, u + v)
{
  match s {
    case col(k) =>
    case lit(l) =>
    case call(name, args) =>
      var n := |u| + |v|;
      ArgsOk(name, args, n);
      forall i | 0 <= i < |args|
        ensures evalExpr(translateScalar(args[i], |u|, 0, 1), frames) == evalScalar(args[i], u + v)
      {
        ScalarTrans(args[i], frames, u, v);
      }
      var targs := seq(|args|, i_map requires 0 <= i_map < |args| => var a := args[i_map]; translateScalar(a, |u|, 0, 1));
      assert translateScalar(s, |u|, 0, 1) == Expr.call(name, targs);
      var lhs := seq(|targs|, i_map requires 0 <= i_map < |targs| => var a := targs[i_map]; evalExpr(a, frames));
      var rhs := seq(|args|, i_map requires 0 <= i_map < |args| => var a := args[i_map]; evalScalar(a, u + v));
      assert lhs == rhs;
      assert evalExpr(Expr.call(name, targs), frames) == callFunction(name, lhs);
      assert evalScalar(s, u + v) == callFunction(name, rhs);
  }
}

lemma CondTrans(c: Cond, frames: seq<Frame>, u: seq<Value>, v: seq<Value>, db: Database)
  requires condOk(c, |u| + |v|)
  requires Provides(frames, u, v)
  ensures evalSqlCond(translateCond(c, |u|, 0, 1), frames, db) == evalCond(c, u + v)
{
  match c {
    case cmp(op, l, r) =>
      ScalarTrans(l, frames, u, v);
      ScalarTrans(r, frames, u, v);
    case and(a, b) =>
      CondTrans(a, frames, u, v, db);
      CondTrans(b, frames, u, v, db);
    case or(a, b) =>
      CondTrans(a, frames, u, v, db);
      CondTrans(b, frames, u, v, db);
    case not(x) =>
      CondTrans(x, frames, u, v, db);
  }
}

lemma And3True(a: Truth, b: Truth)
  ensures and3(a, b).true_? <==> a.true_? && b.true_?
{
}

/**
 * pairConds(pairs, la, ra) holds exactly when x and y (the rows bound to la
 * and ra) agree on every pair.
 */
lemma PairCondsHold(pairs: seq<Pair>, la: int, ra: int, frames: seq<Frame>, x: seq<Value>, y: seq<Value>, db: Database)
  requires pairsOk(pairs, |x|, |y|)
  requires forall k :: 0 <= k < |x| ==> evalExpr(ref(la, k), frames) == x[k]
  requires forall k :: 0 <= k < |y| ==> evalExpr(ref(ra, k), frames) == y[k]
  ensures evalSqlCond(pairConds(pairs, la, ra), frames, db).true_? <==> pairsHold(x, y, pairs)
  decreases |pairs|
{
  if |pairs| > 0 {
    assert pairs[0] in pairs;
    assert pairsOk(pairs[1..], |x|, |y|) by { forall p | p in pairs[1..] ensures p in pairs { } }
    PairCondsHold(pairs[1..], la, ra, frames, x, y, db);
    And3True(evalSqlCond(SqlCond.cmp(CmpOp.eq, ref(la, pairs[0].left), ref(ra, pairs[0].right)), frames, db),
             evalSqlCond(pairConds(pairs[1..], la, ra), frames, db));
    assert pairs == [pairs[0]] + pairs[1..];
  }
}

lemma KeepCondsHold(keep: seq<int>, a: int, b: int, frames: seq<Frame>, x: seq<Value>, y: seq<Value>, db: Database)
  requires colsOk(keep, |x|) && |x| == |y|
  requires forall k :: 0 <= k < |x| ==> evalExpr(ref(a, k), frames) == x[k]
  requires forall k :: 0 <= k < |y| ==> evalExpr(ref(b, k), frames) == y[k]
  ensures evalSqlCond(keepConds(keep, a, b), frames, db).true_? <==> keysMatch(x, y, keep)
  decreases |keep|
{
  if |keep| > 0 {
    assert keep[0] in keep;
    assert colsOk(keep[1..], |x|) by { forall k | k in keep[1..] ensures k in keep { } }
    KeepCondsHold(keep[1..], a, b, frames, x, y, db);
    And3True(evalSqlCond(SqlCond.cmp(CmpOp.eq, ref(a, keep[0]), ref(b, keep[0])), frames, db),
             evalSqlCond(keepConds(keep[1..], a, b), frames, db));
    assert keep == [keep[0]] + keep[1..];
  }
}

// ─── Membership in each operator's result ───────────────────────────────────

lemma JoinMem(ls: seq<seq<Value>>, rs: seq<seq<Value>>, pairs: seq<Pair>, keep: seq<int>)
  ensures forall x :: x in evalJoin(ls, rs, pairs, keep) <==>
    exists u, v :: u in ls && v in rs && pairsHold(u, v, pairs) && x == u + pick(v, keep)
  decreases |ls|
{
  if |ls| > 0 {
    JoinMem(ls[1..], rs, pairs, keep);
    var u0 := ls[0];
    var matches := SeqFilter((v: seq<Value>) => pairsHold(u0, v, pairs), rs);
    var head := seq(|matches|, i requires 0 <= i < |matches| => u0 + pick(matches[i], keep));
    assert evalJoin(ls, rs, pairs, keep) == head + evalJoin(ls[1..], rs, pairs, keep);
    assert ls == [ls[0]] + ls[1..];
    forall x | x in evalJoin(ls, rs, pairs, keep)
      ensures exists u, v :: u in ls && v in rs && pairsHold(u, v, pairs) && x == u + pick(v, keep)
    {
      if x in head {
        var i :| 0 <= i < |matches| && head[i] == x;
        assert matches[i] in matches;
        assert u0 in ls && matches[i] in rs && pairsHold(u0, matches[i], pairs);
      } else {
        var u, v :| u in ls[1..] && v in rs && pairsHold(u, v, pairs) && x == u + pick(v, keep);
        assert u in ls;
      }
    }
    forall x | exists u, v :: u in ls && v in rs && pairsHold(u, v, pairs) && x == u + pick(v, keep)
      ensures x in evalJoin(ls, rs, pairs, keep)
    {
      var u, v :| u in ls && v in rs && pairsHold(u, v, pairs) && x == u + pick(v, keep);
      if u == u0 {
        assert v in matches;
        var i :| 0 <= i < |matches| && matches[i] == v;
        assert head[i] == x;
      } else {
        assert u in ls[1..];
      }
    }
  }
}

ghost predicate WF(db: Database)
{
  |db.rows| == |db.tables|
  && (forall t: nat :: t < |db.tables| ==> forall r: nat :: r < |db.rows[t]| ==> |db.rows[t][r]| == |db.tables[t].columns|)
  && (forall i: nat, j: nat :: i < j ==> j < |db.tables| ==> db.tables[i].name != db.tables[j].name)
  && (forall t: nat :: t < |db.tables| ==> forall i: nat, j: nat :: i < j ==> j < |db.tables[t].columns| ==> db.tables[t].columns[i] != db.tables[t].columns[j])
}

lemma PickWidth(row: seq<Value>, cols: seq<int>)
  ensures |pick(row, cols)| == |cols|
{
}

ghost predicate RowsWide(rows: seq<seq<Value>>, n: int)
{
  forall r :: r in rows ==> |r| == n
}

/** Every row of an expression's result has width(e) values */
lemma Arity(e: RA, db: Database)
  requires WF(db) && valid(e, db)
  ensures RowsWide(evalRA(e, db), width(e, db))
{
  match e {
    case table(t) => ArityTable(t, db);
    case select(c, input) => Arity(input, db);
    case project(cols, input) => ArityProject(evalRA(input, db), cols);
    case product(l, r) =>
      Arity(l, db); Arity(r, db);
      ArityProduct(evalRA(l, db), evalRA(r, db), width(l, db), width(r, db));
    case join(pairs, keep, l, r) =>
      Arity(l, db); Arity(r, db);
      ArityJoin(evalRA(l, db), evalRA(r, db), width(l, db), pairs, keep);
    case theta(c, l, r) =>
      Arity(l, db); Arity(r, db);
      ArityProduct(evalRA(l, db), evalRA(r, db), width(l, db), width(r, db));
    case outer(kind, c, l, r) =>
      Arity(l, db); Arity(r, db);
      OuterArity(kind, evalRA(l, db), evalRA(r, db), width(l, db), width(r, db), c);
    case setop(op, perm, l, r) =>
      Arity(l, db);
      AritySetop(op, evalRA(l, db), evalRA(r, db), perm);
    case semi(anti, pairs, l, r) => Arity(l, db);
    case divide(keep, pairs, l, r) => ArityDivide(evalRA(l, db), evalRA(r, db), keep, pairs);
    case group(keys, aggs, input) => GroupArity(evalRA(input, db), keys, aggs);
  }
}

lemma ArityTable(t: int, db: Database)
  requires WF(db) && 0 <= t < |db.tables|
  ensures RowsWide(evalRA(RA.table(t), db), width(RA.table(t), db))
{
  forall r | r in evalRA(RA.table(t), db) ensures |r| == width(RA.table(t), db) {
    var k :| 0 <= k < |db.rows[t]| && db.rows[t][k] == r;
  }
}

lemma ArityProject(rows: seq<seq<Value>>, cols: seq<int>)
  ensures RowsWide(seq(|rows|, i_map requires 0 <= i_map < |rows| => var r := rows[i_map]; pick(r, cols)), |cols|)
{
}

lemma ArityProduct(ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int)
  requires RowsWide(ls, wl) && RowsWide(rs, wr)
  ensures RowsWide(product(ls, rs), wl + wr)
{
  ProductMem(ls, rs);
}

lemma ArityJoin(ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, pairs: seq<Pair>, keep: seq<int>)
  requires RowsWide(ls, wl)
  ensures RowsWide(evalJoin(ls, rs, pairs, keep), wl + |keep|)
{
  JoinMem(ls, rs, pairs, keep);
}

lemma AritySetop(op: SetOp, ls: seq<seq<Value>>, rs0: seq<seq<Value>>, perm: seq<int>)
  requires RowsWide(ls, |perm|)
  ensures RowsWide(evalSetop(op, ls, rs0, perm), |perm|)
{
}

lemma ArityDivide(ls: seq<seq<Value>>, rs: seq<seq<Value>>, keep: seq<int>, pairs: seq<Pair>)
  ensures RowsWide(evalDivide(ls, rs, keep, pairs), |keep|)
{
}

lemma OuterArity(kind: OuterKind, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond)
  requires wl >= 0 && wr >= 0
  requires forall u :: u in ls ==> |u| == wl
  requires forall v :: v in rs ==> |v| == wr
  ensures forall x :: x in evalOuter(kind, ls, rs, wl, wr, c) ==> |x| == wl + wr
{
  ProductMem(ls, rs);
  NullsFacts(wl);
  NullsFacts(wr);
  var leftU := SeqFilter((u: seq<Value>) => !(exists v :: v in rs && evalCond(c, u + v).true_?), ls);
  var rightV := SeqFilter((v: seq<Value>) => !(exists u :: u in ls && evalCond(c, u + v).true_?), rs);
  forall x | x in evalOuter(kind, ls, rs, wl, wr, c) ensures |x| == wl + wr {
    var leftOnly := seq(|leftU|, i requires 0 <= i < |leftU| => leftU[i] + nulls(wr));
    var rightOnly := seq(|rightV|, i requires 0 <= i < |rightV| => nulls(wl) + rightV[i]);
    if x in leftOnly {
      var i :| 0 <= i < |leftU| && x == leftU[i] + nulls(wr);
    } else if x in rightOnly {
      var i :| 0 <= i < |rightV| && x == nulls(wl) + rightV[i];
    }
  }
}

lemma GroupArity(rows: seq<seq<Value>>, keys: seq<int>, aggs: seq<Agg>)
  ensures forall x :: x in evalGroup(rows, keys, aggs) ==> |x| == |keys| + |aggs|
{
  var set_ := dedup(rows);
  var picked := seq(|set_|, i_map requires 0 <= i_map < |set_| => var r := set_[i_map]; pick(r, keys));
  DedupMem(picked);
  var groupKeys := (if (|keys| == 0) then [[]] else dedup(picked));
  var out := evalGroup(rows, keys, aggs);
  assert |out| == |groupKeys|;
  forall x | x in out ensures |x| == |keys| + |aggs| {
    var i :| 0 <= i < |out| && x == out[i];
    if |keys| > 0 {
      assert groupKeys[i] in picked;
      var j :| 0 <= j < |picked| && picked[j] == groupKeys[i];
    }
  }
}

// ─── SELECT shapes ──────────────────────────────────────────────────────────

ghost function ItemsRow(items: seq<Item>, frames: seq<Frame>): seq<Value>
{
  seq(|items|, i_map requires 0 <= i_map < |items| => var it := items[i_map]; itemValue(it, frames, [], []))
}

ghost function ItemNames(items: seq<Item>): seq<ColName>
{
  seq(|items|, i_map requires 0 <= i_map < |items| => var it := items[i_map]; itemName(it))
}

lemma SelectColumns(s: Select, outer: seq<Frame>, db: Database)
  ensures evalSelect(s, outer, db).columns == ItemNames(s.items)
{
}

lemma OneSelectMem(s: Select, outer: seq<Frame>, db: Database, src: Rel)
  requires s.from.one? && !s.grouped
  requires src == evalSource(s.from.src, db)
  ensures forall x :: x in evalSelect(s, outer, db).rows ==>
      exists r :: r in src.rows
        && evalSqlCond(s.where, [Frame(s.from.alias, src.columns, r)] + outer, db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.alias, src.columns, r)] + outer)
  ensures forall r :: (r in src.rows
        && evalSqlCond(s.where, [Frame(s.from.alias, src.columns, r)] + outer, db).true_?) ==>
      ItemsRow(s.items, [Frame(s.from.alias, src.columns, r)] + outer) in evalSelect(s, outer, db).rows
{
  var alias := s.from.alias;
  var where := s.where;
  var items := s.items;
  var fr := evalFrom(s.from, outer, db);
  assert fr == seq(|src.rows|, i_map requires 0 <= i_map < |src.rows| => var r_2 := src.rows[i_map]; [Frame(alias, src.columns, r_2)]);
  var combos := SeqFilter((fs: seq<Frame>) => evalSqlCond(where, (fs + outer), db).true_?, fr);
  var rows := seq(|combos|, i_map requires 0 <= i_map < |combos| => var fs := combos[i_map]; seq(|items|, i_map requires 0 <= i_map < |items| => var it := items[i_map]; itemValue(it, (fs + outer), [], [])));
  assert evalSelect(s, outer, db).rows == (if s.distinct then dedup(rows) else rows);
  DedupMem(rows);
  forall x | x in evalSelect(s, outer, db).rows
    ensures exists r :: (r in src.rows && evalSqlCond(s.where, [Frame(s.from.alias, src.columns, r)] + outer, db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.alias, src.columns, r)] + outer))
  {
    assert x in rows;
    var i :| 0 <= i < |combos| && rows[i] == x;
    assert combos[i] in fr;
    var j :| 0 <= j < |fr| && fr[j] == combos[i];
    var r := src.rows[j];
    assert combos[i] == [Frame(alias, src.columns, r)];
    assert evalSqlCond(where, (combos[i] + outer), db).true_?;
    assert x == ItemsRow(items, combos[i] + outer);
  }
  forall r | r in src.rows && evalSqlCond(s.where, [Frame(s.from.alias, src.columns, r)] + outer, db).true_?
    ensures ItemsRow(s.items, [Frame(s.from.alias, src.columns, r)] + outer) in evalSelect(s, outer, db).rows
  {
    var j :| 0 <= j < |src.rows| && src.rows[j] == r;
    assert fr[j] == [Frame(alias, src.columns, r)];
    assert fr[j] in combos;
    var i :| 0 <= i < |combos| && combos[i] == fr[j];
    assert rows[i] == ItemsRow(items, fr[j] + outer);
  }
}

lemma CrossFramesMem(ls: seq<seq<Value>>, rs: seq<seq<Value>>, la: int, lc: seq<ColName>, ra: int, rc: seq<ColName>)
  ensures forall fs :: fs in crossFrames(ls, rs, la, lc, ra, rc) <==>
    exists u, v :: u in ls && v in rs && fs == [Frame(ra, rc, v), Frame(la, lc, u)]
  decreases |ls|
{
  if |ls| > 0 {
    CrossFramesMem(ls[1..], rs, la, lc, ra, rc);
    var u0 := ls[0];
    var head := seq(|rs|, i_map requires 0 <= i_map < |rs| => var v := rs[i_map]; [Frame(ra, rc, v), Frame(la, lc, u0)]);
    assert crossFrames(ls, rs, la, lc, ra, rc) == head + crossFrames(ls[1..], rs, la, lc, ra, rc);
    assert ls == [ls[0]] + ls[1..];
    forall fs | fs in crossFrames(ls, rs, la, lc, ra, rc)
      ensures exists u, v :: u in ls && v in rs && fs == [Frame(ra, rc, v), Frame(la, lc, u)]
    {
      if fs in head {
        var i :| 0 <= i < |rs| && head[i] == fs;
        assert u0 in ls && rs[i] in rs;
      } else {
        var u, v :| u in ls[1..] && v in rs && fs == [Frame(ra, rc, v), Frame(la, lc, u)];
        assert u in ls;
      }
    }
    forall fs | exists u, v :: u in ls && v in rs && fs == [Frame(ra, rc, v), Frame(la, lc, u)]
      ensures fs in crossFrames(ls, rs, la, lc, ra, rc)
    {
      var u, v :| u in ls && v in rs && fs == [Frame(ra, rc, v), Frame(la, lc, u)];
      if u == u0 {
        var i :| 0 <= i < |rs| && rs[i] == v;
        assert head[i] == fs;
      } else {
        assert u in ls[1..];
      }
    }
  }
}

lemma CrossSelectMem(s: Select, outer: seq<Frame>, db: Database, l: Rel, r: Rel)
  requires s.from.cross? && !s.grouped
  requires l == evalSource(s.from.left, db) && r == evalSource(s.from.right, db)
  ensures forall x :: x in evalSelect(s, outer, db).rows ==>
      exists u, v :: u in l.rows && v in r.rows
        && evalSqlCond(s.where, [Frame(s.from.ra, r.columns, v), Frame(s.from.la, l.columns, u)] + outer, db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.ra, r.columns, v), Frame(s.from.la, l.columns, u)] + outer)
  ensures forall u, v :: (u in l.rows && v in r.rows
        && evalSqlCond(s.where, [Frame(s.from.ra, r.columns, v), Frame(s.from.la, l.columns, u)] + outer, db).true_?) ==>
        ItemsRow(s.items, [Frame(s.from.ra, r.columns, v), Frame(s.from.la, l.columns, u)] + outer) in evalSelect(s, outer, db).rows
{
  var la := s.from.la;
  var ra := s.from.ra;
  var where := s.where;
  var items := s.items;
  var fr := evalFrom(s.from, outer, db);
  assert fr == crossFrames(l.rows, r.rows, la, l.columns, ra, r.columns);
  CrossFramesMem(l.rows, r.rows, la, l.columns, ra, r.columns);
  var combos := SeqFilter((fs: seq<Frame>) => evalSqlCond(where, (fs + outer), db).true_?, fr);
  var rows := seq(|combos|, i_map requires 0 <= i_map < |combos| => var fs := combos[i_map]; seq(|items|, i_map requires 0 <= i_map < |items| => var it := items[i_map]; itemValue(it, (fs + outer), [], [])));
  assert evalSelect(s, outer, db).rows == (if s.distinct then dedup(rows) else rows);
  DedupMem(rows);
  forall x | x in evalSelect(s, outer, db).rows
    ensures exists u, v :: (u in l.rows && v in r.rows
        && evalSqlCond(s.where, [Frame(s.from.ra, r.columns, v), Frame(s.from.la, l.columns, u)] + outer, db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.ra, r.columns, v), Frame(s.from.la, l.columns, u)] + outer))
  {
    assert x in rows;
    var i :| 0 <= i < |combos| && rows[i] == x;
    assert combos[i] in fr;
    var u, v :| u in l.rows && v in r.rows && combos[i] == [Frame(ra, r.columns, v), Frame(la, l.columns, u)];
    assert evalSqlCond(where, (combos[i] + outer), db).true_?;
    assert x == ItemsRow(items, combos[i] + outer);
  }
  forall u, v | u in l.rows && v in r.rows
        && evalSqlCond(s.where, [Frame(s.from.ra, r.columns, v), Frame(s.from.la, l.columns, u)] + outer, db).true_?
    ensures ItemsRow(s.items, [Frame(s.from.ra, r.columns, v), Frame(s.from.la, l.columns, u)] + outer) in evalSelect(s, outer, db).rows
  {
    var fs := [Frame(ra, r.columns, v), Frame(la, l.columns, u)];
    assert fs in fr;
    assert fs in combos;
    var i :| 0 <= i < |combos| && combos[i] == fs;
    assert rows[i] == ItemsRow(items, fs + outer);
  }
}

/** A one-source subquery returns some row exactly when some source row passes its WHERE */
lemma ExistsOne(s: Select, outer: seq<Frame>, db: Database, src: Rel)
  requires s.from.one? && !s.grouped
  requires src == evalSource(s.from.src, db)
  ensures |evalSelect(s, outer, db).rows| > 0 <==>
      exists r :: r in src.rows && evalSqlCond(s.where, [Frame(s.from.alias, src.columns, r)] + outer, db).true_?
{
  OneSelectMem(s, outer, db, src);
  if exists r :: r in src.rows && evalSqlCond(s.where, [Frame(s.from.alias, src.columns, r)] + outer, db).true_? {
    var r :| r in src.rows && evalSqlCond(s.where, [Frame(s.from.alias, src.columns, r)] + outer, db).true_?;
    assert ItemsRow(s.items, [Frame(s.from.alias, src.columns, r)] + outer) in evalSelect(s, outer, db).rows;
  }
  if |evalSelect(s, outer, db).rows| > 0 {
    assert evalSelect(s, outer, db).rows[0] in evalSelect(s, outer, db).rows;
  }
}

// ─── Items ──────────────────────────────────────────────────────────────────

lemma ItemsConcat(a: seq<Item>, b: seq<Item>, frames: seq<Frame>)
  ensures ItemsRow(a + b, frames) == ItemsRow(a, frames) + ItemsRow(b, frames)
  ensures ItemNames(a + b) == ItemNames(a) + ItemNames(b)
{
}

/** alias.c<from[k]> AS c<offset+k> reads pick(row, from) from the row bound to alias */
lemma PassRow(alias: int, from: seq<int>, offset: int, frames: seq<Frame>, row: seq<Value>)
  requires colsOk(from, |row|)
  requires forall k :: 0 <= k < |row| ==> evalExpr(ref(alias, k), frames) == row[k]
  ensures ItemsRow(passItems(alias, from, offset), frames) == pick(row, from)
  ensures ItemNames(passItems(alias, from, offset)) == seq(|from|, i requires 0 <= i < |from| => pos(offset + i))
  decreases |from|
{
  if |from| > 0 {
    assert from[0] in from;
    assert colsOk(from[1..], |row|) by { forall k | k in from[1..] ensures k in from { } }
    PassRow(alias, from[1..], offset + 1, frames, row);
    var head := [Item.expr(ref(alias, from[0]), pos(offset))];
    ItemsConcat(head, passItems(alias, from[1..], offset + 1), frames);
  }
}

lemma PosNamesSeq(n: int)
  requires n >= 0
  ensures posNames(n) == seq(n, i requires 0 <= i < n => pos(0 + i))
{
  PosNamesFacts(n);
}

/** Row bound to an alias with generated names: every column reads back */
lemma BoundRow(frames: seq<Frame>, alias: int, row: seq<Value>)
  requires |frames| > 0 && frames[0] == Frame(alias, posNames(|row|), row)
  ensures forall k :: 0 <= k < |row| ==> evalExpr(ref(alias, k), frames) == row[k]
{
  forall k | 0 <= k < |row| ensures evalExpr(ref(alias, k), frames) == row[k] {
    RefPos(frames, alias, row, k);
  }
}

// ─── Translation, one operator at a time ────────────────────────────────────

/** q computes the relation `rows` (as a set) of width w, under the names c0 … c<w-1> */
ghost predicate Good(q: Query, rows: seq<seq<Value>>, w: int, db: Database)
{
  w >= 0
  && evalQuery(q, db).columns == posNames(w)
  && RowsWide(rows, w)
  && (forall x :: x in evalQuery(q, db).rows ==> x in rows)
  && (forall x :: x in rows ==> x in evalQuery(q, db).rows)
}

lemma RangeOk(n: int)
  requires n >= 0
  ensures colsOk(range(n), n)
{
  RangeFacts(n);
}

/** Two frames, t1 bound to v and t0 to u: both rows read back */
lemma TwoBound(u: seq<Value>, v: seq<Value>, outer: seq<Frame>)
  ensures var frames := [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + outer;
    (forall k :: 0 <= k < |u| ==> evalExpr(ref(0, k), frames) == u[k])
    && (forall k :: 0 <= k < |v| ==> evalExpr(ref(1, k), frames) == v[k])
{
  var frames := [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + outer;
  BoundRow(frames, 1, v);
  BoundRow(frames[1..], 0, u);
  forall k | 0 <= k < |u| ensures evalExpr(ref(0, k), frames) == u[k] {
    assert lookup(frames, 0, pos(k)) == lookup(frames[1..], 0, pos(k));
  }
}

/** Three frames, t2 bound to w, t1 to s, t0 to u */
lemma ThreeBound(w: seq<Value>, s: seq<Value>, u: seq<Value>)
  ensures var frames := [Frame(2, posNames(|w|), w), Frame(1, posNames(|s|), s), Frame(0, posNames(|u|), u)];
    (forall k :: 0 <= k < |w| ==> evalExpr(ref(2, k), frames) == w[k])
    && (forall k :: 0 <= k < |s| ==> evalExpr(ref(1, k), frames) == s[k])
    && (forall k :: 0 <= k < |u| ==> evalExpr(ref(0, k), frames) == u[k])
{
  var frames := [Frame(2, posNames(|w|), w), Frame(1, posNames(|s|), s), Frame(0, posNames(|u|), u)];
  BoundRow(frames, 2, w);
  BoundRow(frames[1..], 1, s);
  BoundRow(frames[2..], 0, u);
  forall k | 0 <= k < |s| ensures evalExpr(ref(1, k), frames) == s[k] {
    assert lookup(frames, 1, pos(k)) == lookup(frames[1..], 1, pos(k));
  }
  forall k | 0 <= k < |u| ensures evalExpr(ref(0, k), frames) == u[k] {
    assert lookup(frames, 0, pos(k)) == lookup(frames[1..], 0, pos(k));
    assert lookup(frames[1..], 0, pos(k)) == lookup(frames[2..], 0, pos(k));
  }
}

lemma PassNames(alias: int, from: seq<int>, offset: int)
  ensures ItemNames(passItems(alias, from, offset)) == seq(|from|, i requires 0 <= i < |from| => pos(offset + i))
  decreases |from|
{
  if |from| > 0 {
    PassNames(alias, from[1..], offset + 1);
    ItemsConcat([Item.expr(ref(alias, from[0]), pos(offset))], passItems(alias, from[1..], offset + 1), []);
  }
}

lemma PassAllNames(w: int)
  requires w >= 0
  ensures ItemNames(passItems(0, range(w), 0)) == posNames(w)
{
  PassNames(0, range(w), 0);
  RangeFacts(w);
  PosNamesSeq(w);
}

lemma PassAll(frames: seq<Frame>, row: seq<Value>, w: int)
  requires |row| == w && w >= 0
  requires forall k :: 0 <= k < |row| ==> evalExpr(ref(0, k), frames) == row[k]
  ensures ItemsRow(passItems(0, range(w), 0), frames) == row
  ensures ItemNames(passItems(0, range(w), 0)) == posNames(w)
{
  RangeOk(w);
  PassRow(0, range(w), 0, frames, row);
  PickRange(row);
  RangeFacts(w);
  PosNamesSeq(w);
}

lemma CatalogFinds(tables: seq<TableInfo>, t: int, i: int)
  requires 0 <= i <= t < |tables|
  requires forall a: nat, b: nat :: a < b ==> b < |tables| ==> tables[a].name != tables[b].name
  ensures catalogIndex(tables, tables[t].name, i) == t
  decreases t - i
{
  if i < t {
    assert tables[i].name != tables[t].name;
    CatalogFinds(tables, t, i + 1);
  }
}

lemma TableItems(columns: seq<string>, offset: int, frames: seq<Frame>, row: seq<Value>)
  requires |frames| > 0 && frames[0] == Frame(0, nameList(columns), row)
  requires |row| == |columns| && NoRepeats(nameList(columns))
  ensures ItemNames(tableItems(columns, offset)) == seq(|columns|, i requires 0 <= i < |columns| => pos(offset + i))
  ensures forall k :: 0 <= k < |columns| ==> ItemsRow(tableItems(columns, offset), frames)[k] == row[k]
  ensures |ItemsRow(tableItems(columns, offset), frames)| == |columns|
  decreases |columns|
{
  if |columns| > 0 {
    // each item reads one column by its catalog name
    var all := tableItems(columns, offset);
    assert |all| == |columns| by { TableItemsLen(columns, offset); }
    forall k | 0 <= k < |columns|
      ensures ItemsRow(all, frames)[k] == row[k]
    {
      TableItemAt(columns, offset, k);
      assert nameList(columns)[k] == ColName.name(columns[k]);
      LookupHead(frames, 0, nameList(columns), row, k);
    }
    TableItemsNames(columns, offset);
  }
}

lemma TableItemsLen(columns: seq<string>, offset: int)
  ensures |tableItems(columns, offset)| == |columns|
  decreases |columns|
{
  if |columns| > 0 { TableItemsLen(columns[1..], offset + 1); }
}

lemma TableItemAt(columns: seq<string>, offset: int, k: int)
  requires 0 <= k < |columns|
  ensures |tableItems(columns, offset)| == |columns|
  ensures tableItems(columns, offset)[k] == Item.expr(Expr.ref(0, ColName.name(columns[k])), pos(offset + k))
  decreases |columns|
{
  TableItemsLen(columns, offset);
  if k > 0 {
    TableItemAt(columns[1..], offset + 1, k - 1);
  }
}

lemma TableItemsNames(columns: seq<string>, offset: int)
  ensures ItemNames(tableItems(columns, offset)) == seq(|columns|, i requires 0 <= i < |columns| => pos(offset + i))
  decreases |columns|
{
  TableItemsLen(columns, offset);
  forall k | 0 <= k < |columns| ensures ItemNames(tableItems(columns, offset))[k] == pos(offset + k) {
    TableItemAt(columns, offset, k);
  }
}

lemma NameListDistinct(columns: seq<string>)
  requires forall i: nat, j: nat :: i < j ==> j < |columns| ==> columns[i] != columns[j]
  ensures NoRepeats(nameList(columns))
{
}

lemma TrTable(t: int, db: Database)
  requires WF(db) && 0 <= t < |db.tables|
  ensures Good(translate(RA.table(t), db), evalRA(RA.table(t), db), width(RA.table(t), db), db)
{
  var e := RA.table(t);
  var cols := db.tables[t].columns;
  var name := db.tables[t].name;
  var items := tableItems(cols, 0);
  var s := Select(false, items, From.one(Source.table(name), 0), SqlCond.true_, false, []);
  assert translate(e, db) == Query.select(s);
  CatalogFinds(db.tables, t, 0);
  var src := Rel(nameList(cols), db.rows[t]);
  assert src == evalSource(s.from.src, db);
  NameListDistinct(cols);
  OneSelectMem(s, [], db, src);
  ArityTable(t, db);
  TableItemsNames(cols, 0);
  PosNamesSeq(|cols|);
  forall r | r in db.rows[t]
    ensures ItemsRow(items, [Frame(0, src.columns, r)] + []) == r
  {
    var k :| 0 <= k < |db.rows[t]| && db.rows[t][k] == r;
    TableItems(cols, 0, [Frame(0, src.columns, r)] + [], r);
  }
}

lemma TrSelect(c: Cond, input: RA, db: Database)
  requires Good(translate(input, db), evalRA(input, db), width(input, db), db)
  requires condOk(c, width(input, db))
  ensures Good(translate(RA.select(c, input), db), evalRA(RA.select(c, input), db), width(input, db), db)
{
  var w := width(input, db);
  var q := translate(input, db);
  var items := passItems(0, range(w), 0);
  var s := Select(false, items, From.one(Source.query(q), 0), translateCond(c, w, 0, 1), false, []);
  assert translate(RA.select(c, input), db) == Query.select(s);
  var src := evalQuery(q, db);
  assert src == evalSource(s.from.src, db);
  OneSelectMem(s, [], db, src);
  var ra := evalRA(input, db);
  forall r | r in src.rows
    ensures evalSqlCond(s.where, [Frame(0, src.columns, r)] + [], db) == evalCond(c, r)
    ensures ItemsRow(items, [Frame(0, src.columns, r)] + []) == r
  {
    assert r in ra;
    var frames := [Frame(0, posNames(|r|), r)] + [];
    ProvidesOne(r, []);
    CondTrans(c, frames, r, [], db);
    assert r + [] == r;
    BoundRow(frames, 0, r);
    PassAll(frames, r, w);
  }
  var out := evalRA(RA.select(c, input), db);
  forall x | x in out ensures x in evalQuery(translate(RA.select(c, input), db), db).rows {
    assert x in ra;
  }
  PassAllNames(w);
}

lemma TrProject(cols: seq<int>, input: RA, db: Database)
  requires Good(translate(input, db), evalRA(input, db), width(input, db), db)
  requires colsOk(cols, width(input, db))
  ensures Good(translate(RA.project(cols, input), db), evalRA(RA.project(cols, input), db), |cols|, db)
{
  var w := width(input, db);
  var q := translate(input, db);
  var items := passItems(0, cols, 0);
  var s := Select(true, items, From.one(Source.query(q), 0), SqlCond.true_, false, []);
  assert translate(RA.project(cols, input), db) == Query.select(s);
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  var src := evalQuery(q, db);
  assert src == evalSource(s.from.src, db);
  OneSelectMem(s, [], db, src);
  var ra := evalRA(input, db);
  forall r | r in src.rows
    ensures ItemsRow(s.items, [Frame(s.from.alias, src.columns, r)] + []) == pick(r, cols)
  {
    assert r in ra;
    var frames := [Frame(0, posNames(|r|), r)] + [];
    BoundRow(frames, 0, r);
    PassRow(0, cols, 0, frames, r);
  }
  var out := evalRA(RA.project(cols, input), db);
  forall x | x in out ensures x in res.rows {
    var i :| 0 <= i < |ra| && x == pick(ra[i], cols);
    assert ra[i] in src.rows;
    assert evalSqlCond(s.where, [Frame(s.from.alias, src.columns, ra[i])] + [], db).true_?;
  }
  forall x | x in res.rows ensures x in out {
    var r :| r in src.rows && evalSqlCond(s.where, [Frame(s.from.alias, src.columns, r)] + [], db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.alias, src.columns, r)] + []);
    assert r in ra;
    var i :| 0 <= i < |ra| && ra[i] == r;
    assert out[i] == x;
  }
  PassNames(0, cols, 0);
  PosNamesSeq(|cols|);
  ArityProject(ra, cols);
}

/** The left ++ right items of a two-source select read u ++ (the right columns `from` of v) */
lemma TwoRow(u: seq<Value>, v: seq<Value>, from: seq<int>)
  requires colsOk(from, |v|)
  ensures var frames := [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [];
    ItemsRow(passItems(0, range(|u|), 0) + passItems(1, from, |u|), frames) == u + pick(v, from)
{
  var frames := [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [];
  TwoBound(u, v, []);
  PassAll(frames, u, |u|);
  PassRow(1, from, |u|, frames, v);
  ItemsConcat(passItems(0, range(|u|), 0), passItems(1, from, |u|), frames);
}

lemma TwoNames(wl: int, from: seq<int>)
  requires wl >= 0
  ensures ItemNames(passItems(0, range(wl), 0) + passItems(1, from, wl)) == posNames(wl + |from|)
{
  PassAllNames(wl);
  PassNames(1, from, wl);
  ItemsConcat(passItems(0, range(wl), 0), passItems(1, from, wl), []);
  PosNamesFacts(wl);
  PosNamesFacts(wl + |from|);
}

/** Every row of res comes from a pair u, v of operand rows passing `where` */
opaque ghost predicate TwoFwd(res: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, from: seq<int>, where: SqlCond, db: Database)
{
  forall x :: x in res.rows ==>
    exists u, v :: u in ls && v in rs
      && evalSqlCond(where, [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], db).true_?
      && x == u + pick(v, from)
}

/** Every pair u, v of operand rows passing `where` gives a row of res */
opaque ghost predicate TwoBwd(res: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, from: seq<int>, where: SqlCond, db: Database)
{
  forall u, v :: (u in ls && v in rs
    && evalSqlCond(where, [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], db).true_?) ==>
    u + pick(v, from) in res.rows
}

/**
 * The shared argument of ×, ⋈ and θ: a two-source select over the operands'
 * queries ql and qr, which compute ls and rs.
 */
lemma TwoSourceRows(ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, ql: Query, qr: Query,
    from: seq<int>, where: SqlCond, db: Database, s: Select, res: Rel)
  requires Good(ql, ls, wl, db) && Good(qr, rs, wr, db)
  requires colsOk(from, wr)
  requires s == Select(false, passItems(0, range(wl), 0) + passItems(1, from, wl),
      From.cross(Source.query(ql), 0, Source.query(qr), 1), where, false, [])
  requires res == evalSelect(s, [], db)
  ensures TwoFwd(res, ls, rs, from, where, db)
  ensures TwoBwd(res, ls, rs, from, where, db)
  ensures res.columns == posNames(wl + |from|)
{
  var L := evalQuery(ql, db);
  var R := evalQuery(qr, db);
  assert L == evalSource(s.from.left, db) && R == evalSource(s.from.right, db);
  PosNamesFacts(wl);
  PosNamesFacts(wr);
  TwoSourceFwd(ls, rs, wl, from, where, db, s, res, L, R);
  TwoSourceBwd(ls, rs, wl, from, where, db, s, res, L, R);
  TwoNames(wl, from);
}

lemma TwoSourceFwd(ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, from: seq<int>, where: SqlCond, db: Database, s: Select, res: Rel, L: Rel, R: Rel)
  requires forall x :: x in L.rows ==> x in ls
  requires forall x :: x in R.rows ==> x in rs
  requires RowsWide(rs, |R.columns|) && RowsWide(ls, |L.columns|) && |L.columns| == wl
  requires L.columns == posNames(|L.columns|) && R.columns == posNames(|R.columns|)
  requires colsOk(from, |R.columns|)
  requires s.from.cross? && !s.grouped && L == evalSource(s.from.left, db) && R == evalSource(s.from.right, db)
  requires s.where == where && s.from.la == 0 && s.from.ra == 1
  requires s.items == passItems(0, range(wl), 0) + passItems(1, from, wl)
  requires res == evalSelect(s, [], db)
  ensures TwoFwd(res, ls, rs, from, where, db)
{
  CrossSelectMem(s, [], db, L, R);
  reveal TwoFwd();
  forall x | x in res.rows
    ensures exists u, v :: (u in ls && v in rs
        && evalSqlCond(where, [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], db).true_?
        && x == u + pick(v, from))
  {
    var u, v :| u in L.rows && v in R.rows
        && evalSqlCond(s.where, [Frame(s.from.ra, R.columns, v), Frame(s.from.la, L.columns, u)] + [], db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.ra, R.columns, v), Frame(s.from.la, L.columns, u)] + []);
    assert u in ls && v in rs;
    TwoRow(u, v, from);
  }
}

lemma TwoSourceBwd(ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, from: seq<int>, where: SqlCond, db: Database, s: Select, res: Rel, L: Rel, R: Rel)
  requires forall x :: x in ls ==> x in L.rows
  requires forall x :: x in rs ==> x in R.rows
  requires RowsWide(rs, |R.columns|) && RowsWide(ls, |L.columns|) && |L.columns| == wl
  requires L.columns == posNames(|L.columns|) && R.columns == posNames(|R.columns|)
  requires colsOk(from, |R.columns|)
  requires s.from.cross? && !s.grouped && L == evalSource(s.from.left, db) && R == evalSource(s.from.right, db)
  requires s.where == where && s.from.la == 0 && s.from.ra == 1
  requires s.items == passItems(0, range(wl), 0) + passItems(1, from, wl)
  requires res == evalSelect(s, [], db)
  ensures TwoBwd(res, ls, rs, from, where, db)
{
  CrossSelectMem(s, [], db, L, R);
  reveal TwoBwd();
  forall u, v | u in ls && v in rs
        && evalSqlCond(where, [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], db).true_?
    ensures u + pick(v, from) in res.rows
  {
    assert u in L.rows && v in R.rows;
    TwoRow(u, v, from);
  }
}

/** The select the translation emits for ×, ⋈ and θ */
ghost function TwoSelect(l: RA, r: RA, from: seq<int>, where: SqlCond, db: Database): Select
{
  Select(false, passItems(0, range(width(l, db)), 0) + passItems(1, from, width(l, db)),
      From.cross(Source.query(translate(l, db)), 0, Source.query(translate(r, db)), 1), where, false, [])
}

lemma TrProduct(l: RA, r: RA, db: Database)
  requires WF(db) && valid(RA.product(l, r), db)
  requires Good(translate(l, db), evalRA(l, db), width(l, db), db)
  requires Good(translate(r, db), evalRA(r, db), width(r, db), db)
  ensures Good(translate(RA.product(l, r), db), evalRA(RA.product(l, r), db), width(RA.product(l, r), db), db)
{
  var ls := evalRA(l, db);
  var rs := evalRA(r, db);
  var wr := width(r, db);
  RangeOk(wr);
  var s := TwoSelect(l, r, range(wr), SqlCond.true_, db);
  assert translate(RA.product(l, r), db) == Query.select(s);
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  TwoSourceRows(ls, rs, width(l, db), wr, translate(l, db), translate(r, db), range(wr), SqlCond.true_, db, s, res);
  RangeFacts(wr);
  var out := evalRA(RA.product(l, r), db);
  assert out == product(ls, rs);
  ProductMem(ls, rs);
  forall x | x in res.rows ensures x in out {
    reveal TwoFwd();
    var u, v :| u in ls && v in rs && x == u + pick(v, range(wr));
    PickRange(v);
  }
  forall x | x in out ensures x in res.rows {
    var u, v :| u in ls && v in rs && x == u + v;
    PickRange(v);
    reveal TwoBwd();
  }
  Arity(RA.product(l, r), db);
}

lemma TrJoin(pairs: seq<Pair>, keep: seq<int>, l: RA, r: RA, db: Database)
  requires WF(db) && valid(RA.join(pairs, keep, l, r), db)
  requires Good(translate(l, db), evalRA(l, db), width(l, db), db)
  requires Good(translate(r, db), evalRA(r, db), width(r, db), db)
  ensures Good(translate(RA.join(pairs, keep, l, r), db), evalRA(RA.join(pairs, keep, l, r), db), width(RA.join(pairs, keep, l, r), db), db)
{
  var ls := evalRA(l, db);
  var rs := evalRA(r, db);
  var where := pairConds(pairs, 0, 1);
  var s := TwoSelect(l, r, keep, where, db);
  assert translate(RA.join(pairs, keep, l, r), db) == Query.select(s);
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  TwoSourceRows(ls, rs, width(l, db), width(r, db), translate(l, db), translate(r, db), keep, where, db, s, res);
  var out := evalRA(RA.join(pairs, keep, l, r), db);
  assert out == evalJoin(ls, rs, pairs, keep);
  JoinMem(ls, rs, pairs, keep);
  forall x | x in res.rows ensures x in out {
    reveal TwoFwd();
    var u, v :| u in ls && v in rs
      && evalSqlCond(where, [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], db).true_?
      && x == u + pick(v, keep);
    JoinPairs(pairs, u, v, db);
  }
  forall x | x in out ensures x in res.rows {
    var u, v :| u in ls && v in rs && pairsHold(u, v, pairs) && x == u + pick(v, keep);
    JoinPairs(pairs, u, v, db);
    reveal TwoBwd();
  }
  Arity(RA.join(pairs, keep, l, r), db);
}

lemma JoinPairs(pairs: seq<Pair>, u: seq<Value>, v: seq<Value>, db: Database)
  requires pairsOk(pairs, |u|, |v|)
  ensures evalSqlCond(pairConds(pairs, 0, 1), [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], db).true_? <==> pairsHold(u, v, pairs)
{
  TwoBound(u, v, []);
  PairCondsHold(pairs, 0, 1, [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], u, v, db);
}

lemma TrTheta(c: Cond, l: RA, r: RA, db: Database)
  requires WF(db) && valid(RA.theta(c, l, r), db)
  requires Good(translate(l, db), evalRA(l, db), width(l, db), db)
  requires Good(translate(r, db), evalRA(r, db), width(r, db), db)
  ensures Good(translate(RA.theta(c, l, r), db), evalRA(RA.theta(c, l, r), db), width(RA.theta(c, l, r), db), db)
{
  var ls := evalRA(l, db);
  var rs := evalRA(r, db);
  var wl := width(l, db);
  var wr := width(r, db);
  RangeOk(wr);
  var where := translateCond(c, wl, 0, 1);
  var s := TwoSelect(l, r, range(wr), where, db);
  assert translate(RA.theta(c, l, r), db) == Query.select(s);
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  TwoSourceRows(ls, rs, wl, wr, translate(l, db), translate(r, db), range(wr), where, db, s, res);
  RangeFacts(wr);
  var out := evalRA(RA.theta(c, l, r), db);
  assert out == evalTheta(ls, rs, c);
  ProductMem(ls, rs);
  forall x | x in res.rows ensures x in out {
    reveal TwoFwd();
    var u, v :| u in ls && v in rs
      && evalSqlCond(where, [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], db).true_?
      && x == u + pick(v, range(wr));
    ThetaCond(c, u, v, db);
    PickRange(v);
  }
  forall x | x in out ensures x in res.rows {
    assert x in product(ls, rs);
    var u, v :| u in ls && v in rs && x == u + v;
    ThetaCond(c, u, v, db);
    PickRange(v);
    reveal TwoBwd();
  }
  Arity(RA.theta(c, l, r), db);
}

lemma ThetaCond(c: Cond, u: seq<Value>, v: seq<Value>, db: Database)
  requires condOk(c, |u| + |v|)
  ensures evalSqlCond(translateCond(c, |u|, 0, 1), [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], db) == evalCond(c, u + v)
{
  ProvidesTwo(u, v, []);
  CondTrans(c, [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [], u, v, db);
}

/** The right operand of a set operation, read in the left's column order */
lemma PermRows(qr: Query, rs: seq<seq<Value>>, wr: int, perm: seq<int>, db: Database, s: Select, res: Rel)
  requires Good(qr, rs, wr, db) && colsOk(perm, wr)
  requires s == Select(false, passItems(0, perm, 0), From.one(Source.query(qr), 0), SqlCond.true_, false, [])
  requires res == evalSelect(s, [], db)
  ensures forall x :: x in res.rows ==> exists v :: v in rs && x == pick(v, perm)
  ensures forall v :: v in rs ==> pick(v, perm) in res.rows
{
  var R := evalQuery(qr, db);
  assert R == evalSource(s.from.src, db);
  OneSelectMem(s, [], db, R);
  PosNamesFacts(wr);
  forall v | v in R.rows
    ensures ItemsRow(s.items, [Frame(s.from.alias, R.columns, v)] + []) == pick(v, perm)
  {
    assert v in rs;
    BoundRow([Frame(0, posNames(|v|), v)] + [], 0, v);
    PassRow(0, perm, 0, [Frame(0, posNames(|v|), v)] + [], v);
  }
  forall x | x in res.rows ensures exists v :: v in rs && x == pick(v, perm) {
    var v :| v in R.rows && evalSqlCond(s.where, [Frame(s.from.alias, R.columns, v)] + [], db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.alias, R.columns, v)] + []);
    assert v in rs;
  }
  forall v | v in rs ensures pick(v, perm) in res.rows {
    assert v in R.rows;
    assert evalSqlCond(s.where, [Frame(s.from.alias, R.columns, v)] + [], db).true_?;
  }
}

lemma TrSetop(op: SetOp, perm: seq<int>, l: RA, r: RA, db: Database)
  requires WF(db) && valid(RA.setop(op, perm, l, r), db)
  requires Good(translate(l, db), evalRA(l, db), width(l, db), db)
  requires Good(translate(r, db), evalRA(r, db), width(r, db), db)
  ensures Good(translate(RA.setop(op, perm, l, r), db), evalRA(RA.setop(op, perm, l, r), db), width(RA.setop(op, perm, l, r), db), db)
{
  var ls := evalRA(l, db);
  var rs := evalRA(r, db);
  var ql := translate(l, db);
  var qr := translate(r, db);
  var s := Select(false, passItems(0, perm, 0), From.one(Source.query(qr), 0), SqlCond.true_, false, []);
  var q := Query.setop(op, ql, Query.select(s));
  assert translate(RA.setop(op, perm, l, r), db) == q;
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  PermRows(qr, rs, width(r, db), perm, db, s, res);
  var rsP := seq(|rs|, i_map requires 0 <= i_map < |rs| => var v := rs[i_map]; pick(v, perm));
  assert forall x :: x in res.rows <==> x in rsP by {
    forall x | x in res.rows ensures x in rsP {
      var v :| v in rs && x == pick(v, perm);
      var i :| 0 <= i < |rs| && rs[i] == v;
      assert rsP[i] == x;
    }
    forall x | x in rsP ensures x in res.rows {
      var i :| 0 <= i < |rs| && rsP[i] == x;
      assert rs[i] in rs;
    }
  }
  var L := evalQuery(ql, db);
  var out := evalRA(RA.setop(op, perm, l, r), db);
  assert out == evalSetop(op, ls, rs, perm);
  var sql := evalQuery(q, db);
  forall u: seq<Value> ensures contains(res.rows, u) <==> contains(rsP, u) {
    ContainsIsIn(res.rows, u);
    ContainsIsIn(rsP, u);
  }
  if op.union? {
    DedupMem(L.rows + res.rows);
  } else if op.intersect? {
    DedupMem(SeqFilter((u: seq<Value>) => contains(res.rows, u), L.rows));
  } else {
    DedupMem(SeqFilter((u: seq<Value>) => !(contains(res.rows, u)), L.rows));
  }
  Arity(RA.setop(op, perm, l, r), db);
}

/** Two lists with the same members, and predicates agreeing on them: the same existentials */
lemma ExistsBridge<T>(A: seq<T>, B: seq<T>, P: T -> bool, Q: T -> bool)
  requires forall x :: x in A ==> x in B
  requires forall x :: x in B ==> x in A
  requires forall x :: x in A ==> P(x) == Q(x)
  ensures (exists x :: x in A && P(x)) <==> (exists x :: x in B && Q(x))
{
  if exists x :: x in B && Q(x) {
    var x :| x in B && Q(x);
    assert x in A && P(x);
  }
}

/** [NOT] EXISTS over a one-source subquery on t1, correlated with the row u bound to t0 */
lemma SemiWhere(anti: bool, pairs: seq<Pair>, qr: Query, R: Rel, rs: seq<seq<Value>>, wr: int, u: seq<Value>, db: Database)
  requires wr >= 0 && R == evalQuery(qr, db) && R.columns == posNames(wr)
  requires forall x :: x in R.rows ==> x in rs
  requires forall x :: x in rs ==> x in R.rows
  requires RowsWide(rs, wr) && pairsOk(pairs, |u|, wr)
  ensures var inner := Select(false, [], From.one(Source.query(qr), 1), pairConds(pairs, 0, 1), false, []);
    evalSqlCond(SqlCond.exists_(anti, inner), [Frame(0, posNames(|u|), u)] + [], db).true_? <==>
      ((exists v :: v in rs && pairsHold(u, v, pairs)) != anti)
{
  var inner := Select(false, [], From.one(Source.query(qr), 1), pairConds(pairs, 0, 1), false, []);
  assert R == evalSource(inner.from.src, db);
  var F := [Frame(0, posNames(|u|), u)] + [];
  var found := |evalSelect(inner, F, db).rows| > 0;
  assert evalSqlCond(SqlCond.exists_(anti, inner), F, db) == (if found != anti then Truth.true_ else Truth.false_);
  ExistsOne(inner, F, db, R);
  PosNamesFacts(wr);
  var P := (v: seq<Value>) => evalSqlCond(inner.where, [Frame(inner.from.alias, R.columns, v)] + F, db).true_?;
  var Q := (v: seq<Value>) => pairsHold(u, v, pairs);
  forall v | v in R.rows ensures P(v) == Q(v) {
    assert v in rs;
    assert [Frame(inner.from.alias, R.columns, v)] + F == [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + [];
    JoinPairs(pairs, u, v, db);
  }
  ExistsBridge(R.rows, rs, P, Q);
}

lemma TrSemi(anti: bool, pairs: seq<Pair>, l: RA, r: RA, db: Database)
  requires WF(db) && valid(RA.semi(anti, pairs, l, r), db)
  requires Good(translate(l, db), evalRA(l, db), width(l, db), db)
  requires Good(translate(r, db), evalRA(r, db), width(r, db), db)
  ensures Good(translate(RA.semi(anti, pairs, l, r), db), evalRA(RA.semi(anti, pairs, l, r), db), width(RA.semi(anti, pairs, l, r), db), db)
{
  var ls := evalRA(l, db);
  var rs := evalRA(r, db);
  var wl := width(l, db);
  var ql := translate(l, db);
  var qr := translate(r, db);
  var inner := Select(false, [], From.one(Source.query(qr), 1), pairConds(pairs, 0, 1), false, []);
  var s := Select(false, passItems(0, range(wl), 0), From.one(Source.query(ql), 0), SqlCond.exists_(anti, inner), false, []);
  assert translate(RA.semi(anti, pairs, l, r), db) == Query.select(s);
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  var L := evalQuery(ql, db);
  assert L == evalSource(s.from.src, db);
  OneSelectMem(s, [], db, L);
  PosNamesFacts(wl);
  var out := evalRA(RA.semi(anti, pairs, l, r), db);
  assert out == evalSemi(anti, ls, rs, pairs);
  forall u | u in L.rows
    ensures evalSqlCond(s.where, [Frame(s.from.alias, L.columns, u)] + [], db).true_? <==> ((exists v :: v in rs && pairsHold(u, v, pairs)) != anti)
    ensures ItemsRow(s.items, [Frame(s.from.alias, L.columns, u)] + []) == u
  {
    assert u in ls;
    SemiWhere(anti, pairs, qr, evalQuery(qr, db), rs, width(r, db), u, db);
    BoundRow([Frame(0, posNames(|u|), u)] + [], 0, u);
    PassAll([Frame(0, posNames(|u|), u)] + [], u, wl);
  }
  forall x | x in res.rows ensures x in out {
    var u :| u in L.rows && evalSqlCond(s.where, [Frame(s.from.alias, L.columns, u)] + [], db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.alias, L.columns, u)] + []);
    assert u in ls;
  }
  forall x | x in out ensures x in res.rows {
    assert x in ls;
    assert x in L.rows;
  }
  PassAllNames(wl);
  Arity(RA.semi(anti, pairs, l, r), db);
}

// ─── Division ───────────────────────────────────────────────────────────────

ghost function DivInnermost(ql: Query, keep: seq<int>, pairs: seq<Pair>): Select
{
  Select(false, [], From.one(Source.query(ql), 2), SqlCond.and(keepConds(keep, 2, 0), pairConds(pairs, 2, 1)), false, [])
}

ghost function DivMiddle(ql: Query, qr: Query, keep: seq<int>, pairs: seq<Pair>): Select
{
  Select(false, [], From.one(Source.query(qr), 1), SqlCond.exists_(true, DivInnermost(ql, keep, pairs)), false, [])
}

/** The innermost NOT EXISTS: no dividend row w agrees with u on keep and with s on the pairs */
lemma DivInnerWhere(ql: Query, L: Rel, ls: seq<seq<Value>>, wl: int, wr: int, keep: seq<int>, pairs: seq<Pair>,
    s: seq<Value>, u: seq<Value>, db: Database)
  requires wl >= 0 && L == evalQuery(ql, db) && L.columns == posNames(wl)
  requires forall x :: x in L.rows ==> x in ls
  requires forall x :: x in ls ==> x in L.rows
  requires RowsWide(ls, wl) && |u| == wl && |s| == wr
  requires colsOk(keep, wl) && pairsOk(pairs, wl, wr)
  ensures evalSqlCond(SqlCond.exists_(true, DivInnermost(ql, keep, pairs)),
      [Frame(1, posNames(|s|), s)] + ([Frame(0, posNames(|u|), u)] + []), db).true_? <==>
    !(exists w :: w in ls && keysMatch(w, u, keep) && pairsHold(w, s, pairs))
{
  var inner := DivInnermost(ql, keep, pairs);
  assert L == evalSource(inner.from.src, db);
  var G := [Frame(1, posNames(|s|), s)] + ([Frame(0, posNames(|u|), u)] + []);
  var found := |evalSelect(inner, G, db).rows| > 0;
  assert evalSqlCond(SqlCond.exists_(true, inner), G, db) == (if found != true then Truth.true_ else Truth.false_);
  ExistsOne(inner, G, db, L);
  PosNamesFacts(wl);
  var P := (w: seq<Value>) => evalSqlCond(inner.where, [Frame(inner.from.alias, L.columns, w)] + G, db).true_?;
  var Q := (w: seq<Value>) => keysMatch(w, u, keep) && pairsHold(w, s, pairs);
  forall w | w in L.rows ensures P(w) == Q(w) {
    assert w in ls;
    var H := [Frame(inner.from.alias, L.columns, w)] + G;
    assert H == [Frame(2, posNames(|w|), w), Frame(1, posNames(|s|), s), Frame(0, posNames(|u|), u)];
    ThreeBound(w, s, u);
    KeepCondsHold(keep, 2, 0, H, w, u, db);
    PairCondsHold(pairs, 2, 1, H, w, s, db);
    And3True(evalSqlCond(keepConds(keep, 2, 0), H, db), evalSqlCond(pairConds(pairs, 2, 1), H, db));
  }
  ExistsBridge(L.rows, ls, P, Q);
}

/** The outer NOT EXISTS: every divisor row s has a matching dividend row */
lemma DivWhere(ql: Query, qr: Query, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int,
    keep: seq<int>, pairs: seq<Pair>, u: seq<Value>, db: Database)
  requires wl >= 0 && wr >= 0
  requires L == evalQuery(ql, db) && L.columns == posNames(wl) && R == evalQuery(qr, db) && R.columns == posNames(wr)
  requires forall x :: x in L.rows ==> x in ls
  requires forall x :: x in ls ==> x in L.rows
  requires forall x :: x in R.rows ==> x in rs
  requires forall x :: x in rs ==> x in R.rows
  requires RowsWide(ls, wl) && RowsWide(rs, wr) && |u| == wl
  requires colsOk(keep, wl) && pairsOk(pairs, wl, wr)
  ensures evalSqlCond(SqlCond.exists_(true, DivMiddle(ql, qr, keep, pairs)), [Frame(0, posNames(|u|), u)] + [], db).true_? <==>
    SeqAll(rs, (s: seq<Value>) => (exists w :: w in ls && (keysMatch(w, u, keep) && pairsHold(w, s, pairs))))
{
  var middle := DivMiddle(ql, qr, keep, pairs);
  assert R == evalSource(middle.from.src, db);
  var F := [Frame(0, posNames(|u|), u)] + [];
  var found := |evalSelect(middle, F, db).rows| > 0;
  assert evalSqlCond(SqlCond.exists_(true, middle), F, db) == (if found != true then Truth.true_ else Truth.false_);
  ExistsOne(middle, F, db, R);
  PosNamesFacts(wr);
  var P := (s: seq<Value>) => evalSqlCond(middle.where, [Frame(middle.from.alias, R.columns, s)] + F, db).true_?;
  var Q := (s: seq<Value>) => !(exists w :: w in ls && keysMatch(w, u, keep) && pairsHold(w, s, pairs));
  forall s | s in R.rows ensures P(s) == Q(s) {
    assert s in rs;
    DivInnerWhere(ql, L, ls, wl, wr, keep, pairs, s, u, db);
  }
  ExistsBridge(R.rows, rs, P, Q);
}

lemma {:isolate_assertions} DivRows(ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, ql: Query, qr: Query,
    keep: seq<int>, pairs: seq<Pair>, db: Database, s: Select, res: Rel, out: seq<seq<Value>>)
  requires Good(ql, ls, wl, db) && Good(qr, rs, wr, db)
  requires colsOk(keep, wl) && pairsOk(pairs, wl, wr)
  requires s == Select(true, passItems(0, keep, 0), From.one(Source.query(ql), 0), SqlCond.exists_(true, DivMiddle(ql, qr, keep, pairs)), false, [])
  requires res == evalSelect(s, [], db)
  requires out == evalDivide(ls, rs, keep, pairs)
  ensures forall x :: x in res.rows ==> x in out
  ensures forall x :: x in out ==> x in res.rows
  ensures res.columns == posNames(|keep|)
{
  var L := evalQuery(ql, db);
  var R := evalQuery(qr, db);
  assert L == evalSource(s.from.src, db);
  OneSelectMem(s, [], db, L);
  PosNamesFacts(wl);
  var keepRow := (u: seq<Value>) => SeqAll(rs, (s: seq<Value>) => (exists w :: w in ls && (keysMatch(w, u, keep) && pairsHold(w, s, pairs))));
  forall u | u in L.rows
    ensures evalSqlCond(s.where, [Frame(s.from.alias, L.columns, u)] + [], db).true_? <==> keepRow(u)
    ensures ItemsRow(s.items, [Frame(s.from.alias, L.columns, u)] + []) == pick(u, keep)
  {
    assert u in ls;
    DivWhere(ql, qr, L, R, ls, rs, wl, wr, keep, pairs, u, db);
    BoundRow([Frame(0, posNames(|u|), u)] + [], 0, u);
    PassRow(0, keep, 0, [Frame(0, posNames(|u|), u)] + [], u);
  }
  var kept := SeqFilter(keepRow, ls);
  assert out == seq(|kept|, i_map requires 0 <= i_map < |kept| => var u_2 := kept[i_map]; pick(u_2, keep));
  forall x | x in res.rows ensures x in out {
    var u :| u in L.rows && evalSqlCond(s.where, [Frame(s.from.alias, L.columns, u)] + [], db).true_?
        && x == ItemsRow(s.items, [Frame(s.from.alias, L.columns, u)] + []);
    assert u in kept;
    var i :| 0 <= i < |kept| && kept[i] == u;
    assert out[i] == x;
  }
  forall x | x in out ensures x in res.rows {
    var i :| 0 <= i < |kept| && out[i] == x;
    assert kept[i] in L.rows;
    assert evalSqlCond(s.where, [Frame(s.from.alias, L.columns, kept[i])] + [], db).true_?;
  }
  PassNames(0, keep, 0);
  PosNamesSeq(|keep|);
}

lemma TrDivide(keep: seq<int>, pairs: seq<Pair>, l: RA, r: RA, db: Database)
  requires WF(db) && valid(RA.divide(keep, pairs, l, r), db)
  requires Good(translate(l, db), evalRA(l, db), width(l, db), db)
  requires Good(translate(r, db), evalRA(r, db), width(r, db), db)
  ensures Good(translate(RA.divide(keep, pairs, l, r), db), evalRA(RA.divide(keep, pairs, l, r), db), width(RA.divide(keep, pairs, l, r), db), db)
{
  var ql := translate(l, db);
  var qr := translate(r, db);
  var s := Select(true, passItems(0, keep, 0), From.one(Source.query(ql), 0), SqlCond.exists_(true, DivMiddle(ql, qr, keep, pairs)), false, []);
  assert translate(RA.divide(keep, pairs, l, r), db) == Query.select(s);
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  DivRows(evalRA(l, db), evalRA(r, db), width(l, db), width(r, db), ql, qr, keep, pairs, db, s, res, evalRA(RA.divide(keep, pairs, l, r), db));
  Arity(RA.divide(keep, pairs, l, r), db);
}

// ─── Outer joins ────────────────────────────────────────────────────────────

lemma FilterAllTrue<T(!new)>(p: T -> bool, xs: seq<T>)
  requires forall x :: x in xs ==> p(x)
  ensures SeqFilter(p, xs) == xs
  decreases |xs|
{
  if |xs| > 0 {
    FilterAllTrue(p, xs[1..]);
    assert xs == [xs[0]] + xs[1..];
  }
}

/** No right row v (of R) matches u under `on`, exactly when no RA row matches under c */
lemma NoMatchLeft(c: Cond, on: SqlCond, R: Rel, rs: seq<seq<Value>>, wr: int, u: seq<Value>, db: Database)
  requires wr >= 0 && R.columns == posNames(wr) && on == translateCond(c, |u|, 0, 1)
  requires forall x :: x in R.rows ==> x in rs
  requires forall x :: x in rs ==> x in R.rows
  requires RowsWide(rs, wr) && condOk(c, |u| + wr)
  ensures (exists v :: v in R.rows && evalSqlCond(on, [Frame(1, R.columns, v), Frame(0, posNames(|u|), u)] + [], db).true_?)
      <==> (exists v :: v in rs && evalCond(c, u + v).true_?)
{
  var P := (v: seq<Value>) => evalSqlCond(on, [Frame(1, R.columns, v), Frame(0, posNames(|u|), u)] + [], db).true_?;
  var Q := (v: seq<Value>) => evalCond(c, u + v).true_?;
  forall v | v in R.rows ensures P(v) == Q(v) {
    assert v in rs;
    ThetaCond(c, u, v, db);
  }
  ExistsBridge(R.rows, rs, P, Q);
}

lemma NoMatchRight(c: Cond, on: SqlCond, L: Rel, ls: seq<seq<Value>>, wl: int, v: seq<Value>, db: Database)
  requires wl >= 0 && L.columns == posNames(wl) && on == translateCond(c, wl, 0, 1)
  requires forall x :: x in L.rows ==> x in ls
  requires forall x :: x in ls ==> x in L.rows
  requires RowsWide(ls, wl) && condOk(c, wl + |v|)
  ensures (exists u :: u in L.rows && evalSqlCond(on, [Frame(1, posNames(|v|), v), Frame(0, L.columns, u)] + [], db).true_?)
      <==> (exists u :: u in ls && evalCond(c, u + v).true_?)
{
  var P := (u: seq<Value>) => evalSqlCond(on, [Frame(1, posNames(|v|), v), Frame(0, L.columns, u)] + [], db).true_?;
  var Q := (u: seq<Value>) => evalCond(c, u + v).true_?;
  forall u | u in L.rows ensures P(u) == Q(u) {
    assert u in ls;
    ThetaCond(c, u, v, db);
  }
  ExistsBridge(L.rows, ls, P, Q);
}

// The three parts of an outer join's FROM rows (as evalFrom builds them) and of evalOuter.

ghost function OM(L: Rel, R: Rel, on: SqlCond, db: Database): seq<seq<Frame>>
{
  SeqFilter((fs: seq<Frame>) => evalSqlCond(on, (fs + []), db).true_?, crossFrames(L.rows, R.rows, 0, L.columns, 1, R.columns))
}

ghost function OLU(L: Rel, R: Rel, on: SqlCond, db: Database): seq<seq<Value>>
{
  SeqFilter((u: seq<Value>) => !((exists v :: v in R.rows && evalSqlCond(on, ([Frame(1, R.columns, v), Frame(0, L.columns, u)] + []), db).true_?)), L.rows)
}

ghost function OL(L: Rel, R: Rel, on: SqlCond, db: Database): seq<seq<Frame>>
{
  var leftU := OLU(L, R, on, db);
  seq(|leftU|, i_map requires 0 <= i_map < |leftU| => var u_2 := leftU[i_map]; [Frame(1, R.columns, nulls(|R.columns|)), Frame(0, L.columns, u_2)])
}

ghost function ORV(L: Rel, R: Rel, on: SqlCond, db: Database): seq<seq<Value>>
{
  SeqFilter((v: seq<Value>) => !((exists u :: u in L.rows && evalSqlCond(on, ([Frame(1, R.columns, v), Frame(0, L.columns, u)] + []), db).true_?)), R.rows)
}

ghost function OR(L: Rel, R: Rel, on: SqlCond, db: Database): seq<seq<Frame>>
{
  var rightV := ORV(L, R, on, db);
  seq(|rightV|, i_map requires 0 <= i_map < |rightV| => var v_2 := rightV[i_map]; [Frame(1, R.columns, v_2), Frame(0, L.columns, nulls(|L.columns|))])
}

ghost function RaLeftU(ls: seq<seq<Value>>, rs: seq<seq<Value>>, c: Cond): seq<seq<Value>>
{
  SeqFilter((u: seq<Value>) => !((exists v :: v in rs && evalCond(c, (u + v)).true_?)), ls)
}

ghost function RaRightV(ls: seq<seq<Value>>, rs: seq<seq<Value>>, c: Cond): seq<seq<Value>>
{
  SeqFilter((v: seq<Value>) => !((exists u :: u in ls && evalCond(c, (u + v)).true_?)), rs)
}

/** The setting of an outer-join proof: operand results and their RA counterparts */
ghost predicate OuterCtx(L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond)
{
  wl >= 0 && wr >= 0 && L.columns == posNames(wl) && R.columns == posNames(wr)
  && (forall x :: x in L.rows ==> x in ls) && (forall x :: x in ls ==> x in L.rows)
  && (forall x :: x in R.rows ==> x in rs) && (forall x :: x in rs ==> x in R.rows)
  && RowsWide(ls, wl) && RowsWide(rs, wr) && condOk(c, wl + wr) && on == translateCond(c, wl, 0, 1)
}

lemma TwoRowAll(u: seq<Value>, v: seq<Value>)
  ensures ItemsRow(passItems(0, range(|u|), 0) + passItems(1, range(|v|), |u|), [Frame(1, posNames(|v|), v), Frame(0, posNames(|u|), u)] + []) == u + v
{
  RangeOk(|v|);
  TwoRow(u, v, range(|v|));
  PickRange(v);
}

lemma MatchedFwd(fs: seq<Frame>, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond, db: Database)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on) && fs in OM(L, R, on, db)
  ensures ItemsRow(passItems(0, range(wl), 0) + passItems(1, range(wr), wl), fs + []) in evalTheta(ls, rs, c)
{
  CrossFramesMem(L.rows, R.rows, 0, L.columns, 1, R.columns);
  var u, v :| u in L.rows && v in R.rows && fs == [Frame(1, R.columns, v), Frame(0, L.columns, u)];
  assert u in ls && v in rs;
  ThetaCond(c, u, v, db);
  TwoRowAll(u, v);
  ProductMem(ls, rs);
}

lemma LeftFwd(fs: seq<Frame>, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond, db: Database)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on) && fs in OL(L, R, on, db)
  ensures var leftRA := RaLeftU(ls, rs, c);
    ItemsRow(passItems(0, range(wl), 0) + passItems(1, range(wr), wl), fs + [])
      in seq(|leftRA|, i_map requires 0 <= i_map < |leftRA| => var u_2 := leftRA[i_map]; (u_2 + nulls(wr)))
{
  var leftU := OLU(L, R, on, db);
  PosNamesFacts(wr);
  var i :| 0 <= i < |leftU| && fs == [Frame(1, R.columns, nulls(wr)), Frame(0, L.columns, leftU[i])];
  var u := leftU[i];
  assert u in L.rows;
  assert u in ls;
  NoMatchLeft(c, on, R, rs, wr, u, db);
  NullsFacts(wr);
  assert |u| == wl;
  PosNamesFacts(wl);
  assert fs + [] == [Frame(1, posNames(|nulls(wr)|), nulls(wr)), Frame(0, posNames(|u|), u)] + [];
  TwoRowAll(u, nulls(wr));
  var leftRA := RaLeftU(ls, rs, c);
  assert u in leftRA;
  var j :| 0 <= j < |leftRA| && leftRA[j] == u;
  var leftOut := seq(|leftRA|, i_map requires 0 <= i_map < |leftRA| => var u_2 := leftRA[i_map]; (u_2 + nulls(wr)));
  assert leftOut[j] == u + nulls(wr);
}

lemma RightFwd(fs: seq<Frame>, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond, db: Database)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on) && fs in OR(L, R, on, db)
  ensures var rightRA := RaRightV(ls, rs, c);
    ItemsRow(passItems(0, range(wl), 0) + passItems(1, range(wr), wl), fs + [])
      in seq(|rightRA|, i_map requires 0 <= i_map < |rightRA| => var v_2 := rightRA[i_map]; (nulls(wl) + v_2))
{
  var rightV := ORV(L, R, on, db);
  PosNamesFacts(wl);
  var i :| 0 <= i < |rightV| && fs == [Frame(1, R.columns, rightV[i]), Frame(0, L.columns, nulls(wl))];
  var v := rightV[i];
  assert v in R.rows;
  assert v in rs;
  NoMatchRight(c, on, L, ls, wl, v, db);
  NullsFacts(wl);
  assert |v| == wr;
  PosNamesFacts(wr);
  assert fs + [] == [Frame(1, posNames(|v|), v), Frame(0, posNames(|nulls(wl)|), nulls(wl))] + [];
  TwoRowAll(nulls(wl), v);
  var rightRA := RaRightV(ls, rs, c);
  assert v in rightRA;
  var j :| 0 <= j < |rightRA| && rightRA[j] == v;
  var rightOut := seq(|rightRA|, i_map requires 0 <= i_map < |rightRA| => var v_2 := rightRA[i_map]; (nulls(wl) + v_2));
  assert rightOut[j] == nulls(wl) + v;
}

lemma InnerBwd(x: seq<Value>, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond, db: Database)
    returns (fs: seq<Frame>)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on) && x in evalTheta(ls, rs, c)
  ensures fs in OM(L, R, on, db) && x == ItemsRow(passItems(0, range(wl), 0) + passItems(1, range(wr), wl), fs + [])
{
  ProductMem(ls, rs);
  var u, v :| u in ls && v in rs && x == u + v;
  assert u in L.rows && v in R.rows;
  ThetaCond(c, u, v, db);
  CrossFramesMem(L.rows, R.rows, 0, L.columns, 1, R.columns);
  fs := [Frame(1, R.columns, v), Frame(0, L.columns, u)];
  TwoRowAll(u, v);
}

lemma LeftBwd(x: seq<Value>, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond, db: Database)
    returns (fs: seq<Frame>)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on)
  requires var leftRA := RaLeftU(ls, rs, c);
    x in seq(|leftRA|, i_map requires 0 <= i_map < |leftRA| => var u_2 := leftRA[i_map]; (u_2 + nulls(wr)))
  ensures fs in OL(L, R, on, db) && x == ItemsRow(passItems(0, range(wl), 0) + passItems(1, range(wr), wl), fs + [])
{
  var leftRA := RaLeftU(ls, rs, c);
  var j :| 0 <= j < |leftRA| && x == leftRA[j] + nulls(wr);
  var u := leftRA[j];
  assert u in ls;
  assert u in L.rows;
  NoMatchLeft(c, on, R, rs, wr, u, db);
  var leftU := OLU(L, R, on, db);
  assert u in leftU;
  var i :| 0 <= i < |leftU| && leftU[i] == u;
  PosNamesFacts(wr);
  fs := OL(L, R, on, db)[i];
  NullsFacts(wr);
  TwoRowAll(u, nulls(wr));
}

lemma RightBwd(x: seq<Value>, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond, db: Database)
    returns (fs: seq<Frame>)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on)
  requires var rightRA := RaRightV(ls, rs, c);
    x in seq(|rightRA|, i_map requires 0 <= i_map < |rightRA| => var v_2 := rightRA[i_map]; (nulls(wl) + v_2))
  ensures fs in OR(L, R, on, db) && x == ItemsRow(passItems(0, range(wl), 0) + passItems(1, range(wr), wl), fs + [])
{
  var rightRA := RaRightV(ls, rs, c);
  var j :| 0 <= j < |rightRA| && x == nulls(wl) + rightRA[j];
  var v := rightRA[j];
  assert v in rs;
  assert v in R.rows;
  NoMatchRight(c, on, L, ls, wl, v, db);
  var rightV := ORV(L, R, on, db);
  assert v in rightV;
  var i :| 0 <= i < |rightV| && rightV[i] == v;
  PosNamesFacts(wl);
  fs := OR(L, R, on, db)[i];
  NullsFacts(wl);
  TwoRowAll(nulls(wl), v);
}

/** The FROM rows of the outer join, and the SELECT's rows over them */
lemma OuterSelect(kind: OuterKind, s: Select, L: Rel, R: Rel, db: Database, res: Rel)
  requires s.from.outer? && s.from.kind == kind && s.from.la == 0 && s.from.ra == 1 && s.where == SqlCond.true_ && !s.grouped && !s.distinct
  requires L == evalSource(s.from.left, db) && R == evalSource(s.from.right, db)
  requires res == evalSelect(s, [], db)
  ensures var fr := evalFrom(s.from, [], db);
    fr == (if kind.left? then OM(L, R, s.from.on, db) + OL(L, R, s.from.on, db)
      else if kind.right? then OM(L, R, s.from.on, db) + OR(L, R, s.from.on, db)
      else OM(L, R, s.from.on, db) + OL(L, R, s.from.on, db) + OR(L, R, s.from.on, db))
  ensures var fr := evalFrom(s.from, [], db);
    res.rows == seq(|fr|, i_map requires 0 <= i_map < |fr| => ItemsRow(s.items, fr[i_map] + []))
{
  var fr := evalFrom(s.from, [], db);
  FilterAllTrue((fs: seq<Frame>) => evalSqlCond(s.where, (fs + []), db).true_?, fr);
}

lemma {:isolate_assertions} OuterRows(kind: OuterKind, c: Cond, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int,
    ql: Query, qr: Query, db: Database, s: Select, res: Rel, out: seq<seq<Value>>)
  requires Good(ql, ls, wl, db) && Good(qr, rs, wr, db)
  requires condOk(c, wl + wr)
  requires s == Select(false, passItems(0, range(wl), 0) + passItems(1, range(wr), wl),
      From.outer(kind, Source.query(ql), 0, Source.query(qr), 1, translateCond(c, wl, 0, 1)), SqlCond.true_, false, [])
  requires res == evalSelect(s, [], db)
  requires out == evalOuter(kind, ls, rs, wl, wr, c)
  ensures forall x :: x in res.rows ==> x in out
  ensures forall x :: x in out ==> x in res.rows
  ensures res.columns == posNames(wl + wr)
{
  OuterRowsFwd(kind, c, ls, rs, wl, wr, ql, qr, db, s, res, out);
  OuterRowsBwd(kind, c, ls, rs, wl, wr, ql, qr, db, s, res, out);
  SelectColumns(s, [], db);
  TwoNames(wl, range(wr));
  RangeFacts(wr);
}

lemma OuterRowsFwd(kind: OuterKind, c: Cond, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int,
    ql: Query, qr: Query, db: Database, s: Select, res: Rel, out: seq<seq<Value>>)
  requires Good(ql, ls, wl, db) && Good(qr, rs, wr, db)
  requires condOk(c, wl + wr)
  requires s == Select(false, passItems(0, range(wl), 0) + passItems(1, range(wr), wl),
      From.outer(kind, Source.query(ql), 0, Source.query(qr), 1, translateCond(c, wl, 0, 1)), SqlCond.true_, false, [])
  requires res == evalSelect(s, [], db)
  requires out == evalOuter(kind, ls, rs, wl, wr, c)
  ensures forall x :: x in res.rows ==> x in out
{
  var L := evalQuery(ql, db);
  var R := evalQuery(qr, db);
  assert L == evalSource(s.from.left, db) && R == evalSource(s.from.right, db);
  var on := s.from.on;
  assert OuterCtx(L, R, ls, rs, wl, wr, c, on);
  OuterSelect(kind, s, L, R, db, res);
  OuterFwdAll(kind, L, R, ls, rs, wl, wr, c, on, db, s.items, res.rows);
}

lemma OuterRowsBwd(kind: OuterKind, c: Cond, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int,
    ql: Query, qr: Query, db: Database, s: Select, res: Rel, out: seq<seq<Value>>)
  requires Good(ql, ls, wl, db) && Good(qr, rs, wr, db)
  requires condOk(c, wl + wr)
  requires s == Select(false, passItems(0, range(wl), 0) + passItems(1, range(wr), wl),
      From.outer(kind, Source.query(ql), 0, Source.query(qr), 1, translateCond(c, wl, 0, 1)), SqlCond.true_, false, [])
  requires res == evalSelect(s, [], db)
  requires out == evalOuter(kind, ls, rs, wl, wr, c)
  ensures forall x :: x in out ==> x in res.rows
{
  var L := evalQuery(ql, db);
  var R := evalQuery(qr, db);
  assert L == evalSource(s.from.left, db) && R == evalSource(s.from.right, db);
  var on := s.from.on;
  assert OuterCtx(L, R, ls, rs, wl, wr, c, on);
  OuterSelect(kind, s, L, R, db, res);
  OuterBwdAll(kind, L, R, ls, rs, wl, wr, c, on, db, s.items, res.rows);
}

lemma OuterOut(kind: OuterKind, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, out: seq<seq<Value>>)
  requires wl >= 0 && wr >= 0 && out == evalOuter(kind, ls, rs, wl, wr, c)
  ensures var leftRA := RaLeftU(ls, rs, c);
    var rightRA := RaRightV(ls, rs, c);
    var leftOut := seq(|leftRA|, i_map requires 0 <= i_map < |leftRA| => var u_2 := leftRA[i_map]; (u_2 + nulls(wr)));
    var rightOut := seq(|rightRA|, i_map requires 0 <= i_map < |rightRA| => var v_2 := rightRA[i_map]; (nulls(wl) + v_2));
    out == (if kind.left? then evalTheta(ls, rs, c) + leftOut else if kind.right? then evalTheta(ls, rs, c) + rightOut
      else evalTheta(ls, rs, c) + leftOut + rightOut)
{
}

lemma {:isolate_assertions} FramesFwd(kind: OuterKind, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond,
    db: Database, items: seq<Item>, fs: seq<Frame>)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on)
  requires items == passItems(0, range(wl), 0) + passItems(1, range(wr), wl)
  requires fs in (if kind.left? then OM(L, R, on, db) + OL(L, R, on, db)
      else if kind.right? then OM(L, R, on, db) + OR(L, R, on, db)
      else OM(L, R, on, db) + OL(L, R, on, db) + OR(L, R, on, db))
  ensures ItemsRow(items, fs + []) in evalOuter(kind, ls, rs, wl, wr, c)
{
  var out := evalOuter(kind, ls, rs, wl, wr, c);
  OuterOut(kind, ls, rs, wl, wr, c, out);
  var inner := evalTheta(ls, rs, c);
  var leftRA := RaLeftU(ls, rs, c);
  var rightRA := RaRightV(ls, rs, c);
  var leftOut := seq(|leftRA|, i_map requires 0 <= i_map < |leftRA| => var u_2 := leftRA[i_map]; (u_2 + nulls(wr)));
  var rightOut := seq(|rightRA|, i_map requires 0 <= i_map < |rightRA| => var v_2 := rightRA[i_map]; (nulls(wl) + v_2));
  var x := ItemsRow(items, fs + []);
  if fs in OM(L, R, on, db) {
    MatchedFwd(fs, L, R, ls, rs, wl, wr, c, on, db);
    assert x in inner;
  } else if !kind.right? && fs in OL(L, R, on, db) {
    LeftFwd(fs, L, R, ls, rs, wl, wr, c, on, db);
    assert x in leftOut;
  } else {
    assert !kind.left? && fs in OR(L, R, on, db);
    RightFwd(fs, L, R, ls, rs, wl, wr, c, on, db);
    assert x in rightOut;
  }
  if kind.left? {
    assert out == inner + leftOut;
  } else if kind.right? {
    assert out == inner + rightOut;
  } else {
    assert out == inner + leftOut + rightOut;
  }
}

lemma {:isolate_assertions} OuterFwdAll(kind: OuterKind, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond,
    db: Database, items: seq<Item>, rows: seq<seq<Value>>)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on)
  requires items == passItems(0, range(wl), 0) + passItems(1, range(wr), wl)
  requires var fr := (if kind.left? then OM(L, R, on, db) + OL(L, R, on, db)
      else if kind.right? then OM(L, R, on, db) + OR(L, R, on, db)
      else OM(L, R, on, db) + OL(L, R, on, db) + OR(L, R, on, db));
    rows == seq(|fr|, i_map requires 0 <= i_map < |fr| => ItemsRow(items, fr[i_map] + []))
  ensures forall x :: x in rows ==> x in evalOuter(kind, ls, rs, wl, wr, c)
{
  var fr := (if kind.left? then OM(L, R, on, db) + OL(L, R, on, db)
      else if kind.right? then OM(L, R, on, db) + OR(L, R, on, db)
      else OM(L, R, on, db) + OL(L, R, on, db) + OR(L, R, on, db));
  forall x | x in rows ensures x in evalOuter(kind, ls, rs, wl, wr, c) {
    var i :| 0 <= i < |fr| && rows[i] == x;
    FramesFwd(kind, L, R, ls, rs, wl, wr, c, on, db, items, fr[i]);
  }
}

lemma {:isolate_assertions} OuterBwdAll(kind: OuterKind, L: Rel, R: Rel, ls: seq<seq<Value>>, rs: seq<seq<Value>>, wl: int, wr: int, c: Cond, on: SqlCond,
    db: Database, items: seq<Item>, rows: seq<seq<Value>>)
  requires OuterCtx(L, R, ls, rs, wl, wr, c, on)
  requires items == passItems(0, range(wl), 0) + passItems(1, range(wr), wl)
  requires var fr := (if kind.left? then OM(L, R, on, db) + OL(L, R, on, db)
      else if kind.right? then OM(L, R, on, db) + OR(L, R, on, db)
      else OM(L, R, on, db) + OL(L, R, on, db) + OR(L, R, on, db));
    rows == seq(|fr|, i_map requires 0 <= i_map < |fr| => ItemsRow(items, fr[i_map] + []))
  ensures forall x :: x in evalOuter(kind, ls, rs, wl, wr, c) ==> x in rows
{
  OuterOut(kind, ls, rs, wl, wr, c, evalOuter(kind, ls, rs, wl, wr, c));
  var fr := (if kind.left? then OM(L, R, on, db) + OL(L, R, on, db)
      else if kind.right? then OM(L, R, on, db) + OR(L, R, on, db)
      else OM(L, R, on, db) + OL(L, R, on, db) + OR(L, R, on, db));
  var leftRA := RaLeftU(ls, rs, c);
  var rightRA := RaRightV(ls, rs, c);
  var leftOut := seq(|leftRA|, i_map requires 0 <= i_map < |leftRA| => var u_2 := leftRA[i_map]; (u_2 + nulls(wr)));
  var rightOut := seq(|rightRA|, i_map requires 0 <= i_map < |rightRA| => var v_2 := rightRA[i_map]; (nulls(wl) + v_2));
  forall x | x in evalOuter(kind, ls, rs, wl, wr, c) ensures x in rows {
    var fs: seq<Frame>;
    if x in evalTheta(ls, rs, c) {
      fs := InnerBwd(x, L, R, ls, rs, wl, wr, c, on, db);
    } else if x in leftOut && !kind.right? {
      fs := LeftBwd(x, L, R, ls, rs, wl, wr, c, on, db);
    } else {
      assert x in rightOut && !kind.left?;
      fs := RightBwd(x, L, R, ls, rs, wl, wr, c, on, db);
    }
    assert fs in fr;
    var i :| 0 <= i < |fr| && fr[i] == fs;
    assert rows[i] == x;
  }
}

lemma OuterUnfold(kind: OuterKind, c: Cond, l: RA, r: RA, db: Database)
  ensures evalRA(RA.outer(kind, c, l, r), db) == evalOuter(kind, evalRA(l, db), evalRA(r, db), width(l, db), width(r, db), c)
  ensures translate(RA.outer(kind, c, l, r), db) == Query.select(Select(false,
      passItems(0, range(width(l, db)), 0) + passItems(1, range(width(r, db)), width(l, db)),
      From.outer(kind, Source.query(translate(l, db)), 0, Source.query(translate(r, db)), 1, translateCond(c, width(l, db), 0, 1)),
      SqlCond.true_, false, []))
  ensures width(RA.outer(kind, c, l, r), db) == width(l, db) + width(r, db)
{
}

lemma TrOuter(kind: OuterKind, c: Cond, l: RA, r: RA, db: Database)
  requires WF(db) && valid(RA.outer(kind, c, l, r), db)
  requires Good(translate(l, db), evalRA(l, db), width(l, db), db)
  requires Good(translate(r, db), evalRA(r, db), width(r, db), db)
  ensures Good(translate(RA.outer(kind, c, l, r), db), evalRA(RA.outer(kind, c, l, r), db), width(RA.outer(kind, c, l, r), db), db)
{
  var wl := width(l, db);
  var wr := width(r, db);
  OuterUnfold(kind, c, l, r, db);
  var s := Select(false, passItems(0, range(wl), 0) + passItems(1, range(wr), wl),
      From.outer(kind, Source.query(translate(l, db)), 0, Source.query(translate(r, db)), 1, translateCond(c, wl, 0, 1)), SqlCond.true_, false, []);
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  var out := evalRA(RA.outer(kind, c, l, r), db);
  assert condOk(c, wl + wr);
  OuterRows(kind, c, evalRA(l, db), evalRA(r, db), wl, wr, translate(l, db), translate(r, db), db, s, res, out);
  Arity(RA.outer(kind, c, l, r), db);
}

// ─── Grouping ───────────────────────────────────────────────────────────────

ghost function MapSeq<A, B>(f: A -> B, xs: seq<A>): seq<B>
{
  seq(|xs|, i requires 0 <= i < |xs| => f(xs[i]))
}

lemma DistinctCount<T>(xs: seq<T>, y: T)
  requires NoRepeats(xs)
  ensures multiset(xs)[y] == (if y in xs then 1 else 0)
  decreases |xs|
{
  if |xs| > 0 {
    assert xs == [xs[0]] + xs[1..];
    assert NoRepeats(xs[1..]) by {
      forall a, b | 0 <= a < b < |xs[1..]| ensures xs[1..][a] != xs[1..][b] { assert xs[1..][a] == xs[a + 1]; assert xs[1..][b] == xs[b + 1]; }
    }
    assert xs[0] !in xs[1..] by {
      forall k | 0 <= k < |xs[1..]| ensures xs[1..][k] != xs[0] { assert xs[1..][k] == xs[k + 1]; }
    }
    DistinctCount(xs[1..], y);
  }
}

/** Two duplicate-free lists with the same members are permutations of each other */
lemma SameDistinct<T>(a: seq<T>, b: seq<T>)
  requires NoRepeats(a) && NoRepeats(b)
  requires forall x :: x in a ==> x in b
  requires forall x :: x in b ==> x in a
  ensures multiset(a) == multiset(b)
{
  forall y ensures multiset(a)[y] == multiset(b)[y] {
    DistinctCount(a, y);
    DistinctCount(b, y);
  }
}

lemma FilterCount<T(!new)>(p: T -> bool, xs: seq<T>, y: T)
  ensures multiset(SeqFilter(p, xs))[y] == (if p(y) then multiset(xs)[y] else 0)
  decreases |xs|
{
  if |xs| > 0 {
    FilterCount(p, xs[1..], y);
    assert xs == [xs[0]] + xs[1..];
  }
}

lemma FilterPerm<T(!new)>(p: T -> bool, a: seq<T>, b: seq<T>)
  requires multiset(a) == multiset(b)
  ensures multiset(SeqFilter(p, a)) == multiset(SeqFilter(p, b))
{
  forall y ensures multiset(SeqFilter(p, a))[y] == multiset(SeqFilter(p, b))[y] {
    FilterCount(p, a, y);
    FilterCount(p, b, y);
  }
}

lemma MapConcat<A, B>(f: A -> B, s: seq<A>, t: seq<A>)
  ensures MapSeq(f, s + t) == MapSeq(f, s) + MapSeq(f, t)
{
}

lemma MapPerm<A, B>(f: A -> B, a: seq<A>, b: seq<A>)
  requires multiset(a) == multiset(b)
  ensures multiset(MapSeq(f, a)) == multiset(MapSeq(f, b))
  decreases |a|
{
  if |a| == 0 {
    assert |b| == |multiset(b)| == 0;
  } else {
    var x := a[0];
    assert x in multiset(b);
    var j :| 0 <= j < |b| && b[j] == x;
    var b' := b[..j] + b[j + 1..];
    assert b == b[..j] + [x] + b[j + 1..];
    assert a == [x] + a[1..];
    assert multiset(a) == multiset([x]) + multiset(a[1..]);
    assert multiset(b) == multiset(b[..j]) + multiset([x]) + multiset(b[j + 1..]);
    assert multiset(b') == multiset(b[..j]) + multiset(b[j + 1..]);
    assert multiset(a[1..]) == multiset(a) - multiset([x]);
    assert multiset(b') == multiset(b) - multiset([x]);
    assert multiset(a[1..]) == multiset(b');
    MapPerm(f, a[1..], b');
    MapConcat(f, [x], a[1..]);
    MapConcat(f, b[..j] + [x], b[j + 1..]);
    MapConcat(f, b[..j], [x]);
    MapConcat(f, b[..j], b[j + 1..]);
    assert MapSeq(f, a) == MapSeq(f, [x]) + MapSeq(f, a[1..]);
    assert MapSeq(f, b) == MapSeq(f, b[..j]) + MapSeq(f, [x]) + MapSeq(f, b[j + 1..]);
    assert MapSeq(f, b') == MapSeq(f, b[..j]) + MapSeq(f, b[j + 1..]);
  }
}

/** The rows of a group, and the values one aggregate sees in it */
ghost function GroupVals(rows: seq<seq<Value>>, keys: seq<int>, k: seq<Value>, arg: int): seq<Value>
{
  MapSeq((r: seq<Value>) => argValue(r, arg), SeqFilter((r: seq<Value>) => rowEq(pick(r, keys), k), rows))
}

/** Same members, both duplicate-free: every aggregate gives the same value on each group */
lemma GroupAggSame(a: seq<seq<Value>>, b: seq<seq<Value>>, keys: seq<int>, k: seq<Value>, func: string, arg: int)
  requires NoRepeats(a) && NoRepeats(b)
  requires forall x :: x in a ==> x in b
  requires forall x :: x in b ==> x in a
  ensures aggregate(func, GroupVals(a, keys, k, arg)) == aggregate(func, GroupVals(b, keys, k, arg))
{
  SameDistinct(a, b);
  var p := (r: seq<Value>) => rowEq(pick(r, keys), k);
  FilterPerm(p, a, b);
  MapPerm((r: seq<Value>) => argValue(r, arg), SeqFilter(p, a), SeqFilter(p, b));
  var _ := aggregateIgnoresOrder(func, GroupVals(a, keys, k, arg), GroupVals(b, keys, k, arg));
}

lemma FilterSame<T(!new)>(p: T -> bool, q: T -> bool, xs: seq<T>)
  requires forall x :: x in xs ==> p(x) == q(x)
  ensures SeqFilter(p, xs) == SeqFilter(q, xs)
  decreases |xs|
{
  if |xs| > 0 {
    assert xs[0] in xs;
    assert forall x :: x in xs[1..] ==> x in xs;
    FilterSame(p, q, xs[1..]);
  }
}

lemma FilterMapSeq<A(!new), B(!new)>(p: B -> bool, f: A -> B, q: A -> bool, xs: seq<A>)
  requires forall x :: x in xs ==> q(x) == p(f(x))
  ensures SeqFilter(p, MapSeq(f, xs)) == MapSeq(f, SeqFilter(q, xs))
  decreases |xs|
{
  if |xs| > 0 {
    assert xs[0] in xs;
    assert forall x :: x in xs[1..] ==> x in xs;
    FilterMapSeq(p, f, q, xs[1..]);
    assert MapSeq(f, xs) == [f(xs[0])] + MapSeq(f, xs[1..]);
    MapConcat(f, if q(xs[0]) then [xs[0]] else [], SeqFilter(q, xs[1..]));
  }
}

lemma KeyOfRow(keys: seq<int>, r: seq<Value>, w: int)
  requires colsOk(keys, w) && |r| == w
  ensures keyOf(refs(keys, 0), [Frame(0, posNames(w), r)], []) == pick(r, keys)
{
  var fs := [Frame(0, posNames(w), r)];
  BoundRow(fs + [], 0, r);
  forall i | 0 <= i < |keys| ensures keyOf(refs(keys, 0), fs, [])[i] == pick(r, keys)[i] {
    assert keys[i] in keys;
  }
}

lemma KeyItemsAt(n: int, i: int)
  requires 0 <= i <= n
  ensures |keyItems(n, i)| == n - i
  ensures forall j :: 0 <= j < n - i ==> keyItems(n, i)[j] == Item.key(i + j, pos(i + j))
  decreases n - i
{
  if i < n { KeyItemsAt(n, i + 1); }
}

lemma AggItemsAt(aggs: seq<Agg>, alias: int, offset: int)
  ensures |aggItems(aggs, alias, offset)| == |aggs|
  ensures forall j :: 0 <= j < |aggs| ==> (aggItems(aggs, alias, offset)[j] ==
    Item.agg(aggs[j].func, aggs[j].arg < 0, ref(alias, if aggs[j].arg < 0 then 0 else aggs[j].arg), pos(offset + j)))
  decreases |aggs|
{
  if |aggs| > 0 { AggItemsAt(aggs[1..], alias, offset + 1); }
}

lemma GroupNames(n: int, aggs: seq<Agg>)
  requires n >= 0
  ensures ItemNames(keyItems(n, 0) + aggItems(aggs, 0, n)) == posNames(n + |aggs|)
{
  KeyItemsAt(n, 0);
  AggItemsAt(aggs, 0, n);
  PosNamesFacts(n + |aggs|);
}

/** The values the SQL aggregate sees in group k are those of the RA definition over xs */
lemma {:isolate_assertions} SqlGroupVals(xs: seq<seq<Value>>, w: int, keys: seq<int>, groupBy: seq<Expr>, k: seq<Value>, a: Agg, combos: seq<seq<Frame>>)
  requires RowsWide(xs, w) && colsOk(keys, w) && -1 <= a.arg < w && groupBy == refs(keys, 0)
  requires combos == MapSeq((r: seq<Value>) => [Frame(0, posNames(w), r)], xs)
  ensures var group := (var s_map := SeqFilter((fs: seq<Frame>) => rowEq(keyOf(groupBy, fs, []), k), combos);
      seq(|s_map|, i_map requires 0 <= i_map < |s_map| => var fs_2 := s_map[i_map]; (fs_2 + [])));
    seq(|group|, i_map requires 0 <= i_map < |group| => var fs := group[i_map];
      (if a.arg < 0 then Value.num(1) else evalExpr(ref(0, if a.arg < 0 then 0 else a.arg), fs)))
    == GroupVals(xs, keys, k, a.arg)
{
  var wrap := (r: seq<Value>) => [Frame(0, posNames(w), r)];
  var p := (fs: seq<Frame>) => rowEq(keyOf(groupBy, fs, []), k);
  var pr := (r: seq<Value>) => rowEq(pick(r, keys), k);
  forall r | r in xs ensures pr(r) == p(wrap(r)) {
    KeyOfRow(keys, r, w);
  }
  FilterMapSeq(p, wrap, pr, xs);
  var F := SeqFilter(pr, xs);
  var s_map := SeqFilter(p, combos);
  assert s_map == MapSeq(wrap, F);
  forall i | 0 <= i < |F| ensures F[i] in xs { assert F[i] in F; }
  forall i | 0 <= i < |F|
    ensures (if a.arg < 0 then Value.num(1) else evalExpr(ref(0, if a.arg < 0 then 0 else a.arg), s_map[i] + []))
        == argValue(F[i], a.arg)
  {
    if a.arg >= 0 {
      BoundRow(s_map[i] + [], 0, F[i]);
    }
  }
}

/** One group: the SQL row (keys, then aggregates over the group) equals the RA row */
lemma {:isolate_assertions} GroupKeyRow(xs: seq<seq<Value>>, ys: seq<seq<Value>>, w: int, keys: seq<int>, aggs: seq<Agg>,
    groupBy: seq<Expr>, items: seq<Item>, combos: seq<seq<Frame>>, k: seq<Value>)
  requires w >= 0 && NoRepeats(xs) && NoRepeats(ys) && RowsWide(xs, w)
  requires forall x :: x in xs ==> x in ys
  requires forall x :: x in ys ==> x in xs
  requires colsOk(keys, w) && forall a :: a in aggs ==> -1 <= a.arg < w
  requires combos == MapSeq((r: seq<Value>) => [Frame(0, posNames(w), r)], xs)
  requires groupBy == refs(keys, 0) && items == keyItems(|keys|, 0) + aggItems(aggs, 0, |keys|)
  requires |k| == |keys|
  ensures seq(|items|, i_map requires 0 <= i_map < |items| => var it := items[i_map]; itemValue(it, [], k,
        (var s_map := SeqFilter((fs: seq<Frame>) => rowEq(keyOf(groupBy, fs, []), k), combos);
          seq(|s_map|, i_map requires 0 <= i_map < |s_map| => var fs_2 := s_map[i_map]; (fs_2 + [])))))
      == k + seq(|aggs|, i_map requires 0 <= i_map < |aggs| => var a := aggs[i_map];
        aggregate(a.func, (var s_map := groupRows(ys, keys, k); seq(|s_map|, i_map requires 0 <= i_map < |s_map| => var r := s_map[i_map]; argValue(r, a.arg)))))
{
  var nk := |keys|;
  KeyItemsAt(nk, 0);
  AggItemsAt(aggs, 0, nk);
  var grp := (var s_map := SeqFilter((fs: seq<Frame>) => rowEq(keyOf(groupBy, fs, []), k), combos);
    seq(|s_map|, i_map requires 0 <= i_map < |s_map| => var fs_2 := s_map[i_map]; (fs_2 + [])));
  var lhs := seq(|items|, i_map requires 0 <= i_map < |items| => var it := items[i_map]; itemValue(it, [], k, grp));
  var rhs := k + seq(|aggs|, i_map requires 0 <= i_map < |aggs| => var a := aggs[i_map];
        aggregate(a.func, (var s_map := groupRows(ys, keys, k); seq(|s_map|, i_map requires 0 <= i_map < |s_map| => var r := s_map[i_map]; argValue(r, a.arg)))));
  assert |lhs| == |rhs|;
  forall i | 0 <= i < nk ensures lhs[i] == rhs[i] {
    assert items[i] == Item.key(i, pos(i));
  }
  assert |items| == nk + |aggs|;
  assert |lhs| == nk + |aggs| && |rhs| == nk + |aggs|;
  forall i | 0 <= i < |lhs| ensures lhs[i] == rhs[i] {
    if i >= nk {
      var j := i - nk;
      assert aggs[j] in aggs;
      assert items[i] == aggItems(aggs, 0, nk)[j];
      SqlGroupVals(xs, w, keys, groupBy, k, aggs[j], combos);
      GroupAggSame(xs, ys, keys, k, aggs[j].func, aggs[j].arg);
      assert (var s_map := groupRows(ys, keys, k); seq(|s_map|, i_map requires 0 <= i_map < |s_map| => var r := s_map[i_map]; argValue(r, aggs[j].arg)))
        == GroupVals(ys, keys, k, aggs[j].arg);
    }
  }
  assert lhs == rhs;
}

/**
 * γ: the grouped SELECT over xs (the distinct input rows, as SQL holds them)
 * returns the rows of the RA definition over raRows, whose deduplication has
 * the same members.
 */
lemma {:isolate_assertions} GroupRows(xs: seq<seq<Value>>, raRows: seq<seq<Value>>, w: int, keys: seq<int>, aggs: seq<Agg>,
    g: Select, combos: seq<seq<Frame>>)
  requires NoRepeats(xs) && RowsWide(xs, w) && w >= 0
  requires forall x :: x in xs ==> x in raRows
  requires forall x :: x in raRows ==> x in xs
  requires colsOk(keys, w) && forall a :: a in aggs ==> -1 <= a.arg < w
  requires combos == MapSeq((r: seq<Value>) => [Frame(0, posNames(w), r)], xs)
  requires g.groupBy == refs(keys, 0) && g.items == keyItems(|keys|, 0) + aggItems(aggs, 0, |keys|)
  ensures forall x :: x in groupedRows(g, combos, []) ==> x in evalGroup(raRows, keys, aggs)
  ensures forall x :: x in evalGroup(raRows, keys, aggs) ==> x in groupedRows(g, combos, [])
{
  var ys := dedup(raRows);
  DedupMem(raRows);
  var nk := |keys|;
  var groupBy := g.groupBy;
  var items := g.items;
  KeyItemsAt(nk, 0);
  AggItemsAt(aggs, 0, nk);
  // the keys
  var sqlKeysList := seq(|combos|, i_map requires 0 <= i_map < |combos| => var fs := combos[i_map]; keyOf(groupBy, fs, []));
  var sqlKeys := (if (|groupBy| == 0) then [[]] else dedup(sqlKeysList));
  var raKeysList := seq(|ys|, i_map requires 0 <= i_map < |ys| => var r := ys[i_map]; pick(r, keys));
  var raKeys := (if (|keys| == 0) then [[]] else dedup(raKeysList));
  DedupMem(sqlKeysList);
  DedupMem(raKeysList);
  forall k | k in sqlKeys ensures k in raKeys && |k| == nk {
    if nk > 0 {
      var i :| 0 <= i < |combos| && sqlKeysList[i] == k;
      KeyOfRow(keys, xs[i], w);
      assert xs[i] in xs;
      assert xs[i] in ys;
      var j :| 0 <= j < |ys| && ys[j] == xs[i];
      assert raKeysList[j] == k;
    }
  }
  forall k | k in raKeys ensures k in sqlKeys && |k| == nk {
    if nk > 0 {
      var j :| 0 <= j < |ys| && raKeysList[j] == k;
      assert ys[j] in xs;
      var i :| 0 <= i < |xs| && xs[i] == ys[j];
      KeyOfRow(keys, xs[i], w);
      assert sqlKeysList[i] == k;
    }
  }
  // one key: the SQL row equals the RA row
  var sqlRows := groupedRows(g, combos, []);
  var raRowsOut := evalGroup(raRows, keys, aggs);
  assert |sqlRows| == |sqlKeys|;
  assert |raRowsOut| == |raKeys|;
  forall k | k in sqlKeys
    ensures seq(|items|, i_map requires 0 <= i_map < |items| => var it := items[i_map]; itemValue(it, [], k,
        (var s_map := SeqFilter((fs: seq<Frame>) => rowEq(keyOf(groupBy, fs, []), k), combos);
          seq(|s_map|, i_map requires 0 <= i_map < |s_map| => var fs_2 := s_map[i_map]; (fs_2 + [])))))
      == k + seq(|aggs|, i_map requires 0 <= i_map < |aggs| => var a := aggs[i_map];
        aggregate(a.func, (var s_map := groupRows(ys, keys, k); seq(|s_map|, i_map requires 0 <= i_map < |s_map| => var r := s_map[i_map]; argValue(r, a.arg)))))
  {
    GroupKeyRow(xs, ys, w, keys, aggs, groupBy, items, combos, k);
  }
  forall x | x in sqlRows ensures x in raRowsOut {
    var i :| 0 <= i < |sqlKeys| && sqlRows[i] == x;
    var k := sqlKeys[i];
    assert k in raKeys;
    var j :| 0 <= j < |raKeys| && raKeys[j] == k;
    assert raRowsOut[j] == x;
  }
  forall x | x in raRowsOut ensures x in sqlRows {
    var j :| 0 <= j < |raKeys| && raRowsOut[j] == x;
    var k := raKeys[j];
    assert k in sqlKeys;
    var i :| 0 <= i < |sqlKeys| && sqlKeys[i] == k;
    assert sqlRows[i] == x;
  }
}

lemma SelectDistinct(s: Select, outer: seq<Frame>, db: Database)
  requires s.distinct
  ensures NoRepeats(evalSelect(s, outer, db).rows)
{
  var where := s.where;
  var items := s.items;
  var combos := SeqFilter((fs: seq<Frame>) => evalSqlCond(where, (fs + outer), db).true_?, evalFrom(s.from, outer, db));
  var rows := (if s.grouped then groupedRows(s, combos, outer) else seq(|combos|, i_map requires 0 <= i_map < |combos| => var fs := combos[i_map]; seq(|items|, i_map requires 0 <= i_map < |items| => var it := items[i_map]; itemValue(it, (fs + outer), [], []))));
  assert evalSelect(s, outer, db).rows == dedup(rows);
  DedupMem(rows);
}

/** SELECT DISTINCT t0.c0 AS c0, … FROM (q) AS t0: the rows of q, each once */
lemma DistinctAll(q: Query, rows: seq<seq<Value>>, w: int, db: Database, d: Select, dres: Rel)
  requires Good(q, rows, w, db)
  requires d == Select(true, passItems(0, range(w), 0), From.one(Source.query(q), 0), SqlCond.true_, false, [])
  requires dres == evalSelect(d, [], db)
  ensures forall x :: x in dres.rows ==> x in rows
  ensures forall x :: x in rows ==> x in dres.rows
  ensures NoRepeats(dres.rows) && RowsWide(dres.rows, w)
  ensures dres.columns == posNames(w)
{
  var Q := evalQuery(q, db);
  assert Q == evalSource(d.from.src, db);
  OneSelectMem(d, [], db, Q);
  forall r | r in Q.rows ensures ItemsRow(d.items, [Frame(d.from.alias, Q.columns, r)] + []) == r {
    assert r in rows;
    PosNamesFacts(w);
    BoundRow([Frame(0, posNames(|r|), r)] + [], 0, r);
    PassAll([Frame(0, posNames(|r|), r)] + [], r, w);
  }
  forall x | x in rows ensures x in dres.rows {
    assert x in Q.rows;
    assert evalSqlCond(d.where, [Frame(d.from.alias, Q.columns, x)] + [], db).true_?;
  }
  SelectDistinct(d, [], db);
  PassAllNames(w);
}

lemma {:isolate_assertions} TrGroup(keys: seq<int>, aggs: seq<Agg>, input: RA, db: Database)
  requires WF(db) && valid(RA.group(keys, aggs, input), db)
  requires Good(translate(input, db), evalRA(input, db), width(input, db), db)
  ensures Good(translate(RA.group(keys, aggs, input), db), evalRA(RA.group(keys, aggs, input), db), width(RA.group(keys, aggs, input), db), db)
{
  var w := width(input, db);
  var q := translate(input, db);
  var nk := |keys|;
  var d := Select(true, passItems(0, range(w), 0), From.one(Source.query(q), 0), SqlCond.true_, false, []);
  var g := Select(false, keyItems(nk, 0) + aggItems(aggs, 0, nk), From.one(Source.query(Query.select(d)), 0), SqlCond.true_, true, refs(keys, 0));
  assert translate(RA.group(keys, aggs, input), db) == Query.select(g);
  var dres := evalSelect(d, [], db);
  assert evalQuery(Query.select(d), db) == dres;
  DistinctAll(q, evalRA(input, db), w, db, d, dres);
  assert dres == evalSource(g.from.src, db);
  var fr := evalFrom(g.from, [], db);
  var combos := MapSeq((r: seq<Value>) => [Frame(0, posNames(w), r)], dres.rows);
  assert fr == combos;
  FilterAllTrue((fs: seq<Frame>) => evalSqlCond(g.where, (fs + []), db).true_?, fr);
  var res := evalSelect(g, [], db);
  assert evalQuery(Query.select(g), db) == res;
  assert res.rows == groupedRows(g, combos, []);
  assert forall a :: a in aggs ==> -1 <= a.arg < w;
  GroupRows(dres.rows, evalRA(input, db), w, keys, aggs, g, combos);
  GroupNames(nk, aggs);
  Arity(RA.group(keys, aggs, input), db);
}

// ─── The theorem ────────────────────────────────────────────────────────────

lemma Tr(e: RA, db: Database)
  requires WF(db) && valid(e, db)
  ensures Good(translate(e, db), evalRA(e, db), width(e, db), db)
  decreases e
{
  match e {
    case table(t) => TrTable(t, db);
    case select(c, input) => Tr(input, db); TrSelect(c, input, db);
    case project(cols, input) => Tr(input, db); TrProject(cols, input, db);
    case product(l, r) => Tr(l, db); Tr(r, db); TrProduct(l, r, db);
    case join(pairs, keep, l, r) => Tr(l, db); Tr(r, db); TrJoin(pairs, keep, l, r, db);
    case theta(c, l, r) => Tr(l, db); Tr(r, db); TrTheta(c, l, r, db);
    case outer(kind, c, l, r) => Tr(l, db); Tr(r, db); TrOuter(kind, c, l, r, db);
    case setop(op, perm, l, r) => Tr(l, db); Tr(r, db); TrSetop(op, perm, l, r, db);
    case semi(anti, pairs, l, r) => Tr(l, db); Tr(r, db); TrSemi(anti, pairs, l, r, db);
    case divide(keep, pairs, l, r) => Tr(l, db); Tr(r, db); TrDivide(keep, pairs, l, r, db);
    case group(keys, aggs, input) => Tr(input, db); TrGroup(keys, aggs, input, db);
  }
}

lemma FinalItemsAt(names: seq<string>, i: int, n: int)
  requires 0 <= i <= n
  ensures |finalItems(names, i, n)| == n - i
  ensures forall j :: 0 <= j < n - i ==> (finalItems(names, i, n)[j] ==
    Item.expr(ref(0, i + j), ColName.name(if i + j < |names| then names[i + j] else "")))
  decreases n - i
{
  if i < n { FinalItemsAt(names, i + 1, n); }
}

/** The outermost SELECT: distinct rows of the expression, under the user's names */
lemma FinalCorrect(e: RA, db: Database, names: seq<string>)
  requires WF(db) && valid(e, db) && |names| == width(e, db)
  ensures forall r :: r in evalQuery(finalQuery(e, db, names), db).rows <==> r in evalRA(e, db)
  ensures NoRepeats(evalQuery(finalQuery(e, db, names), db).rows)
  ensures evalQuery(finalQuery(e, db, names), db).columns == nameList(names)
{
  Tr(e, db);
  var w := width(e, db);
  var q := translate(e, db);
  var s := Select(true, finalItems(names, 0, w), From.one(Source.query(q), 0), SqlCond.true_, false, []);
  assert finalQuery(e, db, names) == Query.select(s);
  var res := evalSelect(s, [], db);
  assert evalQuery(Query.select(s), db) == res;
  var Q := evalQuery(q, db);
  assert Q == evalSource(s.from.src, db);
  OneSelectMem(s, [], db, Q);
  FinalItemsAt(names, 0, w);
  var rows := evalRA(e, db);
  forall r | r in Q.rows ensures ItemsRow(s.items, [Frame(s.from.alias, Q.columns, r)] + []) == r {
    assert r in rows;
    PosNamesFacts(w);
    BoundRow([Frame(0, posNames(|r|), r)] + [], 0, r);
  }
  forall x | x in rows ensures x in res.rows {
    assert x in Q.rows;
    assert evalSqlCond(s.where, [Frame(s.from.alias, Q.columns, x)] + [], db).true_?;
  }
  SelectDistinct(s, [], db);
}
