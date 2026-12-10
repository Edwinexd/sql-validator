// The specification of the parser (parser.ts): the grammar of docs/ra-grammar.ebnf,
// rule by rule, over the lexer's tokens, with the syntax tree each derivation gives.
//
// G<Rule>(t, i, j, x) says the tokens t[i..j] derive <Rule> with tree x. The
// theorem on parseProgram is that the parser returns a program exactly when the
// tokens derive one (GProgram), and returns that program. As the parser is
// deterministic, this also shows that a program has only one syntax tree.
//
// Terminals are token kinds; CALL_LPAREN is a "(" written directly after an
// identifier. Lists are written left-nested (the last element is split off),
// which is the same language as the grammar's { "," x } repetitions.

// ─── Terminals ──────────────────────────────────────────────────────────────

ghost predicate K(t: seq<Token>, i: int, k: TokKind) { 0 <= i < |t| && t[i].kind == k }

/** CALL_LPAREN: a "(" directly after an identifier, with no space */
ghost predicate CallParen(t: seq<Token>, i: int)
{
  K(t, i, TokKind.LPAREN) && K(t, i - 1, TokKind.IDENTIFIER) && t[i].pos == t[i - 1].end
}

/** The text of an identifier at i */
ghost function W(t: seq<Token>, i: int): string { if 0 <= i < |t| then t[i].text else "" }

/** An identifier followed by "←", or by a parenthesised list of identifiers and then "←", begins an assignment */
ghost predicate AssignStart(t: seq<Token>, i: int)
{
  K(t, i, TokKind.IDENTIFIER) &&
  (K(t, i + 1, TokKind.ASSIGN) || exists k, ns {:trigger GParenNames(t, i + 1, k, ns)} :: GParenNames(t, i + 1, k, ns) && K(t, k, TokKind.ASSIGN))
}

/** ";" at every position in [i, j) */
ghost predicate GSemis(t: seq<Token>, i: int, j: int)
{
  0 <= i <= j <= |t| && forall k :: i <= k < j ==> K(t, k, TokKind.SEMICOLON)
}

/** ASCII upper case: aggregate names are stored as COUNT, SUM, … */
ghost function Upper(s: string): string
{
  seq(|s|, k requires 0 <= k < |s| => if 0x61 <= s[k] as int <= 0x7a then (s[k] as int - 32) as char else s[k])
}

// ─── Columns and lists of names ─────────────────────────────────────────────

/** column = IDENT , [ "." , IDENT ] */
ghost predicate GColumn(t: seq<Token>, i: int, j: int, c: ColumnRef)
{
  K(t, i, TokKind.IDENTIFIER) &&
  ((j == i + 1 && c == ColumnRef(None, W(t, i))) ||
   (j == i + 3 && K(t, i + 1, TokKind.DOT) && K(t, i + 2, TokKind.IDENTIFIER) && c == ColumnRef(Some(W(t, i)), W(t, i + 2))))
}

/** columns = column , { "," , column } */
ghost predicate GColumns(t: seq<Token>, i: int, j: int, cs: seq<ColumnRef>)
  decreases j - i
{
  (|cs| == 1 && GColumn(t, i, j, cs[0])) ||
  (|cs| > 1 && exists k :: i < k < j && GColumns(t, i, k, cs[..|cs| - 1]) && K(t, k, TokKind.COMMA) && GColumn(t, k + 1, j, cs[|cs| - 1]))
}

/** IDENT , { "," , IDENT } (inside ρ S(…) and x(…) ←) */
ghost predicate GNames(t: seq<Token>, i: int, j: int, ns: seq<string>)
  decreases j - i
{
  (|ns| == 1 && j == i + 1 && K(t, i, TokKind.IDENTIFIER) && ns[0] == W(t, i)) ||
  (|ns| > 1 && j >= i + 3 && GNames(t, i, j - 2, ns[..|ns| - 1]) && K(t, j - 2, TokKind.COMMA) &&
   K(t, j - 1, TokKind.IDENTIFIER) && ns[|ns| - 1] == W(t, j - 1))
}

/** lparen , IDENT , { "," , IDENT } , ")" */
ghost predicate GParenNames(t: seq<Token>, i: int, j: int, ns: seq<string>)
{
  K(t, i, TokKind.LPAREN) && K(t, j - 1, TokKind.RPAREN) && i + 1 < j - 1 && GNames(t, i + 1, j - 1, ns)
}

