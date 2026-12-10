/**
 * Relational Algebra engine for sql-validator: verified core, semantics and translation.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * - evalRA: what a relational-algebra expression means, by the textbook
 *   definitions (with SQL's NULL conventions: conditions are three-valued and
 *   only TRUE selects or matches).
 * - evalQuery: what a query of the SQL fragment returns, with SQL's alias and
 *   column name resolution, correlated EXISTS, DISTINCT, GROUP BY and set
 *   operations.
 * - translate: the translation. finalQuery adds the outermost SELECT.
 * - compileCorrect: the theorem that they agree, proven in engine.dfy.
 *
 * Comparisons, literals, scalar functions and aggregates are `extern`: both
 * semantics use the same interpretation, and the theorem holds for every one,
 * so SQLite's and PostgreSQL's alike. The only assumption made about them is
 * that an aggregate depends on the multiset of its inputs, not their order.
 */

import type { AggregateExpr, ColumnRef, ConditionNode, Program, RANode, RenameMapping, SortColumn, ValueExpr } from "./parser";

// ─── Values ─────────────────────────────────────────────────────────────────

export type Value = { tag: "null" } | { tag: "num"; n: number } | { tag: "text"; s: string };
export type Truth = "true" | "false" | "unknown";
/** A row: one value per column */
export type Row = Value[];
export type CmpOp = "eq" | "ne" | "lt" | "gt" | "le" | "ge";
export type Literal = { tag: "num"; text: string } | { tag: "text"; s: string };

const NULL: Value = { tag: "null" };
const EQ: CmpOp = "eq";

/** How the database compares two values (NULL gives unknown) */
//@ extern
export function compareValues(op: CmpOp, a: Value, b: Value): Truth {
  if (a.tag === "null" || b.tag === "null") return "unknown";
  let c = 0;
  if (a.tag === "num" && b.tag === "num") c = a.n < b.n ? -1 : a.n > b.n ? 1 : 0;
  else if (a.tag === "text" && b.tag === "text") c = a.s < b.s ? -1 : a.s > b.s ? 1 : 0;
  else c = a.tag === "num" ? -1 : 1; // SQLite: numbers sort before text
  const r = op === "eq" ? c === 0 : op === "ne" ? c !== 0 : op === "lt" ? c < 0 : op === "gt" ? c > 0 : op === "le" ? c <= 0 : c >= 0;
  return r ? "true" : "false";
}

/** The value a literal denotes */
//@ extern
export function literalValue(l: Literal): Value {
  if (l.tag === "text") return { tag: "text", s: l.s };
  return { tag: "num", n: Number(l.text) };
}

/** A scalar function, such as LOWER or LENGTH */
//@ extern
export function callFunction(name: string, args: Value[]): Value {
  const a = args[0];
  const f = name.toUpperCase();
  if (a === undefined || a.tag === "null") return NULL;
  if (f === "LOWER" && a.tag === "text") return { tag: "text", s: a.s.toLowerCase() };
  if (f === "UPPER" && a.tag === "text") return { tag: "text", s: a.s.toUpperCase() };
  if (f === "LENGTH" && a.tag === "text") return { tag: "num", n: a.s.length };
  if (f === "ABS" && a.tag === "num") return { tag: "num", n: Math.abs(a.n) };
  return NULL;
}

/** An aggregate (COUNT, SUM, AVG, MIN, MAX) over a group's values */
//@ extern
export function aggregate(func: string, values: Value[]): Value {
  const f = func.toUpperCase();
  const present = values.filter((v) => v.tag !== "null");
  if (f === "COUNT") return { tag: "num", n: present.length };
  if (present.length === 0) return NULL;
  const nums = present.map((v) => (v.tag === "num" ? v.n : 0));
  if (f === "SUM") return { tag: "num", n: nums.reduce((s, x) => s + x, 0) };
  if (f === "AVG") return { tag: "num", n: nums.reduce((s, x) => s + x, 0) / nums.length };
  let best = present[0];
  for (const v of present) {
    if (compareValues(f === "MIN" ? "lt" : "gt", v, best) === "true") best = v;
  }
  return best;
}

/** The one assumption about aggregates: they depend on the multiset of inputs */
//@ extern
//@ requires perm(a, b)
//@ ensures aggregate(func, a) === aggregate(func, b)
export function aggregateIgnoresOrder(func: string, a: Value[], b: Value[]): boolean {
  return func === func && a === a && b === b;
}

export function and3(a: Truth, b: Truth): Truth {
  if (a === "false" || b === "false") return "false";
  if (a === "true" && b === "true") return "true";
  return "unknown";
}

export function or3(a: Truth, b: Truth): Truth {
  if (a === "true" || b === "true") return "true";
  if (a === "false" && b === "false") return "false";
  return "unknown";
}

export function not3(a: Truth): Truth {
  if (a === "true") return "false";
  if (a === "false") return "true";
  return "unknown";
}

// ─── Relational algebra, resolved ───────────────────────────────────────────

/** A scalar in a condition: a column by position, a literal, or a function call */
export type Scalar =
  | { tag: "col"; index: number }
  | { tag: "lit"; lit: Literal }
  | { tag: "call"; name: string; args: Scalar[] };

export type Cond =
  | { tag: "cmp"; op: CmpOp; left: Scalar; right: Scalar }
  | { tag: "and"; left: Cond; right: Cond }
  | { tag: "or"; left: Cond; right: Cond }
  | { tag: "not"; inner: Cond };

/** Column `left` of the left operand equals column `right` of the right one */
export type Pair = { left: number; right: number };

/** An aggregate over column `arg`, or over rows (COUNT(*)) when arg is -1 */
export type Agg = { func: string; arg: number };

export type OuterKind = "left" | "right" | "full";
export type SetOp = "union" | "intersect" | "except";

/**
 * An expression the checker has resolved against the catalog. ρ, δ and τ do
 * not appear: as relations (sets), their results equal their operand's.
 */
export type RA =
  | { tag: "table"; table: number }
  | { tag: "select"; cond: Cond; input: RA }
  | { tag: "project"; cols: number[]; input: RA }
  | { tag: "product"; left: RA; right: RA }
  /** Natural join: rows agreeing on every pair; the left columns, then the right columns `keep` */
  | { tag: "join"; pairs: Pair[]; keep: number[]; left: RA; right: RA }
  | { tag: "theta"; cond: Cond; left: RA; right: RA }
  | { tag: "outer"; kind: OuterKind; cond: Cond; left: RA; right: RA }
  /** ∪ ∩ −; the right row is read in the left's column order: column k is perm[k] */
  | { tag: "setop"; op: SetOp; perm: number[]; left: RA; right: RA }
  /** ⋉ (anti false) and ▷ (anti true) on the column pairs */
  | { tag: "semi"; anti: boolean; pairs: Pair[]; left: RA; right: RA }
  /** ÷: keep are the dividend's own columns; pairs match the divisor's columns */
  | { tag: "divide"; keep: number[]; pairs: Pair[]; left: RA; right: RA }
  | { tag: "group"; keys: number[]; aggs: Agg[]; input: RA };

/** A table as the catalog names it, with its columns */
export type TableInfo = { name: string; columns: string[] };

/** The database: catalog and rows. Values may be NULL; rows may repeat. */
export type Database = { tables: TableInfo[]; rows: Value[][][] };

/** The number of columns of an expression's result */
export function width(e: RA, db: Database): number {
  if (e.tag === "table") return e.table >= 0 && e.table < db.tables.length ? db.tables[e.table].columns.length : 0;
  if (e.tag === "select") return width(e.input, db);
  if (e.tag === "project") return e.cols.length;
  if (e.tag === "product") return width(e.left, db) + width(e.right, db);
  if (e.tag === "join") return width(e.left, db) + e.keep.length;
  if (e.tag === "theta") return width(e.left, db) + width(e.right, db);
  if (e.tag === "outer") return width(e.left, db) + width(e.right, db);
  if (e.tag === "setop") return width(e.left, db);
  if (e.tag === "semi") return width(e.left, db);
  if (e.tag === "divide") return e.keep.length;
  return e.keys.length + e.aggs.length;
}

// ─── Lists of rows ──────────────────────────────────────────────────────────

export function at(row: Value[], k: number): Value {
  if (k >= 0 && k < row.length) return row[k];
  return NULL;
}

export function pick(row: Value[], cols: number[]): Value[] {
  return cols.map((k) => at(row, k));
}

export function nulls(n: number): Value[] {
  //@ requires n >= 0
  //@ decreases n
  if (n === 0) return [];
  return [...nulls(n - 1), NULL];
}

