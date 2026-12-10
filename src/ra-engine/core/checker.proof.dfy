// Proof that the checker (engine.ts) meets its specification (spec.dfy).
// Verified together with engine.dfy (lemmascript.json: proof-files).

// ─── Identifier equality is an equivalence ──────────────────────────────────

lemma IdentEqFromRefl(a: string, i: int)
  requires 0 <= i <= |a|
  ensures identEqFrom(a, a, i)
  decreases |a| - i
{
  if i < |a| { IdentEqFromRefl(a, i + 1); }
}

lemma IdentEqFromSym(a: string, b: string, i: int)
  requires 0 <= i <= |a| && |a| == |b|
  ensures identEqFrom(a, b, i) == identEqFrom(b, a, i)
  decreases |a| - i
{
  if i < |a| { IdentEqFromSym(a, b, i + 1); }
}

lemma IdentEqFromTrans(a: string, b: string, c: string, i: int)
  requires 0 <= i <= |a| && |a| == |b| && |b| == |c|
  requires identEqFrom(a, b, i) && identEqFrom(b, c, i)
  ensures identEqFrom(a, c, i)
  decreases |a| - i
{
  if i < |a| { IdentEqFromTrans(a, b, c, i + 1); }
}

lemma IdentEqRefl(a: string)
  ensures identEq(a, a)
{
  IdentEqFromRefl(a, 0);
}

lemma IdentEqSym(a: string, b: string)
  ensures identEq(a, b) == identEq(b, a)
{
  if |a| == |b| { IdentEqFromSym(a, b, 0); }
}

lemma IdentEqTrans(a: string, b: string, c: string)
  requires identEq(a, b) && identEq(b, c)
  ensures identEq(a, c)
{
  IdentEqFromTrans(a, b, c, 0);
}

/** identEq is an equivalence relation */
lemma IdentEqEquiv()
  ensures forall a :: identEq(a, a)
  ensures forall a, b :: identEq(a, b) == identEq(b, a)
  ensures forall a, b, c :: identEq(a, b) && identEq(b, c) ==> identEq(a, c)
{
  forall a ensures identEq(a, a) { IdentEqRefl(a); }
  forall a, b ensures identEq(a, b) == identEq(b, a) { IdentEqSym(a, b); }
  forall a, b, c | identEq(a, b) && identEq(b, c) ensures identEq(a, c) { IdentEqTrans(a, b, c); }
}

// ─── Lookups ────────────────────────────────────────────────────────────────

lemma FirstTableAt(tables: seq<TableInfo>, name: string, i: int)
  requires 0 <= i < |tables| && identEq(tables[i].name, name)
  requires forall k :: 0 <= k < i ==> !identEq(tables[k].name, name)
  ensures FirstTable(tables, name) == i
  decreases i
{
  if i > 0 {
    FirstTableAt(tables[1..], name, i - 1);
  }
}

lemma FirstTableNone(tables: seq<TableInfo>, name: string)
  requires forall k :: 0 <= k < |tables| ==> !identEq(tables[k].name, name)
  ensures FirstTable(tables, name) == -1
  decreases |tables|
{
  if |tables| > 0 { FirstTableNone(tables[1..], name); }
}

lemma LastBindingAt(env: seq<Binding>, name: string, i: int)
  requires 0 <= i < |env| && identEq(env[i].name, name)
  requires forall k :: i < k < |env| ==> !identEq(env[k].name, name)
  ensures LastBinding(env, name) == i
  decreases |env|
{
  if i < |env| - 1 { LastBindingAt(env[..|env| - 1], name, i); }
}

lemma LastBindingNone(env: seq<Binding>, name: string)
  requires forall k :: 0 <= k < |env| ==> !identEq(env[k].name, name)
  ensures LastBinding(env, name) == -1
  decreases |env|
{
  if |env| > 0 { LastBindingNone(env[..|env| - 1], name); }
}

// ─── Resolving references ───────────────────────────────────────────────────

lemma DenotedStep(cols: seq<Col>, r: ColumnRef, n: nat)
  ensures DenotedBelow(cols, r, n + 1) == DenotedBelow(cols, r, n) + (if Denotes(cols, r, n) then [n] else [])
{
}

// ─── Number literals ────────────────────────────────────────────────────────

ghost predicate IsDot(s: string, k: int) { 0 <= k < |s| && s[k] as int == 0x2e }

ghost function DotsBelow(s: string, n: nat): nat
  requires n <= |s|
  decreases n
{
  if n == 0 then 0 else DotsBelow(s, n - 1) + (if IsDot(s, n - 1) then 1 else 0)
}