/** [ x ] or x: a subscript written in brackets or plainly */
ghost predicate Bracketed(t: seq<Token>, i: int, j: int)
{
  K(t, i, TokKind.LBRACKET) && K(t, j - 1, TokKind.RBRACKET) && i + 1 < j - 1
}

// ─── Conditions ─────────────────────────────────────────────────────────────

/** comparator = "=" | "<>" | "<" | ">" | "<=" | ">=" (stored as those strings) */
ghost predicate GComparator(t: seq<Token>, i: int, op: string)
{
  (K(t, i, TokKind.EQ) && op == "=") || (K(t, i, TokKind.NEQ) && op == "<>") ||
  (K(t, i, TokKind.LT) && op == "<") || (K(t, i, TokKind.GT) && op == ">") ||
  (K(t, i, TokKind.LTE) && op == "<=") || (K(t, i, TokKind.GTE) && op == ">=")
}

/** value = STRING | NUMBER | IDENT , CALL_LPAREN , [ value , { "," , value } ] , ")" | column */
ghost predicate GValue(t: seq<Token>, i: int, j: int, v: ValueExpr)
  decreases j - i, 0
{
  match v
  case string_(s) => K(t, i, TokKind.STRING) && j == i + 1 && s == W(t, i)
  case number(s) => K(t, i, TokKind.NUMBER) && j == i + 1 && s == W(t, i)
  case columnRef(c) => GColumn(t, i, j, c)
  case functionCall(name, args) =>
    K(t, i, TokKind.IDENTIFIER) && name == W(t, i) && CallParen(t, i + 1) && K(t, j - 1, TokKind.RPAREN) &&
    i + 2 <= j - 1 && GArgs(t, i + 2, j - 1, args)
}

/** [ value , { "," , value } ]: a function's arguments, possibly none */
ghost predicate GArgs(t: seq<Token>, i: int, j: int, args: seq<ValueExpr>)
  decreases j - i, 1
{
  (|args| == 0 && i == j) ||
  (|args| == 1 && i < j && GValue(t, i, j, args[0])) ||
  (|args| > 1 && exists k :: i < k < j && GArgs(t, i, k, args[..|args| - 1]) && K(t, k, TokKind.COMMA) && GValue(t, k + 1, j, args[|args| - 1]))
}

/** comparison = lparen , condition , ")" | value , comparator , value */
ghost predicate GComparison(t: seq<Token>, i: int, j: int, c: ConditionNode)
  decreases j - i, 0
{
  (K(t, i, TokKind.LPAREN) && K(t, j - 1, TokKind.RPAREN) && i + 1 < j - 1 && GCond(t, i + 1, j - 1, c)) ||
  (c.comparison? && (exists k :: i < k < j - 1 &&
                       GValue(t, i, k, c.left_comparison) && GComparator(t, k, c.op) && GValue(t, k + 1, j, c.right_comparison)))
}

/** negation = "not" , negation | comparison */
ghost predicate GNegation(t: seq<Token>, i: int, j: int, c: ConditionNode)
  decreases j - i, 1
{
  (c.not? && K(t, i, TokKind.NOT) && i + 1 < j && GNegation(t, i + 1, j, c.operand)) || GComparison(t, i, j, c)
}

/** conjunction = negation , { "and" , negation } */
ghost predicate GConjunction(t: seq<Token>, i: int, j: int, c: ConditionNode)
  decreases j - i, 2
{
  GNegation(t, i, j, c) ||
  (c.and? && exists k :: i < k < j - 1 && GConjunction(t, i, k, c.left_and) && K(t, k, TokKind.AND) && GNegation(t, k + 1, j, c.right_and))
}

/** condition = conjunction , { "or" , conjunction } */
ghost predicate GCond(t: seq<Token>, i: int, j: int, c: ConditionNode)
  decreases j - i, 3
{
  GConjunction(t, i, j, c) ||
  (c.or? && exists k :: i < k < j - 1 && GCond(t, i, k, c.left_or) && K(t, k, TokKind.OR) && GConjunction(t, k + 1, j, c.right_or))
}

/** subscript_condition = "[" , condition , "]" | condition */
ghost predicate GSubCond(t: seq<Token>, i: int, j: int, c: ConditionNode)
{
  (Bracketed(t, i, j) && GCond(t, i + 1, j - 1, c)) || GCond(t, i, j, c)
}

// ─── Subscripts ─────────────────────────────────────────────────────────────