/** Every u ++ v, for u in ls and v in rs */
export function product(ls: Value[][], rs: Value[][]): Value[][] {
  //@ decreases ls.length
  if (ls.length === 0) return [];
  return [...rs.map((v) => [...ls[0], ...v]), ...product(ls.slice(1), rs)];
}

/** Structural equality (in the proofs, the same as ==) */
export function valueEq(a: Value, b: Value): boolean {
  if (a.tag === "null") return b.tag === "null";
  if (a.tag === "num") return b.tag === "num" && a.n === b.n;
  return b.tag === "text" && a.s === b.s;
}

export function rowEq(a: Value[], b: Value[]): boolean {
  //@ decreases a.length
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;
  return valueEq(a[0], b[0]) && rowEq(a.slice(1), b.slice(1));
}

export function contains(rows: Value[][], row: Value[]): boolean {
  return rows.some((r) => rowEq(r, row));
}

/** The rows without repeats, first occurrences kept */
export function dedup(rows: Value[][]): Value[][] {
  //@ decreases rows.length
  if (rows.length === 0) return [];
  const rest = dedup(rows.slice(1));
  if (contains(rest, rows[0])) return rest;
  return [rows[0], ...rest];
}

// ─── Relational algebra semantics ───────────────────────────────────────────

export function evalScalar(s: Scalar, row: Value[]): Value {
  if (s.tag === "col") return at(row, s.index);
  if (s.tag === "lit") return literalValue(s.lit);
  return callFunction(s.name, s.args.map((a) => evalScalar(a, row)));
}

export function evalCond(c: Cond, row: Value[]): Truth {
  if (c.tag === "cmp") return compareValues(c.op, evalScalar(c.left, row), evalScalar(c.right, row));
  if (c.tag === "and") return and3(evalCond(c.left, row), evalCond(c.right, row));
  if (c.tag === "or") return or3(evalCond(c.left, row), evalCond(c.right, row));
  return not3(evalCond(c.inner, row));
}

/** u and v agree (compare equal) on every pair */
export function pairsHold(u: Value[], v: Value[], pairs: Pair[]): boolean {
  return pairs.every((p) => compareValues(EQ, at(u, p.left), at(v, p.right)) === "true");
}

/** w and u compare equal on every column in keep */
export function keysMatch(w: Value[], u: Value[], keep: number[]): boolean {
  return keep.every((k) => compareValues(EQ, at(w, k), at(u, k)) === "true");
}

export function argValue(row: Value[], arg: number): Value {
  if (arg < 0) return { tag: "num", n: 1 };
  return at(row, arg);
}

/** The rows of a group: those whose key columns are the key */
export function groupRows(rows: Value[][], keys: number[], key: Value[]): Value[][] {
  return rows.filter((r) => rowEq(pick(r, keys), key));
}

/** γ: one row per distinct key (one row in all when there are no key columns) */
export function evalGroup(rows: Value[][], keys: number[], aggs: Agg[]): Value[][] {
  const set = dedup(rows);
  const groupKeys: Value[][] = keys.length === 0 ? [[]] : dedup(set.map((r) => pick(r, keys)));
  return groupKeys.map((g) => [...g, ...aggs.map((a) => aggregate(a.func, groupRows(set, keys, g).map((r) => argValue(r, a.arg))))]);
}

/** ⋈: each left row with every right row agreeing on the pairs; the left columns, then the right's kept columns */
export function evalJoin(ls: Value[][], rs: Value[][], pairs: Pair[], keep: number[]): Value[][] {
  //@ decreases ls.length
  if (ls.length === 0) return [];
  const u = ls[0];
  return [...rs.filter((v) => pairsHold(u, v, pairs)).map((v) => [...u, ...pick(v, keep)]), ...evalJoin(ls.slice(1), rs, pairs, keep)];
}

export function evalTheta(ls: Value[][], rs: Value[][], c: Cond): Value[][] {
  return product(ls, rs).filter((r) => evalCond(c, r) === "true");
}

/** ⟕ ⟖ ⟗: the θ-join, plus the unmatched rows padded with NULLs */
export function evalOuter(kind: OuterKind, ls: Value[][], rs: Value[][], wl: number, wr: number, c: Cond): Value[][] {
  //@ requires wl >= 0 && wr >= 0
  const inner = evalTheta(ls, rs, c);
  const leftOnly = ls.filter((u) => !rs.some((v) => evalCond(c, [...u, ...v]) === "true")).map((u) => [...u, ...nulls(wr)]);
  const rightOnly = rs.filter((v) => !ls.some((u) => evalCond(c, [...u, ...v]) === "true")).map((v) => [...nulls(wl), ...v]);
  if (kind === "left") return [...inner, ...leftOnly];
  if (kind === "right") return [...inner, ...rightOnly];
  return [...inner, ...leftOnly, ...rightOnly];
}

/** ∪ ∩ −, with the right rows read in the left's column order */
export function evalSetop(op: SetOp, ls: Value[][], rs0: Value[][], perm: number[]): Value[][] {
  const rs = rs0.map((v) => pick(v, perm));
  if (op === "union") return [...ls, ...rs];
  if (op === "intersect") return ls.filter((u) => contains(rs, u));
  return ls.filter((u) => !contains(rs, u));
}

/** ⋉ and ▷ */
export function evalSemi(anti: boolean, ls: Value[][], rs: Value[][], pairs: Pair[]): Value[][] {
  if (anti) return ls.filter((u) => !rs.some((v) => pairsHold(u, v, pairs)));
  return ls.filter((u) => rs.some((v) => pairsHold(u, v, pairs)));
}

/** ÷: the kept columns of dividend rows that, for every divisor row, have a matching dividend row */
export function evalDivide(ls: Value[][], rs: Value[][], keep: number[], pairs: Pair[]): Value[][] {
  return ls.filter((u) => rs.every((s) => ls.some((w) => keysMatch(w, u, keep) && pairsHold(w, s, pairs)))).map((u) => pick(u, keep));
}

/** The rows of the relation an expression denotes (as a set: repeats carry no meaning) */
export function evalRA(e: RA, db: Database): Value[][] {
  if (e.tag === "table") return e.table >= 0 && e.table < db.rows.length ? db.rows[e.table] : [];
  if (e.tag === "select") {
    const c = e.cond;
    return evalRA(e.input, db).filter((r) => evalCond(c, r) === "true");
  }
  if (e.tag === "project") {
    const cols = e.cols;
    return evalRA(e.input, db).map((r) => pick(r, cols));
  }
  if (e.tag === "product") return product(evalRA(e.left, db), evalRA(e.right, db));
  if (e.tag === "join") return evalJoin(evalRA(e.left, db), evalRA(e.right, db), e.pairs, e.keep);
  if (e.tag === "theta") return evalTheta(evalRA(e.left, db), evalRA(e.right, db), e.cond);
  if (e.tag === "outer") return evalOuter(e.kind, evalRA(e.left, db), evalRA(e.right, db), width(e.left, db), width(e.right, db), e.cond);
  if (e.tag === "setop") return evalSetop(e.op, evalRA(e.left, db), evalRA(e.right, db), e.perm);
  if (e.tag === "semi") return evalSemi(e.anti, evalRA(e.left, db), evalRA(e.right, db), e.pairs);
  if (e.tag === "divide") return evalDivide(evalRA(e.left, db), evalRA(e.right, db), e.keep, e.pairs);
  return evalGroup(evalRA(e.input, db), e.keys, e.aggs);
}

// ─── The SQL fragment ───────────────────────────────────────────────────────

/**
 * A column name: a catalog name (base tables, and the outermost SELECT's
 * output), or the generated name c<k> of an inner query's k-th column.
 */
export type ColName = { tag: "name"; s: string } | { tag: "pos"; k: number };

/** alias.column, where the alias is the generated name t<alias> */
export type Expr =
  | { tag: "ref"; alias: number; column: ColName }
  | { tag: "lit"; lit: Literal }
  | { tag: "call"; name: string; args: Expr[] };

export type SqlCond =
  | { tag: "true" }
  | { tag: "cmp"; op: CmpOp; left: Expr; right: Expr }
  | { tag: "and"; left: SqlCond; right: SqlCond }
  | { tag: "or"; left: SqlCond; right: SqlCond }
  | { tag: "not"; inner: SqlCond }
  /** [NOT] EXISTS (subquery), correlated: it sees the enclosing aliases */
  | { tag: "exists"; negated: boolean; query: Select };

