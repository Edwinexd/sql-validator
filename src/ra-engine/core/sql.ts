/**
 * Relational Algebra engine for sql-validator: verified core, translation.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * The meaning of a checked relational-algebra expression (evalRA), the meaning
 * of the SQL it is translated to (evalQuery, SQL's name resolution included),
 * the translation, and the theorem that they agree (translationCorrect),
 * proven in sql.dfy. Spike scope: base tables and σ.
 */
import type { ConditionNode, RANode, ValueExpr } from "./parser";

// ─── Values and databases ───────────────────────────────────────────────────

export type Value = { tag: "int"; n: number } | { tag: "text"; s: string };
export type ColType = "int" | "text";

/** A table as the database catalog names it, with its column names and types */
export type TableInfo = { name: string; columns: string[]; types: ColType[] };

/** The database: a catalog and, for each table, its rows (no NULLs, no duplicates) */
export type Database = { tables: TableInfo[]; rows: Value[][][] };

// ─── Checked relational algebra ─────────────────────────────────────────────

export type CmpOp = "eq" | "ne" | "lt" | "gt" | "le" | "ge";

/** A column, by its position in the row, or a literal */
export type Operand = { tag: "col"; index: number } | { tag: "lit"; value: Value };

export type Cond =
  | { tag: "cmp"; op: CmpOp; left: Operand; right: Operand }
  | { tag: "and"; left: Cond; right: Cond }
  | { tag: "or"; left: Cond; right: Cond }
  | { tag: "not"; inner: Cond };

/** An expression whose names the checker has resolved against the catalog */
export type Checked =
  | { tag: "table"; index: number }
  | { tag: "select"; cond: Cond; input: Checked };

// ─── The SQL fragment ───────────────────────────────────────────────────────

/** A column by name, as SQL resolves it, or a literal */
export type SqlOperand = { tag: "column"; name: string } | { tag: "lit"; value: Value };

export type SqlCond =
  | { tag: "cmp"; op: CmpOp; left: SqlOperand; right: SqlOperand }
  | { tag: "and"; left: SqlCond; right: SqlCond }
  | { tag: "or"; left: SqlCond; right: SqlCond }
  | { tag: "not"; inner: SqlCond };

/** `SELECT * FROM "table"`, or `SELECT * FROM (q) WHERE cond` */
export type Query =
  | { tag: "from"; table: string }
  | { tag: "where"; input: Query; cond: SqlCond };

/** A query result: column names and rows */
export type Rel = { columns: string[]; rows: Value[][] };

// ─── Comparing values ───────────────────────────────────────────────────────

/** Code-unit order on strings: SQLite's BINARY collation and PostgreSQL's "C" */
export function textCompare(a: string, b: string, i: number): number {
  //@ requires 0 <= i && i <= a.length && i <= b.length
  //@ decreases a.length - i
  if (i === a.length && i === b.length) return 0;
  if (i === a.length) return -1;
  if (i === b.length) return 1;
  if (a.charCodeAt(i) < b.charCodeAt(i)) return -1;
  if (a.charCodeAt(i) > b.charCodeAt(i)) return 1;
  return textCompare(a, b, i + 1);
}

/** -1, 0 or 1 for values of the same type; 2 when the types differ */
export function valueCompare(a: Value, b: Value): number {
  if (a.tag === "int" && b.tag === "int") return a.n < b.n ? -1 : a.n > b.n ? 1 : 0;
  if (a.tag === "text" && b.tag === "text") return textCompare(a.s, b.s, 0);
  return 2;
}

export function holds(op: CmpOp, c: number): boolean {
  if (c === 2) return false;
  if (op === "eq") return c === 0;
  if (op === "ne") return c !== 0;
  if (op === "lt") return c < 0;
  if (op === "gt") return c > 0;
  if (op === "le") return c <= 0;
  return c >= 0;
}

// ─── Relational algebra semantics ───────────────────────────────────────────

/** The columns of an expression's result */
export function columnsOf(e: Checked, db: Database): string[] {
  if (e.tag === "table") return e.index >= 0 && e.index < db.tables.length ? db.tables[e.index].columns : [];
  return columnsOf(e.input, db);
}

export function operandValue(o: Operand, row: Value[]): Value {
  if (o.tag === "lit") return o.value;
  if (o.index >= 0 && o.index < row.length) return row[o.index];
  return { tag: "int", n: 0 };
}

