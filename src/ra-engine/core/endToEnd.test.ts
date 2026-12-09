/**
 * The verified pipeline, end to end on SQLite and PostgreSQL.
 *
 * The lexer, parser, checker and translation are proven (see *.dfy). What is
 * trusted is tested here: the printer, the SQL model (evalQuery) against the
 * real engines, and reading the catalog. The SQL each engine returns must equal
 * evalRA, the verified relational-algebra semantics, run as plain TypeScript.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import initSqlJs from "sql.js";
import { PGlite } from "@electric-sql/pglite";
import { SqliteEngine } from "../../database/sqliteEngine";
import { PgliteEngine } from "../../database/pgliteEngine";
import type { DatabaseEngine } from "../../database/types";
import { compileVerified } from "./compile";
import { lex } from "./lexer";
import { parseProgram } from "./parser";
import { check, evalRA, type ColType, type Database, type TableInfo, type Value } from "./sql";
import { Rand, TABLES, schemaSQL, type Val } from "../raTestGen";

// ─── Catalog and data ───────────────────────────────────────────────────────

/** Read the catalog the way the app will: table names and columns as the engine stores them */
async function readCatalog(engine: DatabaseEngine, kind: "sqlite" | "postgresql"): Promise<TableInfo[]> {
  const typeOf = (t: string): ColType => (/int/i.test(t) ? "int" : "text");
  if (kind === "sqlite") {
    const tables = (await engine.exec("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"))[0]?.values ?? [];
    const out: TableInfo[] = [];
    for (const [name] of tables) {
      const info = (await engine.exec(`PRAGMA table_info("${String(name)}")`))[0].values;
      out.push({ name: String(name), columns: info.map(r => String(r[1])), types: info.map(r => typeOf(String(r[2]))) });
    }
    return out;
  }
  const res = (await engine.exec(
    "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"
  ))[0]?.values ?? [];
  const byTable = new Map<string, TableInfo>();
  for (const [t, c, ty] of res) {
    const info = byTable.get(String(t)) ?? { name: String(t), columns: [], types: [] };
    info.columns.push(String(c));
    info.types.push(typeOf(String(ty)));
    byTable.set(String(t), info);
  }
  return [...byTable.values()];
}

function toValue(v: Val): Value {
  if (typeof v === "number") return { tag: "int", n: v };
  if (typeof v === "string") return { tag: "text", s: v };
  throw new Error("NULL is outside the verified model");
}

function fromValue(v: Value): string | number {
  return v.tag === "int" ? v.n : v.s;
}

/** The database the verified semantics sees: the catalog, with the test data */
function modelDatabase(catalog: TableInfo[], data: Record<string, Val[][]>): Database {
  return {
    tables: catalog,
    rows: catalog.map(t => {
      const key = Object.keys(data).find(k => k.toLowerCase() === t.name.toLowerCase());
      return key ? data[key].map(r => r.map(toValue)) : [];
    }),
  };
}

function canonical(rows: unknown[][]): string[] {
  return rows.map(r => JSON.stringify(r)).sort();
}

// ─── Generated σ expressions ────────────────────────────────────────────────

const TABLE_NAMES = Object.keys(TABLES);

function genCondition(rand: Rand, table: string, depth: number, style: "lecture" | "bracket"): string {
  const cols = TABLES[table].cols;
  if (depth > 0 && rand.chance(0.45)) {
    const op = rand.pick(["AND", "OR", "and", "or"]);
    return `(${genCondition(rand, table, depth - 1, style)} ${op} ${genCondition(rand, table, depth - 1, style)})`;
  }
  if (depth > 0 && rand.chance(0.15)) return `NOT (${genCondition(rand, table, depth - 1, style)})`;
  const col = rand.pick(cols);
  const ref = rand.chance(0.3) ? `${table}.${col.name}` : col.name;
  const op = rand.pick(["=", "<>", "<", ">", "<=", ">=", "≠", "≤", "≥", "!="]);
  const sameType = cols.filter(c => c.type === col.type && c !== col);
  if (sameType.length > 0 && rand.chance(0.25)) return `${ref} ${op} ${rand.pick(sameType).name}`;
  const lit = rand.pick(col.domain);
  const literal = typeof lit === "number" ? String(lit) : `'${String(lit)}'`;
  return rand.chance(0.2) ? `${literal} ${op} ${ref}` : `${ref} ${op} ${literal}`;
}

/** A chain of σ over one table, written in lecture or bracket notation */
function genSelection(rand: Rand): { text: string; table: string } {
  const table = rand.pick(TABLE_NAMES);
  // SQL folds case in A–Z only: LÄRARE is not lärare
  const asciiUpper = (w: string) => w.replace(/[a-z]/g, c => c.toUpperCase());
  const written = rand.pick([table, asciiUpper(table), asciiUpper(table[0]) + table.slice(1)]);
  let text = rand.chance(0.5) ? written : `(${written})`;
  for (let k = 1 + rand.int(3); k > 0; k--) {
    const style = rand.pick(["lecture", "bracket"] as const);
    const cond = genCondition(rand, table, 2, style);
    text = style === "bracket" ? `σ[${cond}](${text})` : `σ ${cond} (${text})`;
  }
  return { text, table };
}