/** A FROM source: a base table, or a parenthesised query (closed: sees no outer alias) */
export type Source = { tag: "table"; name: string } | { tag: "query"; query: Query };

export type From =
  | { tag: "one"; src: Source; alias: number }
  | { tag: "cross"; left: Source; la: number; right: Source; ra: number }
  | { tag: "outer"; kind: OuterKind; left: Source; la: number; right: Source; ra: number; on: SqlCond };

/** A SELECT item: an expression, a GROUP BY key (by position), or an aggregate (COUNT(*) when star) */
export type Item =
  | { tag: "expr"; expr: Expr; as: ColName }
  | { tag: "key"; index: number; as: ColName }
  | { tag: "agg"; func: string; star: boolean; arg: Expr; as: ColName };

export type Select = {
  distinct: boolean;
  items: Item[];
  from: From;
  where: SqlCond;
  grouped: boolean;
  groupBy: Expr[];
};

export type Query =
  | { tag: "select"; select: Select }
  | { tag: "setop"; op: SetOp; left: Query; right: Query };

export type Rel = { columns: ColName[]; rows: Value[][] };

/** A FROM alias in scope, bound to one row of its source */
export type Frame = { alias: number; columns: ColName[]; row: Value[] };

// ─── SQL semantics ──────────────────────────────────────────────────────────

export function nameEq(a: ColName, b: ColName): boolean {
  if (a.tag === "name") return b.tag === "name" && a.s === b.s;
  return b.tag === "pos" && a.k === b.k;
}

export function countName(names: ColName[], name: ColName): number {
  return names.filter((n) => nameEq(n, name)).length;
}

export function indexOfName(names: ColName[], name: ColName, i: number): number {
  //@ requires 0 <= i && i <= names.length
  //@ decreases names.length - i
  if (i === names.length) return -1;
  if (nameEq(names[i], name)) return i;
  return indexOfName(names, name, i + 1);
}

/** alias.column: the innermost frame with that alias; the column must be unique in it */
export function lookup(frames: Frame[], alias: number, column: ColName): Value {
  //@ decreases frames.length
  if (frames.length === 0) return NULL;
  const f = frames[0];
  if (f.alias !== alias) return lookup(frames.slice(1), alias, column);
  if (countName(f.columns, column) !== 1) return NULL;
  return at(f.row, indexOfName(f.columns, column, 0));
}

export function evalExpr(e: Expr, frames: Frame[]): Value {
  if (e.tag === "ref") return lookup(frames, e.alias, e.column);
  if (e.tag === "lit") return literalValue(e.lit);
  return callFunction(e.name, e.args.map((a) => evalExpr(a, frames)));
}

export function evalSqlCond(c: SqlCond, frames: Frame[], db: Database): Truth {
  if (c.tag === "true") return "true";
  if (c.tag === "cmp") return compareValues(c.op, evalExpr(c.left, frames), evalExpr(c.right, frames));
  if (c.tag === "and") return and3(evalSqlCond(c.left, frames, db), evalSqlCond(c.right, frames, db));
  if (c.tag === "or") return or3(evalSqlCond(c.left, frames, db), evalSqlCond(c.right, frames, db));
  if (c.tag === "not") return not3(evalSqlCond(c.inner, frames, db));
  const found = evalSelect(c.query, frames, db).rows.length > 0;
  return found !== c.negated ? "true" : "false";
}

/** The catalog table called `name`, or -1 */
export function catalogIndex(tables: TableInfo[], name: string, i: number): number {
  //@ requires 0 <= i && i <= tables.length
  //@ decreases tables.length - i
  if (i === tables.length) return -1;
  if (tables[i].name === name) return i;
  return catalogIndex(tables, name, i + 1);
}

export function nameList(names: string[]): ColName[] {
  return names.map((s) => ({ tag: "name", s: s }) as ColName);
}

export function evalSource(s: Source, db: Database): Rel {
  if (s.tag === "query") return evalQuery(s.query, db);
  const k = catalogIndex(db.tables, s.name, 0);
  if (k >= 0 && k < db.tables.length && k < db.rows.length) return { columns: nameList(db.tables[k].columns), rows: db.rows[k] };
  return { columns: [], rows: [] };
}

/** Every pair of a left and a right row, as the two frames they bind */
export function crossFrames(ls: Value[][], rs: Value[][], la: number, lc: ColName[], ra: number, rc: ColName[]): Frame[][] {
  //@ decreases ls.length
  if (ls.length === 0) return [];
  const u = ls[0];
  return [...rs.map((v) => [{ alias: ra, columns: rc, row: v }, { alias: la, columns: lc, row: u }]), ...crossFrames(ls.slice(1), rs, la, lc, ra, rc)];
}

/** The FROM clause's rows, each as the frames it binds (innermost first) */
export function evalFrom(f: From, outer: Frame[], db: Database): Frame[][] {
  if (f.tag === "one") {
    const src = evalSource(f.src, db);
    const alias = f.alias;
    return src.rows.map((r) => [{ alias: alias, columns: src.columns, row: r }]);
  }
  const l = evalSource(f.left, db);
  const r = evalSource(f.right, db);
  const la = f.la;
  const ra = f.ra;
  const both = crossFrames(l.rows, r.rows, la, l.columns, ra, r.columns);
  if (f.tag === "cross") return both;
  const on = f.on;
  const matched = both.filter((fs) => evalSqlCond(on, [...fs, ...outer], db) === "true");
  const lw = l.columns.length;
  const rw = r.columns.length;
  const leftOnly = l.rows
    .filter((u) => !r.rows.some((v) => evalSqlCond(on, [{ alias: ra, columns: r.columns, row: v }, { alias: la, columns: l.columns, row: u }, ...outer], db) === "true"))
    .map((u) => [{ alias: ra, columns: r.columns, row: nulls(rw) }, { alias: la, columns: l.columns, row: u }]);
  const rightOnly = r.rows
    .filter((v) => !l.rows.some((u) => evalSqlCond(on, [{ alias: ra, columns: r.columns, row: v }, { alias: la, columns: l.columns, row: u }, ...outer], db) === "true"))
    .map((v) => [{ alias: ra, columns: r.columns, row: v }, { alias: la, columns: l.columns, row: nulls(lw) }]);
  if (f.kind === "left") return [...matched, ...leftOnly];
  if (f.kind === "right") return [...matched, ...rightOnly];
  return [...matched, ...leftOnly, ...rightOnly];
}

export function itemValue(item: Item, frames: Frame[], key: Value[], group: Frame[][]): Value {
  if (item.tag === "expr") return evalExpr(item.expr, frames);
  if (item.tag === "key") return at(key, item.index);
  const arg = item.arg;
  const star = item.star;
  return aggregate(item.func, group.map((fs) => (star ? { tag: "num", n: 1 } as Value : evalExpr(arg, fs))));
}

export function itemName(item: Item): ColName {
  return item.as;
}

/** The GROUP BY key of a FROM row */
export function keyOf(groupBy: Expr[], fs: Frame[], outer: Frame[]): Value[] {
  return groupBy.map((g) => evalExpr(g, [...fs, ...outer]));
}

/** One row per group: the distinct keys (one group in all when there is no GROUP BY column) */
export function groupedRows(s: Select, combos: Frame[][], outer: Frame[]): Value[][] {
  const groupBy = s.groupBy;
  const items = s.items;
  const keys: Value[][] = groupBy.length === 0 ? [[]] : dedup(combos.map((fs) => keyOf(groupBy, fs, outer)));
  return keys.map((k) => items.map((it) => itemValue(it, outer, k,
    combos.filter((fs) => rowEq(keyOf(groupBy, fs, outer), k)).map((fs) => [...fs, ...outer]))));
}

export function evalSelect(s: Select, outer: Frame[], db: Database): Rel {
  const where = s.where;
  const items = s.items;
  const combos = evalFrom(s.from, outer, db).filter((fs) => evalSqlCond(where, [...fs, ...outer], db) === "true");
  const rows: Value[][] = s.grouped ? groupedRows(s, combos, outer) : combos.map((fs) => items.map((it) => itemValue(it, [...fs, ...outer], [], [])));
  return { columns: items.map((it) => itemName(it)), rows: s.distinct ? dedup(rows) : rows };
}

export function evalQuery(q: Query, db: Database): Rel {
  if (q.tag === "select") return evalSelect(q.select, [], db);
  const l = evalQuery(q.left, db);
  const r = evalQuery(q.right, db);
  if (q.op === "union") return { columns: l.columns, rows: dedup([...l.rows, ...r.rows]) };
  if (q.op === "intersect") return { columns: l.columns, rows: dedup(l.rows.filter((u) => contains(r.rows, u))) };
  return { columns: l.columns, rows: dedup(l.rows.filter((u) => !contains(r.rows, u))) };
}