export function evalCond(c: Cond, row: Value[]): boolean {
  if (c.tag === "cmp") return holds(c.op, valueCompare(operandValue(c.left, row), operandValue(c.right, row)));
  if (c.tag === "and") return evalCond(c.left, row) && evalCond(c.right, row);
  if (c.tag === "or") return evalCond(c.left, row) || evalCond(c.right, row);
  return !evalCond(c.inner, row);
}

/** The rows of an expression's result, by the textbook definitions */
export function evalRA(e: Checked, db: Database): Value[][] {
  if (e.tag === "table") return e.index >= 0 && e.index < db.rows.length ? db.rows[e.index] : [];
  const cond = e.cond;
  return evalRA(e.input, db).filter((row) => evalCond(cond, row));
}

// ─── SQL semantics ──────────────────────────────────────────────────────────

/** How many of names[i..] equal name */
export function countFrom(names: string[], name: string, i: number): number {
  //@ requires 0 <= i && i <= names.length
  //@ decreases names.length - i
  if (i === names.length) return 0;
  return (names[i] === name ? 1 : 0) + countFrom(names, name, i + 1);
}

/** The first i' >= i with names[i'] = name, or -1 */
export function indexFrom(names: string[], name: string, i: number): number {
  //@ requires 0 <= i && i <= names.length
  //@ decreases names.length - i
  if (i === names.length) return -1;
  if (names[i] === name) return i;
  return indexFrom(names, name, i + 1);
}

/**
 * SQL name resolution: the position of the one column called `name`, or -1
 * when there is none, or more than one (SQL reports an ambiguous column).
 */
export function resolveName(names: string[], name: string): number {
  if (countFrom(names, name, 0) !== 1) return -1;
  return indexFrom(names, name, 0);
}

/** An operand's value; undefined when a column name does not resolve */
export function sqlOperandValue(o: SqlOperand, columns: string[], row: Value[]): Value | undefined {
  if (o.tag === "lit") return o.value;
  const k = resolveName(columns, o.name);
  if (k >= 0 && k < row.length) return row[k];
  return undefined;
}

/** Whether a WHERE condition holds; an unresolvable column never holds */
export function evalSqlCond(c: SqlCond, columns: string[], row: Value[]): boolean {
  if (c.tag === "cmp") {
    const l = sqlOperandValue(c.left, columns, row);
    const r = sqlOperandValue(c.right, columns, row);
    if (l === undefined || r === undefined) return false;
    return holds(c.op, valueCompare(l, r));
  }
  if (c.tag === "and") return evalSqlCond(c.left, columns, row) && evalSqlCond(c.right, columns, row);
  if (c.tag === "or") return evalSqlCond(c.left, columns, row) || evalSqlCond(c.right, columns, row);
  return !evalSqlCond(c.inner, columns, row);
}

/** The position of the table called `name` in the catalog, or -1 */
export function tableIndex(tables: TableInfo[], name: string, i: number): number {
  //@ requires 0 <= i && i <= tables.length
  //@ decreases tables.length - i
  if (i === tables.length) return -1;
  if (tables[i].name === name) return i;
  return tableIndex(tables, name, i + 1);
}

/** What the query returns */
export function evalQuery(q: Query, db: Database): Rel {
  if (q.tag === "from") {
    const k = tableIndex(db.tables, q.table, 0);
    if (k >= 0 && k < db.tables.length && k < db.rows.length) return { columns: db.tables[k].columns, rows: db.rows[k] };
    return { columns: [], rows: [] };
  }
  const input = evalQuery(q.input, db);
  const cond = q.cond;
  const columns = input.columns;
  return { columns: columns, rows: input.rows.filter((row) => evalSqlCond(cond, columns, row)) };
}

// ─── The translation ────────────────────────────────────────────────────────

export function translateOperand(o: Operand, columns: string[]): SqlOperand {
  if (o.tag === "lit") return { tag: "lit", value: o.value };
  if (o.index >= 0 && o.index < columns.length) return { tag: "column", name: columns[o.index] };
  return { tag: "lit", value: { tag: "int", n: 0 } };
}

export function translateCond(c: Cond, columns: string[]): SqlCond {
  if (c.tag === "cmp") return { tag: "cmp", op: c.op, left: translateOperand(c.left, columns), right: translateOperand(c.right, columns) };
  if (c.tag === "and") return { tag: "and", left: translateCond(c.left, columns), right: translateCond(c.right, columns) };
  if (c.tag === "or") return { tag: "or", left: translateCond(c.left, columns), right: translateCond(c.right, columns) };
  return { tag: "not", inner: translateCond(c.inner, columns) };
}