/** At most one dot among the first n characters, as a count and pairwise */
lemma DotsAtMostOne(s: string, n: nat)
  requires n <= |s|
  ensures DotsBelow(s, n) <= 1 <==> forall j, k :: 0 <= j < k < n && IsDot(s, j) ==> !IsDot(s, k)
  decreases n
{
  if n > 0 {
    DotsAtMostOne(s, n - 1);
    if IsDot(s, n - 1) && DotsBelow(s, n - 1) >= 1 {
      DotsSomeDot(s, n - 1);
    }
    if IsDot(s, n - 1) && DotsBelow(s, n - 1) == 0 {
      DotsNoneZero(s, n - 1);
    }
  }
}

lemma DotsSomeDot(s: string, n: nat)
  requires n <= |s| && DotsBelow(s, n) >= 1
  ensures exists j :: 0 <= j < n && IsDot(s, j)
  decreases n
{
  if !IsDot(s, n - 1) { DotsSomeDot(s, n - 1); }
}

lemma DotsNoneZero(s: string, n: nat)
  requires n <= |s| && DotsBelow(s, n) == 0
  ensures forall j :: 0 <= j < n ==> !IsDot(s, j)
  decreases n
{
  if n > 0 { DotsNoneZero(s, n - 1); }
}

// ─── Names in a column list ─────────────────────────────────────────────────

lemma IndexOfAt(cols: seq<Col>, name: string, i: int)
  requires 0 <= i < |cols| && identEq(cols[i].name, name)
  requires forall k :: 0 <= k < i ==> !identEq(cols[k].name, name)
  ensures IndexOf(cols, name) == i
  decreases i
{
  if i > 0 { IndexOfAt(cols[1..], name, i - 1); }
}

lemma IndexOfNone(cols: seq<Col>, name: string)
  requires forall k :: 0 <= k < |cols| ==> !identEq(cols[k].name, name)
  ensures IndexOf(cols, name) == -1
  decreases |cols|
{
  if |cols| > 0 { IndexOfNone(cols[1..], name); }
}

lemma IndexOfFacts(cols: seq<Col>, name: string)
  ensures -1 <= IndexOf(cols, name) < |cols|
  ensures IndexOf(cols, name) >= 0 ==> identEq(cols[IndexOf(cols, name)].name, name)
  ensures IndexOf(cols, name) >= 0 ==> forall k :: 0 <= k < IndexOf(cols, name) ==> !identEq(cols[k].name, name)
  ensures IndexOf(cols, name) == -1 ==> forall k :: 0 <= k < |cols| ==> !identEq(cols[k].name, name)
  decreases |cols|
{
  if |cols| > 0 {
    IndexOfFacts(cols[1..], name);
    if !identEq(cols[0].name, name) {
      forall k | 0 < k < |cols| ensures cols[k] == cols[1..][k - 1] {}
    }
  }
}

lemma OccBelowZero(cols: seq<Col>, name: string, n: nat)
  requires n <= |cols|
  ensures OccBelow(cols, name, n) == 0 <==> forall k :: 0 <= k < n ==> !identEq(cols[k].name, name)
  decreases n
{
  if n > 0 { OccBelowZero(cols, name, n - 1); }
}

/** Two different columns of the same name make it occur at least twice */
lemma OccBelowTwo(cols: seq<Col>, name: string, n: nat, a: int, b: int)
  requires n <= |cols| && 0 <= a < b < n
  requires identEq(cols[a].name, name) && identEq(cols[b].name, name)
  ensures OccBelow(cols, name, n) >= 2
  decreases n
{
  if b < n - 1 { OccBelowTwo(cols, name, n - 1, a, b); }
  else {
    OccBelowZero(cols, name, n - 1);
    OccBelowPos(cols, name, n - 1, a);
  }
}

lemma OccBelowPos(cols: seq<Col>, name: string, n: nat, a: int)
  requires n <= |cols| && 0 <= a < n && identEq(cols[a].name, name)
  ensures OccBelow(cols, name, n) >= 1
{
  OccBelowZero(cols, name, n);
}

/** A name that occurs once is at exactly one position */
lemma OccOnce(cols: seq<Col>, name: string, a: int, b: int)
  requires Occ(cols, name) == 1
  requires 0 <= a < |cols| && 0 <= b < |cols|
  requires identEq(cols[a].name, name) && identEq(cols[b].name, name)
  ensures a == b
{
  if a < b { OccBelowTwo(cols, name, |cols|, a, b); }
  if b < a { OccBelowTwo(cols, name, |cols|, b, a); }
}

/** Occ > 0 exactly when IndexOf finds the name */
lemma OccIndexOf(cols: seq<Col>, name: string)
  ensures Occ(cols, name) > 0 <==> IndexOf(cols, name) >= 0
{
  IndexOfFacts(cols, name);
  OccBelowZero(cols, name, |cols|);
}

