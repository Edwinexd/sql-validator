/**
 * Relational Algebra engine for sql-validator: verified core, pipeline.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * lex → parse → check → finalQuery (all verified; compileCorrect is the
 * theorem) → print (trusted). A top-level τ becomes the ORDER BY.
 */
import { lex, type Token } from "./lexer";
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
  if (c.tag === "err") return { tag: "err", message: c.message + missingRelationHint(c.message, l.tokens) };
  return { tag: "ok", sql: printFinal(finalQuery(c.e, db, c.names), c.order) };
}

/**
 * After a subscript, `name(X` with no space reads as the relation X when the
 * subscript cannot use the parenthesis (σ a = b(R) is σ a = b (R)). So when the
 * relation is forgotten, as in γ COUNT(id), the error is about a table "id":
 * point at the likely cause.
 */
function missingRelationHint(message: string, tokens: Token[]): string {
  const m = /^Table '(.+)' does not exist/.exec(message);
  if (!m) return "";
  for (let k = 1; k + 1 < tokens.length; k++) {
    const name = tokens[k - 1];
    const paren = tokens[k];
    if (paren.kind === "LPAREN" && name.kind === "IDENTIFIER" && paren.pos === name.end &&
        tokens[k + 1].kind === "IDENTIFIER" && tokens[k + 1].text === m[1]) {
      return `. ${name.text}(${m[1]}) was read as the name ${name.text} followed by the relation (${m[1]}): ` +
        "if it is a function call or an aggregate, the relation after it is missing";
    }
  }
  return "";
}