export function translate(e: Checked, db: Database): Query {
  if (e.tag === "table") {
    if (e.index >= 0 && e.index < db.tables.length) return { tag: "from", table: db.tables[e.index].name };
    return { tag: "from", table: "" };
  }
  return { tag: "where", input: translate(e.input, db), cond: translateCond(e.cond, columnsOf(e.input, db)) };
}

// ─── Validity, and the theorem ──────────────────────────────────────────────

/** Every column position in the condition is below n */
export function condInRange(c: Cond, n: number): boolean {
  if (c.tag === "cmp") {
    return (c.left.tag === "lit" || (0 <= c.left.index && c.left.index < n)) &&
      (c.right.tag === "lit" || (0 <= c.right.index && c.right.index < n));
  }
  if (c.tag === "and") return condInRange(c.left, n) && condInRange(c.right, n);
  if (c.tag === "or") return condInRange(c.left, n) && condInRange(c.right, n);
  return condInRange(c.inner, n);
}

/** What the checker guarantees about an expression */
export function valid(e: Checked, db: Database): boolean {
  if (e.tag === "table") return 0 <= e.index && e.index < db.tables.length;
  return valid(e.input, db) && condInRange(e.cond, columnsOf(e.input, db).length);
}

/**
 * The theorem: for every well-formed database (one row list per table, rows as
 * wide as their table, distinct table names, distinct column names within a
 * table) and every valid expression, the SQL query returns exactly the rows of
 * the relational-algebra result, in the same order, under the same columns.
 */
export function translationCorrect(e: Checked, db: Database): boolean {
  //@ requires db.rows.length === db.tables.length
  //@ requires forall(t: nat, t < db.tables.length ==> forall(r: nat, r < db.rows[t].length ==> db.rows[t][r].length === db.tables[t].columns.length))
  //@ requires forall(i: nat, forall(j: nat, i < j && j < db.tables.length ==> db.tables[i].name !== db.tables[j].name))
  //@ requires forall(t: nat, t < db.tables.length ==> forall(i: nat, forall(j: nat, i < j && j < db.tables[t].columns.length ==> db.tables[t].columns[i] !== db.tables[t].columns[j])))
  //@ requires valid(e, db)
  //@ ensures evalQuery(translate(e, db), db).rows === evalRA(e, db)
  //@ ensures evalQuery(translate(e, db), db).columns === columnsOf(e, db)
  return valid(e, db);
}

// ─── The checker ────────────────────────────────────────────────────────────
// Resolves the parser's syntax tree against the catalog. Everything it accepts
// is valid, so the theorem above applies to it.

export type CheckRes = { tag: "ok"; expr: Checked; name: string } | { tag: "err"; message: string };
export type CondCheck = { tag: "ok"; cond: Cond } | { tag: "err"; message: string };
export type OperandCheck = { tag: "ok"; operand: Operand; type: ColType } | { tag: "err"; message: string };

/** SQL identifier equality: ASCII letters compare case-insensitively, as in SQLite and PostgreSQL */
export function sameIdentifier(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length) {
    //@ invariant 0 <= i && i <= a.length
    //@ decreases a.length - i
    let x = a.charCodeAt(i);
    let y = b.charCodeAt(i);
    if (x >= 0x41 && x <= 0x5a) x = x + 32;
    if (y >= 0x41 && y <= 0x5a) y = y + 32;
    if (x !== y) return false;
    i = i + 1;
  }
  return true;
}

/** The catalog table a name refers to, or -1 */
export function findTable(tables: TableInfo[], name: string): number {
  //@ ensures -1 <= \result && \result < tables.length
  let i = 0;
  while (i < tables.length) {
    //@ invariant 0 <= i && i <= tables.length
    //@ decreases tables.length - i
    if (sameIdentifier(tables[i].name, name)) return i;
    i = i + 1;
  }
  return -1;
}

/** The types of an expression's result columns */
export function typesOf(e: Checked, db: Database): ColType[] {
  if (e.tag === "table") return e.index >= 0 && e.index < db.tables.length ? db.tables[e.index].types : [];
  return typesOf(e.input, db);
}

/** The value of a NUMBER token, or -1 if it is not a whole number */
export function wholeNumber(s: string): number {
  //@ ensures \result >= -1
  if (s.length === 0) return -1;
  let n = 0;
  let i = 0;
  while (i < s.length) {
    //@ invariant 0 <= i && i <= s.length
    //@ invariant n >= 0
    //@ decreases s.length - i
    const c = s.charCodeAt(i);
    if (c < 0x30 || c > 0x39) return -1;
    n = n * 10 + (c - 0x30);
    i = i + 1;
  }
  return n;
}