/** Occurrence counts agree for equal names */
lemma OccBelowEq(cols: seq<Col>, a: string, b: string, n: nat)
  requires n <= |cols| && identEq(a, b)
  ensures OccBelow(cols, a, n) == OccBelow(cols, b, n)
  decreases n
{
  IdentEqEquiv();
  if n > 0 { OccBelowEq(cols, a, b, n - 1); }
}

lemma OccEq(cols: seq<Col>, a: string, b: string)
  requires identEq(a, b)
  ensures Occ(cols, a) == Occ(cols, b)
{
  OccBelowEq(cols, a, b, |cols|);
}

lemma IndexOfEq(cols: seq<Col>, a: string, b: string)
  requires identEq(a, b)
  ensures IndexOf(cols, a) == IndexOf(cols, b)
  decreases |cols|
{
  IdentEqEquiv();
  if |cols| > 0 { IndexOfEq(cols[1..], a, b); }
}

/** Only position a has the name: it occurs once (or not at all below a) */
lemma OccBelowOnly(cols: seq<Col>, name: string, n: nat, a: int)
  requires n <= |cols| && 0 <= a < |cols| && identEq(cols[a].name, name)
  requires forall k :: 0 <= k < |cols| && k != a ==> !identEq(cols[k].name, name)
  ensures OccBelow(cols, name, n) == (if a < n then 1 else 0)
  decreases n
{
  if n > 0 { OccBelowOnly(cols, name, n - 1, a); }
}

/** Every name occurs once exactly when the names are distinct */
lemma DistinctOcc(cols: seq<Col>)
  ensures (forall i :: 0 <= i < |cols| ==> Occ(cols, cols[i].name) == 1) <==>
          (forall i, j :: 0 <= i < j < |cols| ==> !identEq(cols[i].name, cols[j].name))
{
  IdentEqEquiv();
  if forall i :: 0 <= i < |cols| ==> Occ(cols, cols[i].name) == 1 {
    forall i, j | 0 <= i < j < |cols| ensures !identEq(cols[i].name, cols[j].name) {
      if identEq(cols[i].name, cols[j].name) { OccBelowTwo(cols, cols[i].name, |cols|, i, j); }
    }
  }
  if forall i, j :: 0 <= i < j < |cols| ==> !identEq(cols[i].name, cols[j].name) {
    forall i | 0 <= i < |cols| ensures Occ(cols, cols[i].name) == 1 {
      forall k | 0 <= k < |cols| && k != i ensures !identEq(cols[k].name, cols[i].name) {
        if k < i { assert !identEq(cols[k].name, cols[i].name); }
        else { assert !identEq(cols[i].name, cols[k].name); }
      }
      OccBelowOnly(cols, cols[i].name, |cols|, i);
    }
  }
}

// ─── The checker's column lists are the specification's ────────────────────

lemma ColumnListsAreSpec()
  ensures forall cols: seq<Col>, idx: seq<int> :: pickCols(cols, idx) == SpecPickRefs(cols, idx)
  ensures forall names: seq<string>, q: seq<string> :: namedCols(names, q) == FromNames(names, q)
  ensures forall cols: seq<Col>, q: seq<string> :: withQuals(cols, q) == Requalify(cols, q)
  ensures forall names: seq<string> :: aggCols(names) == FromNames(names, [])
{
}

ghost predicate IsBinary(node: RANode)
{
  node.crossProduct? || node.naturalJoin? || node.thetaJoin? || node.leftJoin? || node.rightJoin? ||
  node.fullJoin? || node.leftSemiJoin? || node.rightSemiJoin? || node.antiJoin? || node.union? ||
  node.intersect? || node.difference? || node.division?
}

// ─── Programs ───────────────────────────────────────────────────────────────

lemma SpecEnvStep(asg: seq<Assignment>, db: Database, i: int)
  requires 0 <= i < |asg|
  ensures SpecEnv(asg[..i + 1], db) ==
    match SpecEnv(asg[..i], db)
    case None => None
    case Some(env) => (match SpecBind(asg[i], db, env) case None => None case Some(b) => Some(env + [b]))
{
  assert asg[..i + 1][..i] == asg[..i];
  assert asg[..i + 1][i] == asg[i];
}

/** A failing prefix makes the whole list fail */
lemma SpecEnvPrefixNone(asg: seq<Assignment>, db: Database, k: int)
  requires 0 <= k <= |asg| && SpecEnv(asg[..k], db).None?
  ensures SpecEnv(asg, db).None?
  decreases |asg| - k
{
  if k < |asg| {
    SpecEnvStep(asg, db, k);
    SpecEnvPrefixNone(asg, db, k + 1);
  } else {
    assert asg[..k] == asg;
  }
}
