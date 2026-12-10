/**
 * Relational Algebra engine for sql-validator: verified core, SQL printer.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Prints the SQL tree of engine.ts. Trusted, and kept small: aliases are
 * t<n>, generated columns c<n>, every identifier double-quoted, every
 * condition and set-operation operand parenthesised, so neither precedence
 * nor case folding can change the meaning. endToEnd.test.ts checks the
 * printed SQL against the verified semantics on SQLite and PostgreSQL.
 */
import type { CmpOp, ColName, Expr, From, Item, Literal, OrderKey, Query, Select, Source, SqlCond } from "./engine";

export function quoteIdentifier(name: string): string {
  return `"${name.split("\"").join("\"\"")}"`;
}

function quoteText(s: string): string {
  return `'${s.split("'").join("''")}'`;
}

function colName(c: ColName): string {
  return c.tag === "name" ? quoteIdentifier(c.s) : `"c${c.k}"`;
}

function alias(n: number): string {
  return `"t${n}"`;
}

function literal(l: Literal): string {
  return l.tag === "text" ? quoteText(l.s) : l.text;
}

function expr(e: Expr): string {
  if (e.tag === "ref") return `${alias(e.alias)}.${colName(e.column)}`;
  if (e.tag === "lit") return literal(e.lit);
  return `${e.name}(${e.args.map(expr).join(", ")})`;
}

const OPERATORS: Record<CmpOp, string> = { eq: "=", ne: "<>", lt: "<", gt: ">", le: "<=", ge: ">=" };

function cond(c: SqlCond): string {
  switch (c.tag) {
    case "true": return "(1 = 1)";
    case "cmp": return `(${expr(c.left)} ${OPERATORS[c.op]} ${expr(c.right)})`;
    case "and": return `(${cond(c.left)} AND ${cond(c.right)})`;
    case "or": return `(${cond(c.left)} OR ${cond(c.right)})`;
    case "not": return `(NOT ${cond(c.inner)})`;
    case "exists": return `(${c.negated ? "NOT " : ""}EXISTS (${select(c.query)}))`;
  }
}

function source(s: Source): string {
  return s.tag === "table" ? quoteIdentifier(s.name) : `(${query(s.query)})`;
}

function from(f: From): string {
  if (f.tag === "one") return `${source(f.src)} AS ${alias(f.alias)}`;
  if (f.tag === "cross") return `${source(f.left)} AS ${alias(f.la)} CROSS JOIN ${source(f.right)} AS ${alias(f.ra)}`;
  const join = f.kind === "left" ? "LEFT JOIN" : f.kind === "right" ? "RIGHT JOIN" : "FULL JOIN";
  return `${source(f.left)} AS ${alias(f.la)} ${join} ${source(f.right)} AS ${alias(f.ra)} ON ${cond(f.on)}`;
}

function item(it: Item, s: Select): string {
  if (it.tag === "expr") return `${expr(it.expr)} AS ${colName(it.as)}`;
  if (it.tag === "key") return `${expr(s.groupBy[it.index])} AS ${colName(it.as)}`;
  return `${it.func}(${it.star ? "*" : expr(it.arg)}) AS ${colName(it.as)}`;
}

export function select(s: Select): string {
  const items = s.items.length === 0 ? "1" : s.items.map((it) => item(it, s)).join(", ");
  const where = s.where.tag === "true" ? "" : ` WHERE ${cond(s.where)}`;
  const groupBy = s.grouped && s.groupBy.length > 0 ? ` GROUP BY ${s.groupBy.map(expr).join(", ")}` : "";
  return `SELECT ${s.distinct ? "DISTINCT " : ""}${items} FROM ${from(s.from)}${where}${groupBy}`;
}

const SETOPS = { union: "UNION", intersect: "INTERSECT", except: "EXCEPT" } as const;

export function query(q: Query): string {
  if (q.tag === "select") return select(q.select);
  // Each operand is a complete SELECT in parentheses, so precedence cannot regroup them
  return `SELECT * FROM (${query(q.left)}) AS "l" ${SETOPS[q.op]} SELECT * FROM (${query(q.right)}) AS "r"`;
}

/** The outermost query, with the user's ORDER BY (by output position) */
export function printFinal(q: Query, order: OrderKey[]): string {
  const orderBy = order.length === 0 ? "" : ` ORDER BY ${order.map((o) => `${o.index + 1}${o.desc ? " DESC" : ""}`).join(", ")}`;
  return query(q) + orderBy;
}
