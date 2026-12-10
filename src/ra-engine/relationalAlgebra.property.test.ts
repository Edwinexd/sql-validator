/**
 * Property tests for the RA engine. Random, well-typed expressions are
 * generated from fixed seeds (reproducible), converted to SQL, executed on
 * SQLite and PostgreSQL, and compared with an independent reference
 * evaluator. Further properties: every notation and every whitespace layout
 * gives the same SQL, assignments never change a result, and malformed input
 * fails with an RAError rather than crashing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import initSqlJs from "sql.js";
import { PGlite } from "@electric-sql/pglite";
import { raToSQL, RAError } from "./relationalAlgebra";
import { SqliteEngine } from "../database/sqliteEngine";
import { PgliteEngine } from "../database/pgliteEngine";
import type { DatabaseEngine } from "../database/types";
import {
  ExprGen, Rand, STYLES, canonical, evaluate, extractAssignments, printExpr, printTokens, schemaSQL, usesQualifiedRef, joinStatements,
  type Node, type Style,
} from "./raTestGen";

const SEPARATORS = [" ", "  ", "\t", "\n", " ", " \n  ", "\n\t", "\r\n"];

/** Generate `count` expressions of mixed depth from a fixed seed */
function expressions(seed: number, count: number, maxDepth = 4): Node[] {
  const rand = new Rand(seed);
  const gen = new ExprGen(rand);
  return Array.from({ length: count }, (_, i) => gen.expr(1 + (i % maxDepth)).node);
}

/**
 * Run RA on an engine and return its canonical result. sql.js reports no
 * columns at all for an empty result, so then the expected columns are used.
 */
async function runOn(engine: DatabaseEngine, input: string, node: Node): Promise<string> {
  const res = await engine.exec(await raToSQL(input, engine));
  const last = res[res.length - 1];
  if (!last) return canonical({ cols: evaluate(node).cols, rows: [] });
  return canonical({ cols: last.columns, rows: last.values });
}

function expected(node: Node): string {
  return canonical(evaluate(node));
}

/**
 * Print with no whitespace except where two words would merge, e.g.
 * σ[age>20](person)×(student). A space stays before an operand parenthesis
 * that follows a name, since `name(` is a function call.
 */