// ─── The translation ────────────────────────────────────────────────────────

/** The generated names c0 … c<n-1> */
export function posNames(n: number): ColName[] {
  //@ requires n >= 0
  //@ decreases n
  if (n === 0) return [];
  return [...posNames(n - 1), { tag: "pos", k: n - 1 }];
}

function ref(alias: number, k: number): Expr {
  return { tag: "ref", alias: alias, column: { tag: "pos", k: k } };
}

/** Column k of a row made of the left operand (alias la, width wl) and the right one (alias ra) */
function sideRef(k: number, wl: number, la: number, ra: number): Expr {
  if (k < wl) return ref(la, k);
  return ref(ra, k - wl);
}

export function translateScalar(s: Scalar, wl: number, la: number, ra: number): Expr {
  if (s.tag === "col") return sideRef(s.index, wl, la, ra);
  if (s.tag === "lit") return { tag: "lit", lit: s.lit };
  return { tag: "call", name: s.name, args: s.args.map((a) => translateScalar(a, wl, la, ra)) };
}

/** A condition on rows of width wl (alias la), or on a left ++ right row */
export function translateCond(c: Cond, wl: number, la: number, ra: number): SqlCond {
  if (c.tag === "cmp") return { tag: "cmp", op: c.op, left: translateScalar(c.left, wl, la, ra), right: translateScalar(c.right, wl, la, ra) };
  if (c.tag === "and") return { tag: "and", left: translateCond(c.left, wl, la, ra), right: translateCond(c.right, wl, la, ra) };
  if (c.tag === "or") return { tag: "or", left: translateCond(c.left, wl, la, ra), right: translateCond(c.right, wl, la, ra) };
  return { tag: "not", inner: translateCond(c.inner, wl, la, ra) };
}

/** alias.c<from[k]> AS c<offset + k> */
function passItems(alias: number, from: number[], offset: number): Item[] {
  //@ decreases from.length
  if (from.length === 0) return [];
  return [{ tag: "expr", expr: ref(alias, from[0]), as: { tag: "pos", k: offset } }, ...passItems(alias, from.slice(1), offset + 1)];
}

/** 0, 1, …, n-1 */
export function range(n: number): number[] {
  //@ requires n >= 0
  //@ decreases n
  if (n === 0) return [];
  return [...range(n - 1), n - 1];
}

/** Every pair as alias la's column = alias ra's column */
function pairConds(pairs: Pair[], la: number, ra: number): SqlCond {
  //@ decreases pairs.length
  if (pairs.length === 0) return { tag: "true" };
  return { tag: "and", left: { tag: "cmp", op: "eq", left: ref(la, pairs[0].left), right: ref(ra, pairs[0].right) }, right: pairConds(pairs.slice(1), la, ra) };
}

/** alias a's column k = alias b's column k, for every k in keep */
function keepConds(keep: number[], a: number, b: number): SqlCond {
  //@ decreases keep.length
  if (keep.length === 0) return { tag: "true" };
  return { tag: "and", left: { tag: "cmp", op: "eq", left: ref(a, keep[0]), right: ref(b, keep[0]) }, right: keepConds(keep.slice(1), a, b) };
}

function select(items: Item[], from: From, where: SqlCond, distinct: boolean): Query {
  return { tag: "select", select: { distinct: distinct, items: items, from: from, where: where, grouped: false, groupBy: [] } };
}

function sub(q: Query): Source {
  return { tag: "query", query: q };
}

function keyItems(n: number, i: number): Item[] {
  //@ requires 0 <= i && i <= n
  //@ decreases n - i
  if (i === n) return [];
  return [{ tag: "key", index: i, as: { tag: "pos", k: i } }, ...keyItems(n, i + 1)];
}

function aggItems(aggs: Agg[], alias: number, offset: number): Item[] {
  //@ decreases aggs.length
  if (aggs.length === 0) return [];
  const a = aggs[0];
  return [{ tag: "agg", func: a.func, star: a.arg < 0, arg: ref(alias, a.arg < 0 ? 0 : a.arg), as: { tag: "pos", k: offset } }, ...aggItems(aggs.slice(1), alias, offset + 1)];
}

/** t0."column" AS c<offset + k>, for the base table's columns */
function tableItems(columns: string[], offset: number): Item[] {
  //@ decreases columns.length
  if (columns.length === 0) return [];
  return [{ tag: "expr", expr: { tag: "ref", alias: 0, column: { tag: "name", s: columns[0] } }, as: { tag: "pos", k: offset } }, ...tableItems(columns.slice(1), offset + 1)];
}

function refs(cols: number[], alias: number): Expr[] {
  return cols.map((k) => ref(alias, k));
}

/** The query for an expression; its columns are c0 … c<width-1> */
export function translate(e: RA, db: Database): Query {
  if (e.tag === "table") {
    const name = e.table >= 0 && e.table < db.tables.length ? db.tables[e.table].name : "";
    const columns = e.table >= 0 && e.table < db.tables.length ? db.tables[e.table].columns : [];
    return select(tableItems(columns, 0), { tag: "one", src: { tag: "table", name: name }, alias: 0 }, { tag: "true" }, false);
  }
  if (e.tag === "select") {
    const w = width(e.input, db);
    return select(passItems(0, range(w), 0), { tag: "one", src: sub(translate(e.input, db)), alias: 0 }, translateCond(e.cond, w, 0, 1), false);
  }
  if (e.tag === "project") {
    return select(passItems(0, e.cols, 0), { tag: "one", src: sub(translate(e.input, db)), alias: 0 }, { tag: "true" }, true);
  }
  if (e.tag === "join") {
    const wl = width(e.left, db);
    return select([...passItems(0, range(wl), 0), ...passItems(1, e.keep, wl)],
      { tag: "cross", left: sub(translate(e.left, db)), la: 0, right: sub(translate(e.right, db)), ra: 1 }, pairConds(e.pairs, 0, 1), false);
  }
  if (e.tag === "product") {
    const wl = width(e.left, db);
    return select([...passItems(0, range(wl), 0), ...passItems(1, range(width(e.right, db)), wl)],
      { tag: "cross", left: sub(translate(e.left, db)), la: 0, right: sub(translate(e.right, db)), ra: 1 }, { tag: "true" }, false);
  }
  if (e.tag === "theta") {
    const wl = width(e.left, db);
    return select([...passItems(0, range(wl), 0), ...passItems(1, range(width(e.right, db)), wl)],
      { tag: "cross", left: sub(translate(e.left, db)), la: 0, right: sub(translate(e.right, db)), ra: 1 }, translateCond(e.cond, wl, 0, 1), false);
  }
  if (e.tag === "outer") {
    const wl = width(e.left, db);
    return select([...passItems(0, range(wl), 0), ...passItems(1, range(width(e.right, db)), wl)],
      { tag: "outer", kind: e.kind, left: sub(translate(e.left, db)), la: 0, right: sub(translate(e.right, db)), ra: 1, on: translateCond(e.cond, wl, 0, 1) }, { tag: "true" }, false);
  }
  if (e.tag === "setop") {
    const right = select(passItems(0, e.perm, 0), { tag: "one", src: sub(translate(e.right, db)), alias: 0 }, { tag: "true" }, false);
    return { tag: "setop", op: e.op, left: translate(e.left, db), right: right };
  }
  if (e.tag === "semi") {
    const wl = width(e.left, db);
    const inner: Select = { distinct: false, items: [], from: { tag: "one", src: sub(translate(e.right, db)), alias: 1 }, where: pairConds(e.pairs, 0, 1), grouped: false, groupBy: [] };
    return select(passItems(0, range(wl), 0), { tag: "one", src: sub(translate(e.left, db)), alias: 0 }, { tag: "exists", negated: e.anti, query: inner }, false);
  }
  if (e.tag === "divide") {
    const l = sub(translate(e.left, db));
    const innermost: Select = { distinct: false, items: [], from: { tag: "one", src: l, alias: 2 },
      where: { tag: "and", left: keepConds(e.keep, 2, 0), right: pairConds(e.pairs, 2, 1) }, grouped: false, groupBy: [] };
    const middle: Select = { distinct: false, items: [], from: { tag: "one", src: sub(translate(e.right, db)), alias: 1 },
      where: { tag: "exists", negated: true, query: innermost }, grouped: false, groupBy: [] };
    return select(passItems(0, e.keep, 0), { tag: "one", src: l, alias: 0 }, { tag: "exists", negated: true, query: middle }, true);
  }
  // γ over the input's distinct rows
  const w = width(e.input, db);
  const distinctInput = select(passItems(0, range(w), 0), { tag: "one", src: sub(translate(e.input, db)), alias: 0 }, { tag: "true" }, true);
  return {
    tag: "select",
    select: {
      distinct: false,
      items: [...keyItems(e.keys.length, 0), ...aggItems(e.aggs, 0, e.keys.length)],
      from: { tag: "one", src: sub(distinctInput), alias: 0 },
      where: { tag: "true" },
      grouped: true,
      groupBy: refs(e.keys, 0),
    },
  };
}