/** π's subscript: "[" , columns , "]" | columns */
ghost predicate GSubColumns(t: seq<Token>, i: int, j: int, cs: seq<ColumnRef>)
{
  (Bracketed(t, i, j) && GColumns(t, i + 1, j - 1, cs)) || GColumns(t, i, j, cs)
}

/** mapping = IDENT , "→" , IDENT ;  mapping , { "," , mapping } */
ghost predicate GMappings(t: seq<Token>, i: int, j: int, ms: seq<RenameMapping>)
  decreases j - i
{
  j >= i + 3 && |ms| >= 1 &&
  K(t, j - 3, TokKind.IDENTIFIER) && K(t, j - 2, TokKind.ARROW) && K(t, j - 1, TokKind.IDENTIFIER) &&
  ms[|ms| - 1] == RenameMapping(W(t, j - 3), W(t, j - 1)) &&
  ((|ms| == 1 && j == i + 3) || (|ms| > 1 && j - 4 > i && K(t, j - 4, TokKind.COMMA) && GMappings(t, i, j - 4, ms[..|ms| - 1])))
}

/**
 * renaming = IDENT , [ CALL_LPAREN , IDENT , { "," , IDENT } , ")" ] | mapping , { "," , mapping }.
 * The first renames the relation (and its columns, in order); the second renames columns.
 */
ghost predicate GRenaming(t: seq<Token>, i: int, j: int, maps: seq<RenameMapping>, rel: Option<string>, names: Option<seq<string>>)
{
  (maps == [] && rel == Some(W(t, i)) && K(t, i, TokKind.IDENTIFIER) &&
   ((names.None? && j == i + 1) || (names.Some? && CallParen(t, i + 1) && GParenNames(t, i + 1, j, names.value)))) ||
  (rel.None? && names.None? && GMappings(t, i, j, maps))
}

/** ρ's subscript: "[" , renaming , "]" | renaming */
ghost predicate GSubRenaming(t: seq<Token>, i: int, j: int, maps: seq<RenameMapping>, rel: Option<string>, names: Option<seq<string>>)
{
  (Bracketed(t, i, j) && GRenaming(t, i + 1, j - 1, maps, rel, names)) || GRenaming(t, i, j, maps, rel, names)
}

/** aggregate = IDENT , CALL_LPAREN , ( column | "*" ) , ")" , [ "as" , IDENT ] */
ghost predicate GAggregate(t: seq<Token>, i: int, j: int, a: AggregateExpr)
{
  K(t, i, TokKind.IDENTIFIER) && a.func == Upper(W(t, i)) && CallParen(t, i + 1) &&
  exists k :: i + 2 < k < j &&
    ((K(t, i + 2, TokKind.STAR) && k == i + 3 && a.column == ColumnRef(None, "*")) || GColumn(t, i + 2, k, a.column)) &&
    K(t, k, TokKind.RPAREN) &&
    ((a.alias.None? && j == k + 1) ||
     (a.alias.Some? && j == k + 3 && K(t, k + 1, TokKind.AS) && K(t, k + 2, TokKind.IDENTIFIER) && a.alias.value == W(t, k + 2)))
}

/** aggregates = aggregate , { "," , aggregate } */
ghost predicate GAggregates(t: seq<Token>, i: int, j: int, as_: seq<AggregateExpr>)
  decreases j - i
{
  (|as_| == 1 && GAggregate(t, i, j, as_[0])) ||
  (|as_| > 1 && exists k :: i < k < j && GAggregates(t, i, k, as_[..|as_| - 1]) && K(t, k, TokKind.COMMA) && GAggregate(t, k + 1, j, as_[|as_| - 1]))
}

/** grouping = columns , [ [ ";" | "," ] , aggregates ] | [ ";" ] , aggregates */
ghost predicate GGrouping(t: seq<Token>, i: int, j: int, keys: seq<ColumnRef>, aggs: seq<AggregateExpr>)
{
  (|aggs| == 0 && GColumns(t, i, j, keys)) ||
  (|keys| > 0 && |aggs| > 0 && (exists k :: i < k < j && GColumns(t, i, k, keys) &&
                                  (GAggregates(t, k, j, aggs) || ((K(t, k, TokKind.SEMICOLON) || K(t, k, TokKind.COMMA)) && GAggregates(t, k + 1, j, aggs))))) ||
  (|keys| == 0 && (GAggregates(t, i, j, aggs) || (K(t, i, TokKind.SEMICOLON) && GAggregates(t, i + 1, j, aggs))))
}

