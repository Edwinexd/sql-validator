/**
 * Relational Algebra engine for sql-validator: verified core, pipeline.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * lex → parse → check → translate (all verified) → print (trusted).
 */
import { lex } from "./lexer";
import { parseProgram } from "./parser";
import { check, translate, type Database, type TableInfo } from "./sql";
import { printQuery } from "./print";

export type CompileResult = { tag: "ok"; sql: string } | { tag: "err"; message: string };

export function compileVerified(input: string, catalog: TableInfo[]): CompileResult {
  const l = lex(input);
  if (l.tag === "err") return { tag: "err", message: `${l.message} at position ${l.pos}` };
  const p = parseProgram(l.tokens, l.source.length);
  if (p.tag === "err") return { tag: "err", message: p.message };
  if (p.program.assignments.length > 0) return { tag: "err", message: "The verified engine does not support assignments yet" };
  const db: Database = { tables: catalog, rows: catalog.map(() => []) };
  const c = check(p.program.result, db);
  if (c.tag === "err") return { tag: "err", message: c.message };
  return { tag: "ok", sql: printQuery(translate(c.expr, db)) };
}