/** The outermost SELECT: distinct rows, the columns under the user's names */
export function finalQuery(e: RA, db: Database, names: string[]): Query {
  return select(finalItems(names, 0, width(e, db)), { tag: "one", src: sub(translate(e, db)), alias: 0 }, { tag: "true" }, true);
}

/** t0.c<k> AS "<names[k]>", for k from i to n-1 */
function finalItems(names: string[], i: number, n: number): Item[] {
  //@ requires 0 <= i
  //@ decreases n - i
  if (i >= n) return [];
  return [{ tag: "expr", expr: ref(0, i), as: { tag: "name", s: i < names.length ? names[i] : "" } }, ...finalItems(names, i + 1, n)];
}

// ─── Validity, and the theorem ──────────────────────────────────────────────

export function colsOk(cols: number[], n: number): boolean {
  return cols.every((k) => 0 <= k && k < n);
}

export function pairsOk(pairs: Pair[], nl: number, nr: number): boolean {
  return pairs.every((p) => 0 <= p.left && p.left < nl && 0 <= p.right && p.right < nr);
}

export function scalarOk(s: Scalar, n: number): boolean {
  if (s.tag === "col") return 0 <= s.index && s.index < n;
  if (s.tag === "lit") return true;
  return s.args.map((a) => scalarOk(a, n)).every((b) => b);
}

export function condOk(c: Cond, n: number): boolean {
  if (c.tag === "cmp") return scalarOk(c.left, n) && scalarOk(c.right, n);
  if (c.tag === "and") return condOk(c.left, n) && condOk(c.right, n);
  if (c.tag === "or") return condOk(c.left, n) && condOk(c.right, n);
  return condOk(c.inner, n);
}

/** What the checker guarantees: every column position is within its operand */
export function valid(e: RA, db: Database): boolean {
  if (e.tag === "table") return 0 <= e.table && e.table < db.tables.length;
  if (e.tag === "select") return valid(e.input, db) && condOk(e.cond, width(e.input, db));
  if (e.tag === "project") return valid(e.input, db) && colsOk(e.cols, width(e.input, db));
  if (e.tag === "product") return valid(e.left, db) && valid(e.right, db);
  if (e.tag === "join") return valid(e.left, db) && valid(e.right, db) && pairsOk(e.pairs, width(e.left, db), width(e.right, db)) && colsOk(e.keep, width(e.right, db));
  if (e.tag === "theta") return valid(e.left, db) && valid(e.right, db) && condOk(e.cond, width(e.left, db) + width(e.right, db));
  if (e.tag === "outer") return valid(e.left, db) && valid(e.right, db) && condOk(e.cond, width(e.left, db) + width(e.right, db));
  if (e.tag === "setop") return valid(e.left, db) && valid(e.right, db) && e.perm.length === width(e.left, db) && colsOk(e.perm, width(e.right, db));
  if (e.tag === "semi") return valid(e.left, db) && valid(e.right, db) && pairsOk(e.pairs, width(e.left, db), width(e.right, db));
  if (e.tag === "divide") return valid(e.left, db) && valid(e.right, db) && colsOk(e.keep, width(e.left, db)) && pairsOk(e.pairs, width(e.left, db), width(e.right, db));
  return valid(e.input, db) && colsOk(e.keys, width(e.input, db)) && e.aggs.every((a) => -1 <= a.arg && a.arg < width(e.input, db));
}

/**
 * The theorem. For every well-formed database (one row list per table, rows as
 * wide as their table, distinct table names, distinct column names within a
 * table; NULLs and repeated rows allowed) and every valid expression, the final
 * query returns exactly the rows of the relational-algebra result, each once,
 * under the user's column names.
 */
export function compileCorrect(e: RA, db: Database, names: string[]): boolean {
  //@ requires db.rows.length === db.tables.length
  //@ requires forall(t: nat, t < db.tables.length ==> forall(r: nat, r < db.rows[t].length ==> db.rows[t][r].length === db.tables[t].columns.length))
  //@ requires forall(i: nat, forall(j: nat, i < j && j < db.tables.length ==> db.tables[i].name !== db.tables[j].name))
  //@ requires forall(t: nat, t < db.tables.length ==> forall(i: nat, forall(j: nat, i < j && j < db.tables[t].columns.length ==> db.tables[t].columns[i] !== db.tables[t].columns[j])))
  //@ requires valid(e, db)
  //@ requires names.length === width(e, db)
  //@ ensures forall(r: Row, evalQuery(finalQuery(e, db, names), db).rows.includes(r) === evalRA(e, db).includes(r))
  //@ ensures forall(i: nat, forall(j: nat, i < j && j < evalQuery(finalQuery(e, db, names), db).rows.length ==> evalQuery(finalQuery(e, db, names), db).rows[i] !== evalQuery(finalQuery(e, db, names), db).rows[j]))
  //@ ensures evalQuery(finalQuery(e, db, names), db).columns === nameList(names)
  return valid(e, db) && names.length === width(e, db);
}

// ─── The checker ────────────────────────────────────────────────────────────
// Resolves the parser's syntax tree against the catalog. Everything it accepts
// is valid, so compileCorrect applies to it. Assignments are inlined (their
// meaning is substitution); ρ, δ and τ only change names or presentation.

/** A result column: its name, and the relation names that can qualify it */
export type Col = { name: string; quals: string[] };
export type Binding = { name: string; e: RA; cols: Col[] };
export type OrderKey = { index: number; desc: boolean };

export type RelCheck = { tag: "ok"; e: RA; cols: Col[] } | { tag: "err"; message: string };
export type ScalarCheck = { tag: "ok"; s: Scalar } | { tag: "err"; message: string };
export type CondCheck = { tag: "ok"; c: Cond } | { tag: "err"; message: string };
export type IndexCheck = { tag: "ok"; index: number } | { tag: "err"; message: string };
export type ColsCheck = { tag: "ok"; cols: number[] } | { tag: "err"; message: string };
export type PairsCheck = { tag: "ok"; pairs: Pair[]; keep: number[] } | { tag: "err"; message: string };
export type ArgsCheck = { tag: "ok"; args: Scalar[] } | { tag: "err"; message: string };
export type AggsCheck = { tag: "ok"; aggs: Agg[]; names: string[] } | { tag: "err"; message: string };
export type OrderCheck = { tag: "ok"; order: OrderKey[] } | { tag: "err"; message: string };
export type Compiled =
  | { tag: "ok"; e: RA; names: string[]; order: OrderKey[] }
  | { tag: "err"; message: string };

function asciiLower(c: number): number {
  if (c >= 0x41 && c <= 0x5a) return c + 32;
  return c;
}

/** Equal from position i on, ignoring ASCII case */
function identEqFrom(a: string, b: string, i: number): boolean {
  //@ requires 0 <= i && i <= a.length && a.length === b.length
  //@ decreases a.length - i
  if (i === a.length) return true;
  return asciiLower(a.charCodeAt(i)) === asciiLower(b.charCodeAt(i)) && identEqFrom(a, b, i + 1);
}

/** SQL identifier equality: ASCII letters compare case-insensitively, as in SQLite and PostgreSQL */
export function identEq(a: string, b: string): boolean {
  return a.length === b.length && identEqFrom(a, b, 0);
}

export function findTable(tables: TableInfo[], name: string): number {
  //@ ensures -1 <= \result && \result < tables.length
  let i = 0;
  while (i < tables.length) {
    //@ invariant 0 <= i && i <= tables.length
    //@ decreases tables.length - i
    if (identEq(tables[i].name, name)) return i;
    i = i + 1;
  }
  return -1;
}

/** The latest binding of a variable, or -1 */
export function findBinding(env: Binding[], name: string): number {
  //@ ensures -1 <= \result && \result < env.length
  let i = env.length;
  while (i > 0) {
    //@ invariant 0 <= i && i <= env.length
    //@ decreases i
    if (identEq(env[i - 1].name, name)) return i - 1;
    i = i - 1;
  }
  return -1;
}

