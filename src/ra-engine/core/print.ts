/**
 * Relational Algebra engine for sql-validator: verified core, SQL printer.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Prints the verified translation's SQL tree. Trusted, and kept small:
 * identifiers are always double-quoted with their exact catalog spelling,
 * strings single-quoted, and every condition fully parenthesised, so
 * precedence and case folding cannot change the meaning.
 */
import type { CmpOp, Query, SqlCond, SqlOperand, Value } from "./sql";

export function quoteIdentifier(name: string): string {
  return `"${name.split("\"").join("\"\"")}"`;
}

export function quoteText(s: string): string {
  return `'${s.split("'").join("''")}'`;
}

function printValue(v: Value): string {
  return v.tag === "int" ? String(v.n) : quoteText(v.s);
}

function printOperand(o: SqlOperand): string {
  return o.tag === "column" ? quoteIdentifier(o.name) : printValue(o.value);
}

const OPERATORS: Record<CmpOp, string> = { eq: "=", ne: "<>", lt: "<", gt: ">", le: "<=", ge: ">=" };

export function printCond(c: SqlCond): string {
  switch (c.tag) {
    case "cmp": return `(${printOperand(c.left)} ${OPERATORS[c.op]} ${printOperand(c.right)})`;
    case "and": return `(${printCond(c.left)} AND ${printCond(c.right)})`;
    case "or": return `(${printCond(c.left)} OR ${printCond(c.right)})`;
    case "not": return `(NOT ${printCond(c.inner)})`;
  }
}

export function printQuery(q: Query, depth = 0): string {
  if (q.tag === "from") return `SELECT * FROM ${quoteIdentifier(q.table)}`;
  const from = q.input.tag === "from"
    ? quoteIdentifier(q.input.table)
    : `(${printQuery(q.input, depth + 1)}) AS ${quoteIdentifier(`_q${depth}`)}`;
  return `SELECT * FROM ${from} WHERE ${printCond(q.cond)}`;
}