/** A column reference or literal in a condition, resolved against the input's columns */
export function checkOperand(v: ValueExpr, columns: string[], types: ColType[], relation: string): OperandCheck {
  //@ ensures \result.tag === "ok" && \result.operand.tag === "col" ==> 0 <= \result.operand.index && \result.operand.index < columns.length
  if (v.type === "string") return { tag: "ok", operand: { tag: "lit", value: { tag: "text", s: v.value } }, type: "text" };
  if (v.type === "number") {
    const n = wholeNumber(v.value);
    if (n < 0) return { tag: "err", message: "Only whole numbers are supported so far, not " + v.value };
    return { tag: "ok", operand: { tag: "lit", value: { tag: "int", n: n } }, type: "int" };
  }
  if (v.type === "functionCall") return { tag: "err", message: "Function calls such as " + v.name + "(…) are not supported by the verified engine yet" };
  const ref = v.ref;
  const qualifier = ref.table;
  if (qualifier !== undefined && !sameIdentifier(qualifier, relation)) {
    return { tag: "err", message: "Unknown relation '" + qualifier + "' in " + qualifier + "." + ref.column };
  }
  let found = -1;
  let i = 0;
  while (i < columns.length) {
    //@ invariant 0 <= i && i <= columns.length
    //@ invariant -1 <= found && found < i
    //@ decreases columns.length - i
    if (sameIdentifier(columns[i], ref.column)) {
      if (found >= 0) return { tag: "err", message: "Column '" + ref.column + "' is ambiguous" };
      found = i;
    }
    i = i + 1;
  }
  if (found < 0) return { tag: "err", message: "Unknown column '" + ref.column + "'. Available columns: " + columns.join(", ") };
  if (found >= types.length) return { tag: "err", message: "Column '" + ref.column + "' has no type in the catalog" };
  return { tag: "ok", operand: { tag: "col", index: found }, type: types[found] };
}

function cmpOp(op: string): CmpOp {
  if (op === "=") return "eq";
  if (op === "<>") return "ne";
  if (op === "<") return "lt";
  if (op === ">") return "gt";
  if (op === "<=") return "le";
  return "ge";
}

export function checkCond(c: ConditionNode, columns: string[], types: ColType[], relation: string): CondCheck {
  //@ ensures \result.tag === "ok" ==> condInRange(\result.cond, columns.length)
  if (c.type === "comparison") {
    const l = checkOperand(c.left, columns, types, relation);
    if (l.tag === "err") return { tag: "err", message: l.message };
    const r = checkOperand(c.right, columns, types, relation);
    if (r.tag === "err") return { tag: "err", message: r.message };
    if (l.type !== r.type) return { tag: "err", message: "A comparison needs two values of the same type (a number and a text were compared)" };
    return { tag: "ok", cond: { tag: "cmp", op: cmpOp(c.op), left: l.operand, right: r.operand } };
  }
  if (c.type === "and") {
    const a = checkCond(c.left, columns, types, relation);
    if (a.tag === "err") return a;
    const b = checkCond(c.right, columns, types, relation);
    if (b.tag === "err") return b;
    return { tag: "ok", cond: { tag: "and", left: a.cond, right: b.cond } };
  }
  if (c.type === "or") {
    const a = checkCond(c.left, columns, types, relation);
    if (a.tag === "err") return a;
    const b = checkCond(c.right, columns, types, relation);
    if (b.tag === "err") return b;
    return { tag: "ok", cond: { tag: "or", left: a.cond, right: b.cond } };
  }
  const x = checkCond(c.operand, columns, types, relation);
  if (x.tag === "err") return x;
  return { tag: "ok", cond: { tag: "not", inner: x.cond } };
}

/** Resolve an expression against the catalog; the result is valid */
export function check(node: RANode, db: Database): CheckRes {
  //@ ensures \result.tag === "ok" ==> valid(\result.expr, db)
  if (node.type === "table") {
    const t = findTable(db.tables, node.name);
    if (t < 0) return { tag: "err", message: "Table '" + node.name + "' does not exist" };
    return { tag: "ok", expr: { tag: "table", index: t }, name: db.tables[t].name };
  }
  if (node.type === "selection") {
    const input = check(node.relation, db);
    if (input.tag === "err") return input;
    const c = checkCond(node.condition, columnsOf(input.expr, db), typesOf(input.expr, db), input.name);
    if (c.tag === "err") return { tag: "err", message: c.message };
    return { tag: "ok", expr: { tag: "select", cond: c.cond, input: input.expr }, name: input.name };
  }
  return { tag: "err", message: "The verified engine supports tables and σ so far" };
}