function columnList(cols: Col[]): string {
  let out = "";
  let i = 0;
  while (i < cols.length) {
    //@ invariant 0 <= i && i <= cols.length
    //@ decreases cols.length - i
    out = out + (i > 0 ? ", " : "") + cols[i].name;
    i = i + 1;
  }
  return out;
}

function hasQual(quals: string[], q: string): boolean {
  let i = 0;
  while (i < quals.length) {
    //@ invariant 0 <= i && i <= quals.length
    //@ decreases quals.length - i
    if (identEq(quals[i], q)) return true;
    i = i + 1;
  }
  return false;
}

/** The one column a reference names: by name, and by relation when qualified */
export function resolveColumn(cols: Col[], table: string, column: string, qualified: boolean): IndexCheck {
  //@ ensures \result.tag === "ok" ==> 0 <= \result.index && \result.index < cols.length
  let found = -1;
  let count = 0;
  let i = 0;
  while (i < cols.length) {
    //@ invariant 0 <= i && i <= cols.length
    //@ invariant -1 <= found && found < i
    //@ invariant count > 0 ==> found >= 0
    //@ decreases cols.length - i
    if (identEq(cols[i].name, column) && (!qualified || hasQual(cols[i].quals, table))) {
      if (count === 0) found = i;
      count = count + 1;
    }
    i = i + 1;
  }
  const written = qualified ? table + "." + column : column;
  if (count === 0) return { tag: "err", message: "Unknown column '" + written + "'. Available columns: [" + columnList(cols) + "]" };
  if (count > 1) return { tag: "err", message: "Column '" + written + "' is ambiguous; qualify it with its relation's name" };
  return { tag: "ok", index: found };
}

function resolveRef(cols: Col[], ref: ColumnRef): IndexCheck {
  //@ ensures \result.tag === "ok" ==> 0 <= \result.index && \result.index < cols.length
  const t = ref.table;
  if (t === undefined) return resolveColumn(cols, "", ref.column, false);
  return resolveColumn(cols, t, ref.column, true);
}

/** A number literal: digits, with at most one '.' between digits */
export function numberOk(s: string): boolean {
  if (s.length === 0) return false;
  let dots = 0;
  let i = 0;
  while (i < s.length) {
    //@ invariant 0 <= i && i <= s.length
    //@ decreases s.length - i
    const c = s.charCodeAt(i);
    if (c === 0x2e) {
      if (i === 0 || i === s.length - 1) return false;
      dots = dots + 1;
    } else if (c < 0x30 || c > 0x39) {
      return false;
    }
    i = i + 1;
  }
  return dots <= 1;
}

export function checkScalar(v: ValueExpr, cols: Col[]): ScalarCheck {
  //@ ensures \result.tag === "ok" ==> scalarOk(\result.s, cols.length)
  if (v.type === "string") return { tag: "ok", s: { tag: "lit", lit: { tag: "text", s: v.value } } };
  if (v.type === "number") {
    if (!numberOk(v.value)) return { tag: "err", message: "Invalid number '" + v.value + "'" };
    return { tag: "ok", s: { tag: "lit", lit: { tag: "num", text: v.value } } };
  }
  if (v.type === "columnRef") {
    const r = resolveRef(cols, v.ref);
    if (r.tag === "err") return { tag: "err", message: r.message };
    return { tag: "ok", s: { tag: "col", index: r.index } };
  }
  const a = checkArgs(v.args, cols);
  if (a.tag === "err") return { tag: "err", message: a.message };
  return { tag: "ok", s: { tag: "call", name: v.name, args: a.args } };
}

function checkArgs(args: ValueExpr[], cols: Col[]): ArgsCheck {
  //@ ensures \result.tag === "ok" ==> forall(k: nat, k < \result.args.length ==> scalarOk(\result.args[k], cols.length))
  const out: Scalar[] = [];
  let i = 0;
  while (i < args.length) {
    //@ invariant 0 <= i && i <= args.length
    //@ invariant forall(k: nat, k < out.length ==> scalarOk(out[k], cols.length))
    //@ decreases args.length - i
    const s = checkScalar(args[i], cols);
    if (s.tag === "err") return { tag: "err", message: s.message };
    out.push(s.s);
    i = i + 1;
  }
  return { tag: "ok", args: out };
}

function cmpOp(op: string): CmpOp {
  if (op === "=") return "eq";
  if (op === "<>") return "ne";
  if (op === "<") return "lt";
  if (op === ">") return "gt";
  if (op === "<=") return "le";
  return "ge";
}

export function checkCond(c: ConditionNode, cols: Col[]): CondCheck {
  //@ ensures \result.tag === "ok" ==> condOk(\result.c, cols.length)
  if (c.type === "comparison") {
    const l = checkScalar(c.left, cols);
    if (l.tag === "err") return { tag: "err", message: l.message };
    const r = checkScalar(c.right, cols);
    if (r.tag === "err") return { tag: "err", message: r.message };
    return { tag: "ok", c: { tag: "cmp", op: cmpOp(c.op), left: l.s, right: r.s } };
  }
  if (c.type === "and") {
    const a = checkCond(c.left, cols);
    if (a.tag === "err") return a;
    const b = checkCond(c.right, cols);
    if (b.tag === "err") return b;
    return { tag: "ok", c: { tag: "and", left: a.c, right: b.c } };
  }
  if (c.type === "or") {
    const a = checkCond(c.left, cols);
    if (a.tag === "err") return a;
    const b = checkCond(c.right, cols);
    if (b.tag === "err") return b;
    return { tag: "ok", c: { tag: "or", left: a.c, right: b.c } };
  }
  const x = checkCond(c.operand, cols);
  if (x.tag === "err") return x;
  return { tag: "ok", c: { tag: "not", inner: x.c } };
}

function resolveAll(cols: Col[], refs: ColumnRef[]): ColsCheck {
  //@ ensures \result.tag === "ok" ==> colsOk(\result.cols, cols.length) && \result.cols.length === refs.length
  const out: number[] = [];
  let i = 0;
  while (i < refs.length) {
    //@ invariant 0 <= i && i <= refs.length && out.length === i
    //@ invariant colsOk(out, cols.length)
    //@ decreases refs.length - i
    const r = resolveRef(cols, refs[i]);
    if (r.tag === "err") return { tag: "err", message: r.message };
    out.push(r.index);
    i = i + 1;
  }
  return { tag: "ok", cols: out };
}

function pickCols(cols: Col[], idx: number[]): Col[] {
  return idx.map((k) => (0 <= k && k < cols.length ? cols[k] : { name: "", quals: [] }));
}

function withQuals(cols: Col[], quals: string[]): Col[] {
  return cols.map((c) => ({ name: c.name, quals: quals }));
}

/** How many columns of cols are called name */
function countNamed(cols: Col[], name: string): number {
  let n = 0;
  let i = 0;
  while (i < cols.length) {
    //@ invariant 0 <= i && i <= cols.length
    //@ decreases cols.length - i
    if (identEq(cols[i].name, name)) n = n + 1;
    i = i + 1;
  }
  return n;
}

/**
 * Columns shared by name (natural join and semi-joins): pairs (left, right),
 * and the right columns that are not shared.
 */
export function commonColumns(l: Col[], r: Col[]): PairsCheck {
  //@ ensures \result.tag === "ok" ==> pairsOk(\result.pairs, l.length, r.length) && colsOk(\result.keep, r.length)
  const pairs: Pair[] = [];
  const keep: number[] = [];
  let j = 0;
  while (j < r.length) {
    //@ invariant 0 <= j && j <= r.length
    //@ invariant pairsOk(pairs, l.length, r.length) && colsOk(keep, r.length)
    //@ decreases r.length - j
    let found = -1;
    let i = 0;
    while (i < l.length) {
      //@ invariant 0 <= i && i <= l.length && -1 <= found && found < l.length
      //@ decreases l.length - i
      if (identEq(l[i].name, r[j].name)) found = i;
      i = i + 1;
    }
    if (found >= 0) {
      if (countNamed(l, r[j].name) > 1 || countNamed(r, r[j].name) > 1) {
        return { tag: "err", message: "Column '" + r[j].name + "' appears more than once; rename it with ρ before joining" };
      }
      pairs.push({ left: found, right: j });
    } else {
      keep.push(j);
    }
    j = j + 1;
  }
  return { tag: "ok", pairs: pairs, keep: keep };
}