/** γ's subscript: "[" , grouping , "]" | grouping */
ghost predicate GSubGrouping(t: seq<Token>, i: int, j: int, keys: seq<ColumnRef>, aggs: seq<AggregateExpr>)
{
  (Bracketed(t, i, j) && GGrouping(t, i + 1, j - 1, keys, aggs)) || GGrouping(t, i, j, keys, aggs)
}

/** The aggregates after "columns γ": "[" , aggregates , "]" | aggregates */
ghost predicate GSubAggregates(t: seq<Token>, i: int, j: int, aggs: seq<AggregateExpr>)
{
  (Bracketed(t, i, j) && GAggregates(t, i + 1, j - 1, aggs)) || GAggregates(t, i, j, aggs)
}

/** sort_key = column , [ "asc" | "desc" ] */
ghost predicate GSortKey(t: seq<Token>, i: int, j: int, s: SortColumn)
{
  exists k :: i < k <= j && GColumn(t, i, k, s.column) &&
    ((j == k && !s.desc) || (j == k + 1 && K(t, k, TokKind.ASC) && !s.desc) || (j == k + 1 && K(t, k, TokKind.DESC) && s.desc))
}

/** sorting = sort_key , { "," , sort_key } */
ghost predicate GSorting(t: seq<Token>, i: int, j: int, ss: seq<SortColumn>)
  decreases j - i
{
  (|ss| == 1 && GSortKey(t, i, j, ss[0])) ||
  (|ss| > 1 && exists k :: i < k < j && GSorting(t, i, k, ss[..|ss| - 1]) && K(t, k, TokKind.COMMA) && GSortKey(t, k + 1, j, ss[|ss| - 1]))
}

/** τ's subscript: "[" , sorting , "]" | sorting */
ghost predicate GSubSorting(t: seq<Token>, i: int, j: int, ss: seq<SortColumn>)
{
  (Bracketed(t, i, j) && GSorting(t, i + 1, j - 1, ss)) || GSorting(t, i, j, ss)
}

// ─── A "(" directly after a name, before the operand ─────────────────────────
//
// After a condition, a renaming or a grouping written without brackets, the
// operand may begin with a "(" written directly after the subscript's last name
// (σ a = b(R), ρ S(R), γ city(R)) exactly when the subscript cannot read that
// name and parenthesis as its own: a function call the condition goes on from,
// ρ's column list, or γ's aggregates, each followed by what may follow it there.

/** A token that can begin the operand after a subscript (other than a "(" directly after a name) */
ghost predicate StartsOp(t: seq<Token>, p: int)
{
  (K(t, p, TokKind.IDENTIFIER) && !AssignStart(t, p)) || (K(t, p, TokKind.LPAREN) && !CallParen(t, p)) ||
  K(t, p, TokKind.SIGMA) || K(t, p, TokKind.PI) || K(t, p, TokKind.RHO) || K(t, p, TokKind.GAMMA) ||
  K(t, p, TokKind.TAU) || K(t, p, TokKind.DELTA)
}

/** A token that can begin an operand, any "(" included */
ghost predicate StartsOpAny(t: seq<Token>, p: int) { StartsOp(t, p) || K(t, p, TokKind.LPAREN) }

/** A comparator */
ghost predicate CmpAt(t: seq<Token>, p: int)
{
  K(t, p, TokKind.EQ) || K(t, p, TokKind.NEQ) || K(t, p, TokKind.LT) || K(t, p, TokKind.GT) || K(t, p, TokKind.LTE) || K(t, p, TokKind.GTE)
}

/** name(…) at i is a function call that a condition goes on from: a comparator, and, or, or an operand */
ghost predicate CallViable(t: seq<Token>, i: int)
{
  exists m, args {:trigger GValue(t, i, m, ValueExpr.functionCall(W(t, i), args))} ::
    GValue(t, i, m, ValueExpr.functionCall(W(t, i), args)) &&
    (CmpAt(t, m) || K(t, m, TokKind.AND) || K(t, m, TokKind.OR) || StartsOpAny(t, m))
}

/** (a, b) at k is a list of names followed by an operand */
ghost predicate ListViable(t: seq<Token>, k: int)
{
  exists m, ns {:trigger GParenNames(t, k, m, ns)} :: GParenNames(t, k, m, ns) && StartsOpAny(t, m)
}

