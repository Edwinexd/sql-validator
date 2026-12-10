/**
 * Relational Algebra engine for sql-validator
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Relational algebra to SQL. The work is done by the verified core
 * (./core): its lexer, parser, checker and translation are proven in Dafny
 * (see core/README.md), with the database's own table and column names.
 */
import type { DatabaseEngine } from "../database/types";
import { compileVerified } from "./core/compile";
import type { TableInfo } from "./core/engine";

export class RAError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RAError";
  }
}

/** The relations RA can refer to (tables and views), as the database names them */
export async function readCatalog(db: DatabaseEngine): Promise<TableInfo[]> {
  const schema = await db.getSchema();
  return Object.entries(schema).map(([name, columns]) => ({ name, columns }));
}

/**
 * Translate relational algebra (one expression, or assignments followed by an
 * expression) to one SQL query. Throws RAError with a message for the student
 * when the input is not valid relational algebra for this database.
 */
export async function raToSQL(input: string, db?: DatabaseEngine): Promise<string> {
  if (!db) throw new RAError("No database is loaded");
  const result = compileVerified(input, await readCatalog(db));
  if (result.tag === "err") throw new RAError(result.message);
  return result.sql;
}

/**
 * A database error from running translated relational algebra, without the
 * SQL: students work in relational algebra and are not shown the SQL. Errors
 * such as "no such function: NOPE" pass through; any that quote the generated
 * query are replaced by a neutral message.
 */
export function raRuntimeError(message: string): string {
  if (/"t\d+"|"c\d+"|\bSELECT\b/i.test(message)) return "The database could not evaluate this expression.";
  return message;
}