/** The first column called name, or -1 */
function firstNamed(cols: Col[], name: string): number {
  //@ ensures -1 <= \result && \result < cols.length
  let i = 0;
  while (i < cols.length) {
    //@ invariant 0 <= i && i <= cols.length
    //@ decreases cols.length - i
    if (identEq(cols[i].name, name)) return i;
    i = i + 1;
  }
  return -1;
}

/**
 * The left columns of a natural join, where each shared column also takes the
 * qualifiers of its right partner: in Person ⋈ Teacher the shared id is both
 * Person.id and Teacher.id.
 */
function joinQuals(l: Col[], r: Col[]): Col[] {
  //@ ensures \result.length === l.length
  const out: Col[] = [];
  let i = 0;
  while (i < l.length) {
    //@ invariant 0 <= i && i <= l.length && out.length === i
    //@ decreases l.length - i
    const j = firstNamed(r, l[i].name);
    out.push(j >= 0 ? { name: l[i].name, quals: [...l[i].quals, ...r[j].quals] } : l[i]);
    i = i + 1;
  }
  return out;
}

/** The right operand's column order for ∪ ∩ −: by name if the left names are distinct and each is on the right once, else by position */
export function alignColumns(l: Col[], r: Col[], what: string): ColsCheck {
  //@ ensures \result.tag === "ok" ==> \result.cols.length === l.length && colsOk(\result.cols, r.length)
  if (l.length !== r.length) {
    return { tag: "err", message: what + " requires both sides to have the same number of columns. Left has " + `${l.length}` +
      " column(s): [" + columnList(l) + "], right has " + `${r.length}` + " column(s): [" + columnList(r) + "]." };
  }
  const perm: number[] = [];
  let byName = true;
  let i = 0;
  while (i < l.length) {
    //@ invariant 0 <= i && i <= l.length && perm.length === i
    //@ invariant colsOk(perm, r.length)
    //@ decreases l.length - i
    let found = -1;
    let count = 0;
    let j = 0;
    while (j < r.length) {
      //@ invariant 0 <= j && j <= r.length && -1 <= found && found < r.length
      //@ decreases r.length - j
      if (identEq(l[i].name, r[j].name)) {
        found = j;
        count = count + 1;
      }
      j = j + 1;
    }
    if (count !== 1 || found < 0 || countNamed(l, l[i].name) !== 1) byName = false;
    perm.push(found >= 0 ? found : i);
    i = i + 1;
  }
  if (byName) return { tag: "ok", cols: perm };
  return { tag: "ok", cols: range(l.length) };
}

/** ÷: every divisor column must be a dividend column, of a name the dividend has once; the quotient keeps the rest */
export function divisionColumns(l: Col[], r: Col[]): PairsCheck {
  //@ ensures \result.tag === "ok" ==> pairsOk(\result.pairs, l.length, r.length) && colsOk(\result.keep, l.length)
  const pairs: Pair[] = [];
  let j = 0;
  while (j < r.length) {
    //@ invariant 0 <= j && j <= r.length && pairsOk(pairs, l.length, r.length)
    //@ decreases r.length - j
    let found = -1;
    let i = 0;
    while (i < l.length) {
      //@ invariant 0 <= i && i <= l.length && -1 <= found && found < l.length
      //@ decreases l.length - i
      if (identEq(l[i].name, r[j].name)) found = i;
      i = i + 1;
    }
    if (found < 0) return { tag: "err", message: "Division: the divisor's column '" + r[j].name + "' is not a column of the dividend [" + columnList(l) + "]" };
    if (countNamed(l, r[j].name) !== 1) {
      return { tag: "err", message: "Division: the dividend has more than one column '" + r[j].name + "'; rename them with ρ before dividing" };
    }
    pairs.push({ left: found, right: j });
    j = j + 1;
  }
  const keep: number[] = [];
  let i = 0;
  while (i < l.length) {
    //@ invariant 0 <= i && i <= l.length && colsOk(keep, l.length)
    //@ decreases l.length - i
    if (countNamed(r, l[i].name) === 0) keep.push(i);
    i = i + 1;
  }
  if (keep.length === 0) {
    return { tag: "err", message: "Division requires the dividend to have columns not present in the divisor. Left columns: [" +
      columnList(l) + "], Right columns: [" + columnList(r) + "]." };
  }
  return { tag: "ok", pairs: pairs, keep: keep };
}

function checkAggs(aggs: AggregateExpr[], cols: Col[]): AggsCheck {
  //@ ensures \result.tag === "ok" ==> forall(k: nat, k < \result.aggs.length ==> -1 <= \result.aggs[k].arg && \result.aggs[k].arg < cols.length) && \result.aggs.length === \result.names.length
  const out: Agg[] = [];
  const names: string[] = [];
  let i = 0;
  while (i < aggs.length) {
    //@ invariant 0 <= i && i <= aggs.length && out.length === names.length
    //@ invariant forall(k: nat, k < out.length ==> -1 <= out[k].arg && out[k].arg < cols.length)
    //@ decreases aggs.length - i
    const a = aggs[i];
    let arg = -1;
    let label = a.func + "(*)";
    if (a.column.column !== "*") {
      const r = resolveRef(cols, a.column);
      if (r.tag === "err") return { tag: "err", message: r.message };
      arg = r.index;
      label = a.func + "(" + a.column.column + ")";
    }
    const alias = a.alias;
    out.push({ func: a.func, arg: arg });
    names.push(alias === undefined ? label : alias);
    i = i + 1;
  }
  return { tag: "ok", aggs: out, names: names };
}

/** Rename columns old→new; every old name must be a column */
function renameColumns(cols: Col[], maps: RenameMapping[]): RelCheck {
  //@ ensures \result.tag === "ok" ==> \result.cols.length === cols.length
  const out = [...cols];
  let i = 0;
  while (i < maps.length) {
    //@ invariant 0 <= i && i <= maps.length && out.length === cols.length
    //@ decreases maps.length - i
    const r = resolveColumn(out, "", maps[i].from, false);
    if (r.tag === "err") return { tag: "err", message: "Rename (ρ): column '" + maps[i].from + "' does not exist. Available columns: [" + columnList(out) + "]." };
    out[r.index] = { name: maps[i].to, quals: out[r.index].quals };
    i = i + 1;
  }
  return { tag: "ok", e: { tag: "table", table: 0 }, cols: out };
}

function namedCols(names: string[], quals: string[]): Col[] {
  return names.map((n) => ({ name: n, quals: quals }));
}

function aggCols(names: string[]): Col[] {
  return names.map((n) => ({ name: n, quals: [] }));
}

/** The bindings are valid against the catalog */
export function envOk(env: Binding[], db: Database): boolean {
  return env.every((b) => valid(b.e, db) && width(b.e, db) === b.cols.length);
}

export function checkRel(node: RANode, db: Database, env: Binding[]): RelCheck {
  //@ requires envOk(env, db)
  //@ ensures \result.tag === "ok" ==> valid(\result.e, db) && width(\result.e, db) === \result.cols.length
  if (node.type === "table") {
    const b = findBinding(env, node.name);
    if (b >= 0) return { tag: "ok", e: env[b].e, cols: env[b].cols };
    const t = findTable(db.tables, node.name);
    if (t < 0) return { tag: "err", message: "Table '" + node.name + "' does not exist" };
    return { tag: "ok", e: { tag: "table", table: t }, cols: namedCols(db.tables[t].columns, [db.tables[t].name]) };
  }
  if (node.type === "selection") {
    const r = checkRel(node.relation, db, env);
    if (r.tag === "err") return r;
    const c = checkCond(node.condition, r.cols);
    if (c.tag === "err") return { tag: "err", message: c.message };
    return { tag: "ok", e: { tag: "select", cond: c.c, input: r.e }, cols: r.cols };
  }
  if (node.type === "projection") {
    const r = checkRel(node.relation, db, env);
    if (r.tag === "err") return r;
    const ix = resolveAll(r.cols, node.columns);
    if (ix.tag === "err") return { tag: "err", message: ix.message };
    return { tag: "ok", e: { tag: "project", cols: ix.cols, input: r.e }, cols: pickCols(r.cols, ix.cols) };
  }
  if (node.type === "rename") {
    const r = checkRel(node.relation, db, env);
    if (r.tag === "err") return r;
    const rel = node.relationName;
    if (rel !== undefined) {
      const names = node.columnNames;
      if (names === undefined) return { tag: "ok", e: r.e, cols: withQuals(r.cols, [rel]) };
      if (names.length !== r.cols.length) {
        return { tag: "err", message: "Rename (ρ) " + rel + "(" + names.join(", ") + ") gives " + `${names.length}` +
          " column name(s), but the relation has " + `${r.cols.length}` + " column(s): [" + columnList(r.cols) + "]." };
      }
      return { tag: "ok", e: r.e, cols: namedCols(names, [rel]) };
    }
    const m = renameColumns(r.cols, node.mappings);
    if (m.tag === "err") return m;
    return { tag: "ok", e: r.e, cols: m.cols };
  }
  if (node.type === "distinct" || node.type === "sort") {
    return checkRel(node.relation, db, env);
  }
  if (node.type === "group") {
    const r = checkRel(node.relation, db, env);
    if (r.tag === "err") return r;
    const ks = resolveAll(r.cols, node.groupBy);
    if (ks.tag === "err") return { tag: "err", message: ks.message };
    const ag = checkAggs(node.aggregates, r.cols);
    if (ag.tag === "err") return { tag: "err", message: ag.message };
    return { tag: "ok", e: { tag: "group", keys: ks.cols, aggs: ag.aggs, input: r.e }, cols: [...pickCols(r.cols, ks.cols), ...aggCols(ag.names)] };
  }
  return checkBinary(node, db, env);
}

