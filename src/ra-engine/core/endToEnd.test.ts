/**
 * The verified pipeline, end to end on SQLite and PostgreSQL.
 *
 * The lexer, parser, checker and translation are proven (see *.dfy). What is
 * trusted is tested here: the printer, the SQL model against the real engines,
 * and reading the catalog. Generated expressions over every operator, in every
 * notation, with and without assignments, must return what the independent
 * reference evaluator (raTestGen) says.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import initSqlJs from "sql.js";
import { PGlite } from "@electric-sql/pglite";
import { SqliteEngine } from "../../database/sqliteEngine";
import { PgliteEngine } from "../../database/pgliteEngine";
import type { DatabaseEngine } from "../../database/types";
import { compileVerified } from "./compile";
import type { TableInfo } from "./engine";
import { ExprGen, Rand, STYLES, canonical, evaluate, extractAssignments, printExpr, schemaSQL, joinStatements, type Node } from "../raTestGen";

type Kind = "sqlite" | "postgresql";

/** The catalog as the app will read it: table and column names as the engine stores them */
async function readCatalog(engine: DatabaseEngine, kind: Kind): Promise<TableInfo[]> {
  if (kind === "sqlite") {
    const tables = (await engine.exec("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"))[0]?.values ?? [];
    const out: TableInfo[] = [];
    for (const [name] of tables) {
      const info = (await engine.exec(`PRAGMA table_info("${String(name)}")`))[0].values;
      out.push({ name: String(name), columns: info.map(r => String(r[1])) });
    }
    return out;
  }
  const res = (await engine.exec(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"
  ))[0]?.values ?? [];
  const byTable = new Map<string, TableInfo>();
  for (const [t, c] of res) {
    const info = byTable.get(String(t)) ?? { name: String(t), columns: [] };
    info.columns.push(String(c));
    byTable.set(String(t), info);
  }
  return [...byTable.values()];
}

function expressions(seed: number, count: number): Node[] {
  const gen = new ExprGen(new Rand(seed));
  return Array.from({ length: count }, (_, i) => gen.expr(1 + (i % 4)).node);
}

describe.each([
  { kind: "sqlite" as Kind, cases: 400 },
  { kind: "postgresql" as Kind, cases: 150 },
])("verified pipeline on $kind", ({ kind, cases }) => {
  let engine: DatabaseEngine;
  let catalog: TableInfo[];

  beforeAll(async () => {
    if (kind === "sqlite") {
      const SQL = await initSqlJs();
      const db = new SQL.Database();
      db.run(schemaSQL());
      engine = new SqliteEngine(db);
    } else {
      const pg = new PGlite();
      await pg.exec(schemaSQL());
      engine = new PgliteEngine(pg);
    }
    catalog = await readCatalog(engine, kind);
  }, 30_000);

  afterAll(async () => {
    await engine.close();
  });

  async function run(text: string, node: Node): Promise<string> {
    const compiled = compileVerified(text, catalog);
    if (compiled.tag === "err") throw new Error(`${text}\n  rejected: ${compiled.message}`);
    const res = await engine.exec(compiled.sql);
    const last = res[res.length - 1];
    if (!last) return canonical({ cols: evaluate(node).cols, rows: [] });
    return canonical({ cols: last.columns, rows: last.values });
  }

  async function check(text: string, node: Node, failures: string[]) {
    try {
      const got = await run(text, node);
      const want = canonical(evaluate(node));
      if (got !== want) failures.push(`${text}\n  got  ${got}\n  want ${want}`);
    } catch (e) {
      failures.push(String(e));
    }
  }

  it(`generated expressions in every notation match the reference evaluator (${cases})`, async () => {
    const failures: string[] = [];
    const rand = new Rand(7);
    for (const node of expressions(kind === "sqlite" ? 31 : 32, cases)) {
      await check(printExpr(node, rand.pick(STYLES)), node, failures);
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120_000);

  it(`programs with assignments match the reference evaluator (${Math.floor(cases / 2)})`, async () => {
    const failures: string[] = [];
    const rand = new Rand(11);
    for (const node of expressions(kind === "sqlite" ? 41 : 42, Math.floor(cases / 2))) {
      const style = rand.pick(STYLES);
      const { assignments, result } = extractAssignments(node, rand, 0.4);
      const text = joinStatements([...assignments.map(([name, e]) => `${name} ← ${printExpr(e, style)}`), printExpr(result, style)], "\n");
      await check(text, node, failures);
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120_000);
});