/** Aggregates start at i, followed by an operand */
ghost predicate AggViable(t: seq<Token>, i: int)
{
  exists m, as_ {:trigger GAggregates(t, i, m, as_)} :: GAggregates(t, i, m, as_) && StartsOpAny(t, m)
}

/** The operand after a condition may start at k */
ghost predicate CondParenOK(t: seq<Token>, k: int) { !CallParen(t, k) || !CallViable(t, k - 1) }

/** The operand after a renaming may start at k */
ghost predicate RenameParenOK(t: seq<Token>, k: int) { !CallParen(t, k) || !ListViable(t, k) }

/** The operand after a grouping may start at k */
ghost predicate GroupParenOK(t: seq<Token>, k: int) { !CallParen(t, k) || !AggViable(t, k - 1) }

// ─── Relation expressions ───────────────────────────────────────────────────

/**
 * unary = "σ" , subscript_condition , unary | "π" … | "ρ" … | "γ" … | "τ" … | "δ" , unary
 *       | columns , "γ" , ( "[" , aggregates , "]" | aggregates ) , unary
 *       | IDENT | lparen , expression , ")"
 * After a condition, a renaming or a grouping, the operand starts with a "("
 * written directly after a name (CALL_LPAREN) only when the subscript cannot read
 * it (CondParenOK, RenameParenOK, GroupParenOK).
 */
ghost predicate GUnary(t: seq<Token>, i: int, j: int, n: RANode)
  decreases j - i, 0
{
  (K(t, i, TokKind.LPAREN) && K(t, j - 1, TokKind.RPAREN) && i + 1 < j - 1 && GExpr(t, i + 1, j - 1, n)) ||
  match n
  case table(name) => K(t, i, TokKind.IDENTIFIER) && j == i + 1 && name == W(t, i) && !AssignStart(t, i)
  case selection(c, r) =>
    K(t, i, TokKind.SIGMA) && exists k :: i + 1 < k < j && GSubCond(t, i + 1, k, c) && GUnary(t, k, j, r) && CondParenOK(t, k)
  case projection(cs, r) =>
    K(t, i, TokKind.PI) && exists k :: i + 1 < k < j && GSubColumns(t, i + 1, k, cs) && GUnary(t, k, j, r)
  case rename(maps, r, rel, names) =>
    K(t, i, TokKind.RHO) && exists k :: i + 1 < k < j && GSubRenaming(t, i + 1, k, maps, rel, names) && GUnary(t, k, j, r) && RenameParenOK(t, k)
  case group(keys, aggs, r) =>
    (K(t, i, TokKind.GAMMA) && exists k :: i + 1 < k < j && GSubGrouping(t, i + 1, k, keys, aggs) && GUnary(t, k, j, r) && GroupParenOK(t, k)) ||
    (exists k, m :: i < k && k + 1 < m < j && GColumns(t, i, k, keys) && K(t, k, TokKind.GAMMA) &&
       GSubAggregates(t, k + 1, m, aggs) && GUnary(t, m, j, r) && GroupParenOK(t, m))
  case sort(ss, r) =>
    K(t, i, TokKind.TAU) && exists k :: i + 1 < k < j && GSubSorting(t, i + 1, k, ss) && GUnary(t, k, j, r)
  case distinct(r) => K(t, i, TokKind.DELTA) && i + 1 < j && GUnary(t, i + 1, j, r)
  case _ => false
}

/** The binary operators that take no condition, and the tree each builds */
ghost predicate PlainJoinOp(t: seq<Token>, k: int, n: RANode)
{
  (n.crossProduct? && (K(t, k, TokKind.CROSS) || K(t, k, TokKind.STAR))) ||
  (n.naturalJoin? && (K(t, k, TokKind.NATJOIN) || K(t, k, TokKind.JOIN))) ||
  (n.division? && K(t, k, TokKind.DIVIDE)) ||
  (n.leftSemiJoin? && K(t, k, TokKind.LEFTSEMIJOIN)) ||
  (n.rightSemiJoin? && K(t, k, TokKind.RIGHTSEMIJOIN)) ||
  (n.antiJoin? && K(t, k, TokKind.ANTIJOIN))
}

/** The binary operators with a condition: ⋈ cond (θ-join), ⟕ ⟖ ⟗ */
ghost predicate CondJoinOp(t: seq<Token>, k: int, n: RANode)
{
  (n.thetaJoin? && (K(t, k, TokKind.NATJOIN) || K(t, k, TokKind.JOIN))) ||
  (n.leftJoin? && K(t, k, TokKind.LEFTJOIN)) ||
  (n.rightJoin? && K(t, k, TokKind.RIGHTJOIN)) ||
  (n.fullJoin? && K(t, k, TokKind.FULLJOIN))
}