/** The binary operators: both operands, then how their columns combine */
export function checkBinary(node: RANode, db: Database, env: Binding[]): RelCheck {
  //@ requires envOk(env, db)
  //@ ensures \result.tag === "ok" ==> valid(\result.e, db) && width(\result.e, db) === \result.cols.length
  if (node.type === "crossProduct") {
    const l = checkRel(node.left, db, env);
    if (l.tag === "err") return l;
    const r = checkRel(node.right, db, env);
    if (r.tag === "err") return r;
    return { tag: "ok", e: { tag: "product", left: l.e, right: r.e }, cols: [...l.cols, ...r.cols] };
  }
  if (node.type === "naturalJoin") {
    const l = checkRel(node.left, db, env);
    if (l.tag === "err") return l;
    const r = checkRel(node.right, db, env);
    if (r.tag === "err") return r;
    const p = commonColumns(l.cols, r.cols);
    if (p.tag === "err") return { tag: "err", message: p.message };
    if (p.pairs.length === 0) {
      return { tag: "err", message: "Natural join has no common columns between the two relations. Left columns: [" + columnList(l.cols) +
        "], Right columns: [" + columnList(r.cols) + "]. Use a cross product (×) if a cartesian product is intended, or a theta join (⋈[condition]) to specify the join condition." };
    }
    return { tag: "ok", e: { tag: "join", pairs: p.pairs, keep: p.keep, left: l.e, right: r.e }, cols: [...joinQuals(l.cols, r.cols), ...pickCols(r.cols, p.keep)] };
  }
  if (node.type === "thetaJoin" || node.type === "leftJoin" || node.type === "rightJoin" || node.type === "fullJoin") {
    const l = checkRel(node.left, db, env);
    if (l.tag === "err") return l;
    const r = checkRel(node.right, db, env);
    if (r.tag === "err") return r;
    const cols = [...l.cols, ...r.cols];
    const c = checkCond(node.condition, cols);
    if (c.tag === "err") return { tag: "err", message: c.message };
    if (node.type === "thetaJoin") return { tag: "ok", e: { tag: "theta", cond: c.c, left: l.e, right: r.e }, cols: cols };
    const kind: OuterKind = node.type === "leftJoin" ? "left" : node.type === "rightJoin" ? "right" : "full";
    return { tag: "ok", e: { tag: "outer", kind: kind, cond: c.c, left: l.e, right: r.e }, cols: cols };
  }
  if (node.type === "union" || node.type === "intersect" || node.type === "difference") {
    const l = checkRel(node.left, db, env);
    if (l.tag === "err") return l;
    const r = checkRel(node.right, db, env);
    if (r.tag === "err") return r;
    const what = node.type === "union" ? "Union (∪)" : node.type === "intersect" ? "Intersect (∩)" : "Difference (−)";
    const perm = alignColumns(l.cols, r.cols, what);
    if (perm.tag === "err") return { tag: "err", message: perm.message };
    const op: SetOp = node.type === "union" ? "union" : node.type === "intersect" ? "intersect" : "except";
    return { tag: "ok", e: { tag: "setop", op: op, perm: perm.cols, left: l.e, right: r.e }, cols: l.cols };
  }
  if (node.type === "leftSemiJoin" || node.type === "antiJoin" || node.type === "rightSemiJoin") {
    const l = checkRel(node.left, db, env);
    if (l.tag === "err") return l;
    const r = checkRel(node.right, db, env);
    if (r.tag === "err") return r;
    if (node.type === "rightSemiJoin") {
      const p = commonColumns(r.cols, l.cols);
      if (p.tag === "err") return { tag: "err", message: p.message };
      return { tag: "ok", e: { tag: "semi", anti: false, pairs: p.pairs, left: r.e, right: l.e }, cols: r.cols };
    }
    const p = commonColumns(l.cols, r.cols);
    if (p.tag === "err") return { tag: "err", message: p.message };
    return { tag: "ok", e: { tag: "semi", anti: node.type === "antiJoin", pairs: p.pairs, left: l.e, right: r.e }, cols: l.cols };
  }
  if (node.type === "division") {
    const l = checkRel(node.left, db, env);
    if (l.tag === "err") return l;
    const r = checkRel(node.right, db, env);
    if (r.tag === "err") return r;
    const d = divisionColumns(l.cols, r.cols);
    if (d.tag === "err") return { tag: "err", message: d.message };
    return { tag: "ok", e: { tag: "divide", keep: d.keep, pairs: d.pairs, left: l.e, right: r.e }, cols: pickCols(l.cols, d.keep) };
  }
  return { tag: "err", message: "Unsupported expression" };
}

function orderKeys(cols: Col[], sorts: SortColumn[]): OrderCheck {
  //@ ensures \result.tag === "ok" ==> forall(k: nat, k < \result.order.length ==> 0 <= \result.order[k].index && \result.order[k].index < cols.length)
  const out: OrderKey[] = [];
  let i = 0;
  while (i < sorts.length) {
    //@ invariant 0 <= i && i <= sorts.length
    //@ invariant forall(k: nat, k < out.length ==> 0 <= out[k].index && out[k].index < cols.length)
    //@ decreases sorts.length - i
    const r = resolveRef(cols, sorts[i].column);
    if (r.tag === "err") return { tag: "err", message: r.message };
    out.push({ index: r.index, desc: sorts[i].desc });
    i = i + 1;
  }
  return { tag: "ok", order: out };
}

/** A whole program: assignments (inlined), the result, and its order (a top-level τ) */
export function compileProgram(program: Program, db: Database): Compiled {
  //@ ensures \result.tag === "ok" ==> valid(\result.e, db) && width(\result.e, db) === \result.names.length
  //@ ensures (\result.tag === "ok") === specAccepts(program, db)
  //@ ensures \result.tag === "ok" ==> \result === specMeaning(program, db)
  const env: Binding[] = [];
  let i = 0;
  while (i < program.assignments.length) {
    //@ invariant 0 <= i && i <= program.assignments.length
    //@ invariant envOk(env, db)
    //@ decreases program.assignments.length - i
    const a = program.assignments[i];
    const r = checkRel(a.expr, db, env);
    if (r.tag === "err") return { tag: "err", message: r.message };
    const names = a.columns;
    let cols = withQuals(r.cols, [a.name]);
    if (names !== undefined) {
      if (names.length !== r.cols.length) {
        return { tag: "err", message: a.name + "(" + names.join(", ") + ") ← … gives " + `${names.length}` +
          " column name(s), but the relation has " + `${r.cols.length}` + " column(s): [" + columnList(r.cols) + "]." };
      }
      cols = namedCols(names, [a.name]);
    }
    env.push({ name: a.name, e: r.e, cols: cols });
    i = i + 1;
  }
  const res = program.result;
  let order: OrderKey[] = [];
  let r: RelCheck = { tag: "err", message: "" };
  if (res.type === "sort") {
    r = checkRel(res.relation, db, env);
    if (r.tag === "err") return { tag: "err", message: r.message };
    const o = orderKeys(r.cols, res.columns);
    if (o.tag === "err") return { tag: "err", message: o.message };
    order = o.order;
  } else {
    r = checkRel(res, db, env);
    if (r.tag === "err") return { tag: "err", message: r.message };
  }
  return { tag: "ok", e: r.e, names: r.cols.map((c) => c.name), order: order };
}
