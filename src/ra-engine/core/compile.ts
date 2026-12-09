/**
 * Relational Algebra engine for sql-validator: verified core, pipeline.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * lex → parse → check → finalQuery (all verified; compileCorrect is the
 * theorem) → print (trusted). A top-level τ becomes the ORDER BY.
 */
import { lex } from "./lexer";
import { parseProgram } from "./parser";
import { compileProgram, finalQuery, type Database, type TableInfo } from "./engine";
import { printFinal } from "./printSql";

export type CompileResult = { tag: "ok"; sql: string } | { tag: "err"; message: string };

/** Compile relational algebra to SQL against a catalog (table and column names as the database stores them) */
export function compileVerified(input: string, catalog: TableInfo[]): CompileResult {
  const l = lex(input);
  if (l.tag === "err") return { tag: "err", message: `${l.message} at position ${l.pos}` };
  const p = parseProgram(l.tokens, l.source.length);
  if (p.tag === "err") return { tag: "err", message: p.message };
  const db: Database = { tables: catalog, rows: catalog.map(() => []) };
  const c = compileProgram(p.program, db);
  if (c.tag === "err") return { tag: "err", message: c.message };
  return { tag: "ok", sql: printFinal(finalQuery(c.e, db, c.names), c.order) };
}