// ─── The lecture's tables ───────────────────────────────────────────────────

const LECTURE_SCHEMA = `
  CREATE TABLE ANSTÄLLD (Namn TEXT PRIMARY KEY, Lön INTEGER, Chef TEXT, Avd TEXT);
  INSERT INTO ANSTÄLLD VALUES ('Per Kvist',15000,'Eva Berg','Parfym'),('Bo Gren',20000,'Eva Berg','Parfym'),
    ('Sten Rot',22000,'Nils Hed','Skor'),('Nils Hed',30000,'Eva Berg','Skor'),('Eva Berg',35000,'Eva Berg','Parfym');
`;
const LECTURE_DATA: Record<string, Val[][]> = {
  ANSTÄLLD: [
    ["Per Kvist", 15000, "Eva Berg", "Parfym"], ["Bo Gren", 20000, "Eva Berg", "Parfym"],
    ["Sten Rot", 22000, "Nils Hed", "Skor"], ["Nils Hed", 30000, "Eva Berg", "Skor"], ["Eva Berg", 35000, "Eva Berg", "Parfym"],
  ],
};

// ─── The tests ──────────────────────────────────────────────────────────────

describe.each(["sqlite", "postgresql"] as const)("verified pipeline on %s", (kind) => {
  let engine: DatabaseEngine;
  let catalog: TableInfo[];
  const data: Record<string, Val[][]> = { ...Object.fromEntries(Object.entries(TABLES).map(([n, t]) => [n, t.rows])), ...LECTURE_DATA };

  beforeAll(async () => {
    const schema = schemaSQL() + LECTURE_SCHEMA;
    if (kind === "sqlite") {
      const SQL = await initSqlJs();
      const db = new SQL.Database();
      db.run(schema);
      engine = new SqliteEngine(db);
    } else {
      const pg = new PGlite();
      await pg.exec(schema);
      engine = new PgliteEngine(pg);
    }
    catalog = await readCatalog(engine, kind);
  }, 30_000);

  afterAll(async () => {
    await engine.close();
  });

  async function runBoth(text: string): Promise<{ got: string[]; expected: string[]; sql: string }> {
    const compiled = compileVerified(text, catalog);
    if (compiled.tag === "err") throw new Error(`${text}: ${compiled.message}`);
    const res = await engine.exec(compiled.sql);
    const got = canonical(res[0]?.values ?? []);
    const l = lex(text);
    if (l.tag === "err") throw new Error("lex");
    const p = parseProgram(l.tokens, l.source.length);
    if (p.tag === "err") throw new Error("parse");
    const db = modelDatabase(catalog, data);
    const c = check(p.program.result, db);
    if (c.tag === "err") throw new Error("check");
    const expected = canonical(evalRA(c.expr, db).map(r => r.map(fromValue)));
    return { got, expected, sql: compiled.sql };
  }

  it("generated σ expressions return what the verified semantics says (400)", async () => {
    const rand = new Rand(kind === "sqlite" ? 2027 : 2028);
    const failures: string[] = [];
    let nonEmpty = 0;
    for (let n = 0; n < 400; n++) {
      const { text } = genSelection(rand);
      const { got, expected, sql } = await runBoth(text);
      if (expected.length > 0) nonEmpty++;
      if (JSON.stringify(got) !== JSON.stringify(expected)) failures.push(`${text}\n  ${sql}\n  got ${got.join(" ")}\n  expected ${expected.join(" ")}`);
    }
    expect(failures.slice(0, 5)).toEqual([]);
    expect(nonEmpty).toBeGreaterThan(100);
  }, 60_000);

  it("the lecture's selections on ANSTÄLLD", async () => {
    const cases: [string, number][] = [
      ["σ Chef = 'Eva Berg' ANSTÄLLD", 4],
      ["σ Chef = Namn ANSTÄLLD", 1],
      ["σ Chef = ’Eva Berg’ AND Lön > 20000 ANSTÄLLD", 2],
      ["\uF073 Avd = ’Parfym’ ANSTÄLLD", 3],
      ["σ AnstÄlld.chef = 'Eva Berg' (σ Lön >= 20000 (ANSTÄLLD))", 3],
    ];
    for (const [text, count] of cases) {
      const { got, expected } = await runBoth(text);
      expect(got, text).toEqual(expected);
      expect(got.length, text).toBe(count);
    }
  });

  it("rejects what it cannot prove correct, with a reason", () => {
    const errors: [string, RegExp][] = [
      ["σ x = 1 (person)", /Unknown column 'x'/],
      ["σ namn = 1 (person)", /same type/],
      ["σ student.pnr = 1 (person)", /Unknown relation 'student'/],
      ["σ LOWER(namn) = 'a' (person)", /Function calls/],
      ["σ pnr = 2.5 (person)", /whole numbers/],
      ["saknas", /Table 'saknas' does not exist/],
      ["σ namn = 'anna' (LÄRARE)", /Table 'LÄRARE' does not exist/],
      ["person ⋈ student", /tables and σ so far/],
      ["A ← person\nA", /assignments yet/],
    ];
    for (const [text, message] of errors) {
      const r = compileVerified(text, catalog);
      expect(r.tag, text).toBe("err");
      if (r.tag === "err") expect(r.message, text).toMatch(message);
    }
  });
});