function tightText(node: Node, style: Style): string {
  const tokens = printTokens(node, style);
  const LETTER = "\\w'’\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F";
  const wordEnd = new RegExp(`[${LETTER})]$`);
  const wordStart = new RegExp(`^[${LETTER}‘]`);
  return tokens.reduce((acc, tok, i) => {
    if (i === 0) return tok;
    const prev = tokens[i - 1];
    const needsSpace = (wordEnd.test(prev) && wordStart.test(tok)) || (tok === "(" && /[\w'’]$/.test(prev));
    return acc + (needsSpace ? " " : "") + tok;
  }, "");
}

/** Program text for assignments + result, with a random statement separator */
function programText(assignments: [string, Node][], result: Node, style: Style, rand: Rand): string {
  const sep = () => rand.pick(SEPARATORS);
  const arrow = style === "word" ? "⟵" : rand.pick(["←", "<-"]);
  const stmts = assignments.map(([name, expr]) => `${name} ${arrow} ${printExpr(expr, style, sep)}`);
  const end = rand.pick(["\n", ";\n", "; ", ";", "\n\n"]);
  // A result that is just the last assigned variable may be omitted
  const last = assignments[assignments.length - 1];
  if (last && result.k === "var" && result.name === last[0] && rand.chance(0.5)) {
    return stmts.join(end);
  }
  return joinStatements([...stmts, printExpr(result, style, sep)], end);
}

const ENGINES = [
  { name: "sqlite", cases: 500, assignmentCases: 300 },
  { name: "postgresql", cases: 150, assignmentCases: 100 },
] as const;

describe.each(ENGINES)("generated expressions on $name match the reference evaluator", ({ name, cases, assignmentCases }) => {
  let engine: DatabaseEngine;

  beforeAll(async () => {
    if (name === "sqlite") {
      const SQL = await initSqlJs();
      const db = new SQL.Database();
      db.run(schemaSQL());
      engine = new SqliteEngine(db);
    } else {
      const pg = new PGlite();
      await pg.exec(schemaSQL());
      engine = new PgliteEngine(pg);
    }
  }, 60_000);

  afterAll(async () => {
    await engine.close();
  });

  it("every operator and combination gives the relational-algebra result", async () => {
    const failures: string[] = [];
    for (const node of expressions(1, cases)) {
      const input = printExpr(node, "bracket");
      try {
        const got = await runOn(engine, input, node);
        if (got !== expected(node)) failures.push(`${input}\n  got      ${got}\n  expected ${expected(node)}`);
      } catch (e) {
        failures.push(`${input}\n  threw ${(e as Error).message}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120_000);

  it("moving subexpressions into assignments never changes the result", async () => {
    const rand = new Rand(2);
    const failures: string[] = [];
    let withAssignments = 0;
    for (const node of expressions(3, assignmentCases)) {
      const { assignments, result } = extractAssignments(node, rand);
      if (assignments.length > 0) withAssignments++;
      const input = programText(assignments, result, rand.pick(STYLES), rand);
      try {
        const got = await runOn(engine, input, node);
        if (got !== expected(node)) failures.push(`${input}\n  got      ${got}\n  expected ${expected(node)}`);
      } catch (e) {
        failures.push(`${input}\n  threw ${(e as Error).message}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
    expect(withAssignments).toBeGreaterThan(assignmentCases / 2);
  }, 120_000);

  it("reassigning a variable step by step gives the same result", async () => {
    const rand = new Rand(4);
    const failures: string[] = [];
    for (const node of expressions(5, Math.min(assignmentCases, 120))) {
      if (node.k === "table" || node.k === "var") continue;
      // x ← child; x ← op(x): the final step reads the previous version of x
      const child = node.k === "bin" ? node.l : node.r;
      const step: Node = node.k === "bin" ? { ...node, l: { k: "var", name: "x" } } : { ...node, r: { k: "var", name: "x" } } as Node;
      // After x ← child the relation is called x, so child's own names no longer qualify its columns
      if (step.k === "select" && usesQualifiedRef(step)) continue;
      const input = programText([["x", child], ["x", step]], { k: "var", name: "x" }, rand.pick(STYLES), rand);
      try {
        const got = await runOn(engine, input, node);
        if (got !== expected(node)) failures.push(`${input}\n  got      ${got}\n  expected ${expected(node)}`);
      } catch (e) {
        failures.push(`${input}\n  threw ${(e as Error).message}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120_000);
});

describe("generated expressions: notation and layout never change the SQL", () => {
  let engine: DatabaseEngine;

  beforeAll(async () => {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(schemaSQL());
    engine = new SqliteEngine(db);
  });

  it("brackets, lecture notation, keywords, LaTeX and pasted Word text give identical SQL", async () => {
    const failures: string[] = [];
    for (const node of expressions(6, 300)) {
      const reference = await raToSQL(printExpr(node, "bracket"), engine);
      for (const style of STYLES) {
        const input = printExpr(node, style);
        try {
          const sql = await raToSQL(input, engine);
          if (sql !== reference) failures.push(`${style}: ${input}\n  got      ${sql}\n  expected ${reference}`);
        } catch (e) {
          failures.push(`${style}: ${input}\n  threw ${(e as Error).message}`);
        }
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120_000);

  it("no whitespace at all where none is needed gives identical SQL", async () => {
    const failures: string[] = [];
    for (const node of expressions(12, 300)) {
      for (const style of STYLES) {
        const reference = await raToSQL(printExpr(node, style), engine);
        const input = tightText(node, style);
        try {
          const sql = await raToSQL(input, engine);
          if (sql !== reference) failures.push(`${input}\n  got      ${sql}\n  expected ${reference}`);
        } catch (e) {
          failures.push(`${input}\n  threw ${(e as Error).message}`);
        }
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120_000);

  it("spaces, tabs, no-break spaces and line breaks between tokens give identical SQL", async () => {
    const rand = new Rand(7);
    const failures: string[] = [];
    for (const node of expressions(8, 300)) {
      const style = rand.pick(STYLES);
      const reference = await raToSQL(printExpr(node, style), engine);
      const input = printExpr(node, style, () => rand.pick(SEPARATORS));
      try {
        const sql = await raToSQL(input, engine);
        if (sql !== reference) failures.push(`${JSON.stringify(input)}\n  got      ${sql}\n  expected ${reference}`);
      } catch (e) {
        failures.push(`${JSON.stringify(input)}\n  threw ${(e as Error).message}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120_000);
});

describe("the generator", () => {
  it("covers every operator, with mostly non-empty results", () => {
    const seen = new Map<string, number>();
    const count = (node: Node): void => {
      const key = node.k === "bin" ? node.op : node.k;
      seen.set(key, (seen.get(key) ?? 0) + 1);
      if (node.k === "bin") { count(node.l); count(node.r); } else if ("r" in node) count(node.r);
    };
    const nodes = expressions(1, 500);
    nodes.forEach(count);
    for (const k of ["table", "select", "project", "renameCols", "renameRel", "group", "sort", "distinct",
      "cross", "natjoin", "theta", "union", "intersect", "minus", "divide", "lsemi", "rsemi", "anti"]) {
      expect(seen.get(k) ?? 0, k).toBeGreaterThan(15);
    }
    const nonEmpty = nodes.filter(n => evaluate(n).rows.length > 0).length;
    expect(nonEmpty).toBeGreaterThan(nodes.length * 0.4);
  });
});

describe("generated malformed input fails cleanly", () => {
  const ALPHABET = [
    "σ", "π", "ρ", "γ", "τ", "δ", "×", "⋈", "∪", "∩", "−", "÷", "⋉", "⋊", "▷", "⟕", "←", "→",
    "(", ")", "[", "]", "{", "}", "_", ",", ";", ".", "=", "<", ">", "!", "-", "|", "'", "‘",
    " ", "\n", "\t", "a", "b", "person", "student", "pnr", "and", "or", "not", "1", "20", "AS", "COUNT(pnr)",
    "sigma", "join", "union", "​",
  ];

  /** RAError or success are fine; any other exception is a crash */
  async function crashes(input: string): Promise<string | null> {
    try {
      await raToSQL(input);
      return null;
    } catch (e) {
      return e instanceof RAError ? null : `${JSON.stringify(input)}: ${(e as Error).name}: ${(e as Error).message}`;
    }
  }

  it("random token soup never crashes the parser", async () => {
    const rand = new Rand(9);
    const failures: string[] = [];
    for (let n = 0; n < 3000; n++) {
      const input = Array.from({ length: 1 + rand.int(14) }, () => rand.pick(ALPHABET)).join("");
      const crash = await crashes(input);
      if (crash) failures.push(crash);
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it("every prefix of a valid expression parses or fails with an RAError", async () => {
    const failures: string[] = [];
    for (const node of expressions(10, 60)) {
      const input = printExpr(node, "lecture");
      for (let cut = 0; cut <= input.length; cut++) {
        const crash = await crashes(input.slice(0, cut));
        if (crash) failures.push(crash);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });
});