/** join = unary , { join_op , unary }, left-associative */
ghost predicate GJoin(t: seq<Token>, i: int, j: int, n: RANode)
  decreases j - i, 1
{
  GUnary(t, i, j, n) ||
  ((n.crossProduct? || n.naturalJoin? || n.division? || n.leftSemiJoin? || n.rightSemiJoin? || n.antiJoin?) &&
   exists k :: i < k < j - 1 && GJoin(t, i, k, n.left) && PlainJoinOp(t, k, n) && GUnary(t, k + 1, j, n.right)) ||
  ((n.thetaJoin? || n.leftJoin? || n.rightJoin? || n.fullJoin?) &&
   exists k, m :: i < k && k + 1 < m < j && GJoin(t, i, k, n.left) && CondJoinOp(t, k, n) &&
     GSubCond(t, k + 1, m, n.condition) && GUnary(t, m, j, n.right) && CondParenOK(t, m))
}

/** intersection = join , { "∩" , join } */
ghost predicate GInter(t: seq<Token>, i: int, j: int, n: RANode)
  decreases j - i, 2
{
  GJoin(t, i, j, n) ||
  (n.intersect? && exists k :: i < k < j - 1 && GInter(t, i, k, n.left) && K(t, k, TokKind.INTERSECT) && GJoin(t, k + 1, j, n.right))
}

/** expression = intersection , { ( "∪" | "−" ) , intersection } */
ghost predicate GExpr(t: seq<Token>, i: int, j: int, n: RANode)
  decreases j - i, 3
{
  GInter(t, i, j, n) ||
  ((n.union? || n.difference?) && (exists k :: i < k < j - 1 && GExpr(t, i, k, n.left) &&
                                     ((n.union? && K(t, k, TokKind.UNION)) || (n.difference? && K(t, k, TokKind.MINUS))) && GInter(t, k + 1, j, n.right)))
}

// ─── Programs ───────────────────────────────────────────────────────────────

/** assignment = IDENT , [ lparen , IDENT , { "," , IDENT } , ")" ] , "←" , expression */
ghost predicate GAssignment(t: seq<Token>, i: int, j: int, a: Assignment)
{
  K(t, i, TokKind.IDENTIFIER) && a.name == W(t, i) &&
  exists k :: i < k < j - 1 && K(t, k, TokKind.ASSIGN) &&
    ((a.columns.None? && k == i + 1) || (a.columns.Some? && GParenNames(t, i + 1, k, a.columns.value))) &&
    GExpr(t, k + 1, j, a.expr)
}

/**
 * statements = assignment , { ";" } , [ statements ] | expression , { ";" }, from i to the end.
 * The result is the final expression, or the relation assigned last. A statement
 * that starts with γ or "(" needs a ";" before it, or it would continue the one before
 * (in x ← R γ … (S), R is a grouping column).
 */
ghost predicate GStatements(t: seq<Token>, i: int, asg: seq<Assignment>, res: RANode)
  decreases |asg|
{
  (|asg| == 0 && exists j :: i < j <= |t| && GExpr(t, i, j, res) && GSemis(t, j, |t|)) ||
  (|asg| > 0 && (exists j, k :: i < j <= k <= |t| && GAssignment(t, i, j, asg[0]) && GSemis(t, j, k) &&
                   ((k == |t| && |asg| == 1 && res == RANode.table(asg[0].name)) ||
                   (k < |t| && !K(t, k, TokKind.SEMICOLON) && (!K(t, k - 1, TokKind.SEMICOLON) ==> !K(t, k, TokKind.GAMMA) && !K(t, k, TokKind.LPAREN)) &&
                    GStatements(t, k, asg[1..], res)))))
}

/** program = { ";" } , statements */
ghost predicate GProgram(t: seq<Token>, p: Program)
{
  exists s :: 0 <= s < |t| && GSemis(t, 0, s) && !K(t, s, TokKind.SEMICOLON) && GStatements(t, s, p.assignments, p.result)
}

/** The lexer never emits the end-of-input kind (the parser's lookahead past the last token) */
ghost predicate NoEOF(t: seq<Token>) { forall k :: 0 <= k < |t| ==> t[k].kind != TokKind.EOF }
