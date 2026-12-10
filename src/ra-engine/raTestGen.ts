/*
Relational Algebra engine for sql-validator
Copyright (C) 2026 Edwin Sundberg

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

*/

import { lex } from "./core/lexer";

/**
 * Test support for the RA engine: a seeded generator of random, well-typed
 * relational algebra expressions over a small schema, printers for every
 * notation the editor accepts, and an independent reference evaluator
 * (plain JavaScript sets, no SQL) used as the oracle in property tests.
 */

// ─── Seeded randomness ──────────────────────────────────────────────────────

export class Rand {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 1;
  }

  /** Uniform float in [0, 1) (mulberry32) */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(xs: readonly T[]): T {
    return xs[this.int(xs.length)];
  }

  shuffle<T>(xs: readonly T[]): T[] {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** Random non-empty subset (in random order), at most `max` elements */
  subset<T>(xs: readonly T[], max = xs.length): T[] {
    const n = 1 + this.int(Math.min(max, xs.length));
    return this.shuffle(xs).slice(0, n);
  }
}

// ─── Schema and data ────────────────────────────────────────────────────────

export type Val = number | string | null;
type Ty = "int" | "text";

export interface Col {
  name: string;
  type: Ty;
  /** Literal pool for conditions on this column */
  domain: readonly Val[];
  /**
   * The relation names that may qualify this column (R.col), by the textbook
   * and SQL rules: a table or ρ-renamed relation names its columns, and a
   * column shared by a natural join keeps the names of both sides.
   */
  quals?: string[];
}

const withQuals = (cols: readonly Col[], quals: string[]): Col[] => cols.map(c => ({ ...c, quals }));

const NAMES = ["anna", "bo", "cia", "dan", "eva"] as const;
const CITIES = ["solna", "kista", "gamla stan"] as const;
const PROGRAMS = ["dsv", "su"] as const;
const COURSES = ["db", "prog", "ai"] as const;

export const TABLES: Record<string, { cols: Col[]; rows: Val[][] }> = {
  person: {
    cols: [
      { name: "pnr", type: "int", domain: [1, 2, 3, 4, 5, 6] },
      { name: "namn", type: "text", domain: NAMES },
      { name: "ort", type: "text", domain: CITIES },
      { name: "alder", type: "int", domain: [18, 20, 25, 40] },
    ],
    rows: [
      [1, "anna", "solna", 25],
      [2, "bo", "kista", 19],
      [3, "cia", "solna", 18],
      [4, "dan", "gamla stan", 40],
      [5, "eva", "kista", 25],
      [6, "anna", "kista", 31],
    ],
  },
  student: {
    cols: [
      { name: "pnr", type: "int", domain: [1, 2, 3, 4, 5, 6] },
      { name: "program", type: "text", domain: PROGRAMS },
    ],
    rows: [[1, "dsv"], [2, "dsv"], [3, "su"], [6, "su"]],
  },
  lärare: {
    cols: [
      { name: "lnr", type: "int", domain: [10, 11, 12] },
      { name: "namn", type: "text", domain: NAMES },
      { name: "ort", type: "text", domain: CITIES },
    ],
    rows: [[10, "dan", "gamla stan"], [11, "anna", "solna"], [12, "eva", "solna"]],
  },
  kurs: {
    cols: [
      { name: "pnr", type: "int", domain: [1, 2, 3, 4, 5, 6] },
      { name: "kurs", type: "text", domain: COURSES },
    ],
    rows: [[1, "db"], [1, "prog"], [1, "ai"], [2, "db"], [3, "prog"], [3, "db"], [5, "ai"]],
  },
  oblig: {
    cols: [{ name: "kurs", type: "text", domain: COURSES }],
    rows: [["db"], ["prog"]],
  },
};

export function schemaSQL(): string {
  return Object.entries(TABLES).map(([name, t]) => {
    const cols = t.cols.map(c => `${c.name} ${c.type === "int" ? "INTEGER" : "TEXT"}`).join(", ");
    const rows = t.rows.map(r => `INSERT INTO ${name} VALUES (${r.map(sqlLiteral).join(", ")});`).join("\n");
    return `CREATE TABLE ${name} (${cols});\n${rows}`;
  }).join("\n");
}

function sqlLiteral(v: Val): string {
  return v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v}'`;
}

// ─── AST ────────────────────────────────────────────────────────────────────

export type Operand = { k: "col"; name: string; qual?: string } | { k: "lit"; v: number | string };
export type Cond =
  | { k: "cmp"; l: Operand; op: string; r: Operand }
  | { k: "and" | "or"; a: Cond; b: Cond }
  | { k: "not"; a: Cond };
export type BinOp = "cross" | "natjoin" | "theta" | "union" | "intersect" | "minus" | "divide" | "lsemi" | "rsemi" | "anti";
export interface Agg { fn: "COUNT" | "MIN" | "MAX" | "SUM"; col: string; as: string }
export type Node =
  | { k: "table"; name: string }
  | { k: "var"; name: string }
  | { k: "select"; cond: Cond; r: Node }
  | { k: "project"; cols: string[]; r: Node }
  | { k: "renameCols"; map: [string, string][]; r: Node }
  | { k: "renameRel"; name: string; cols?: string[]; r: Node }
  | { k: "group"; by: string[]; aggs: Agg[]; r: Node }
  | { k: "sort"; cols: string[]; desc: boolean[]; r: Node }
  | { k: "distinct"; r: Node }
  | { k: "bin"; op: BinOp; l: Node; r: Node; cond?: Cond };

/** A generated expression with its output columns */
export interface Typed {
  node: Node;
  cols: Col[];
  /**
   * Whether the column order is the same on every engine. NATURAL JOIN puts
   * the common columns first on PostgreSQL but not on SQLite, so positional
   * operators (ρ P(a, b)) are only generated over stable orders.
   */
  stable: boolean;
}

// ─── Generator ──────────────────────────────────────────────────────────────

export class ExprGen {
  private fresh = 0;

  constructor(private rand: Rand) {}

  private freshName(prefix: string): string {
    return `${prefix}${++this.fresh}`;
  }

  table(): Typed {
    const name = this.rand.pick(Object.keys(TABLES));
    return { node: { k: "table", name }, cols: withQuals(TABLES[name].cols, [name]), stable: true };
  }

  expr(depth: number): Typed {
    if (depth <= 0 || this.rand.chance(0.15)) return this.table();
    const r = this.rand;
    const choice = r.int(100);
    if (choice < 14) return this.select(depth);
    if (choice < 26) return this.project(depth);
    if (choice < 31) return this.renameCols(depth);
    if (choice < 36) return this.renameRel(depth);
    if (choice < 40) return this.group(depth);
    if (choice < 42) return this.wrap(depth, "sort");
    if (choice < 44) return this.wrap(depth, "distinct");
    if (choice < 54) return this.natjoin(depth);
    if (choice < 60) return this.theta(depth);
    if (choice < 64) return this.cross(depth);
    if (choice < 80) return this.setOp(depth, r.pick(["union", "intersect", "minus"] as const));
    if (choice < 86) return this.divide(depth);
    return this.semi(depth, r.pick(["lsemi", "rsemi", "anti"] as const));
  }

  // ── Conditions ──

  private literal(col: Col): Operand {
    const v = this.rand.pick(col.domain);
    return { k: "lit", v: v as number | string };
  }

  /** A reference to col, qualified by one of its relation names when `qualify` and it has any */
  private ref(col: Col, qualify: boolean): Operand {
    const quals = col.quals ?? [];
    return qualify && quals.length > 0 ? { k: "col", name: col.name, qual: this.rand.pick(quals) } : { k: "col", name: col.name };
  }

  private comparison(cols: Col[], qualify = false): Cond {
    const r = this.rand;
    const col = r.pick(cols);
    const left = this.ref(col, qualify);
    const sameType = cols.filter(c => c.type === col.type && c.name !== col.name);
    const right: Operand = sameType.length > 0 && r.chance(0.25)
      ? this.ref(r.pick(sameType), qualify)
      : this.literal(col);
    const op = col.type === "int" ? r.pick(["=", "<>", "<", ">", "<=", ">=", "!="]) : r.pick(["=", "<>", "="]);
    return r.chance(0.2) ? { k: "cmp", l: right, op: flip(op), r: left } : { k: "cmp", l: left, op, r: right };
  }

  condition(cols: Col[], depth = 2, qualify = false): Cond {
    const r = this.rand;
    if (depth <= 0 || r.chance(0.5)) return this.comparison(cols, qualify);
    const kind = r.pick(["and", "or", "not"] as const);
    if (kind === "not") return { k: "not", a: this.condition(cols, depth - 1, qualify) };
    return { k: kind, a: this.condition(cols, depth - 1, qualify), b: this.condition(cols, depth - 1, qualify) };
  }

  // ── Unary ──

  private select(depth: number): Typed {
    const child = this.expr(depth - 1);
    return { node: { k: "select", cond: this.condition(child.cols, 2, this.rand.chance(0.35)), r: child.node }, cols: child.cols, stable: child.stable };
  }

  private project(depth: number): Typed {
    const child = this.expr(depth - 1);
    const cols = this.rand.subset(child.cols, 3);
    return { node: { k: "project", cols: cols.map(c => c.name), r: child.node }, cols, stable: true };
  }

  private renameCols(depth: number): Typed {
    const child = this.expr(depth - 1);
    const renamed = this.rand.subset(child.cols, 2);
    const map: [string, string][] = renamed.map(c => [c.name, this.freshName("c")]);
    const cols = child.cols.map(c => {
      const m = map.find(([from]) => from === c.name);
      return m ? { ...c, name: m[1] } : c;
    });
    return { node: { k: "renameCols", map, r: child.node }, cols, stable: child.stable };
  }

  private renameRel(depth: number): Typed {
    const child = this.expr(depth - 1);
    const name = this.freshName("r");
    if (child.stable && this.rand.chance(0.4)) {
      const cols = child.cols.map(c => ({ ...c, name: this.freshName("c"), quals: [name] }));
      return { node: { k: "renameRel", name, cols: cols.map(c => c.name), r: child.node }, cols, stable: true };
    }
    return { node: { k: "renameRel", name, r: child.node }, cols: withQuals(child.cols, [name]), stable: child.stable };
  }

  private group(depth: number): Typed {
    const child = this.expr(depth - 1);
    const r = this.rand;
    const by = r.chance(0.8) ? r.subset(child.cols, 2) : [];
    const ints = child.cols.filter(c => c.type === "int");
    const aggs: Agg[] = [{ fn: "COUNT", col: r.pick(child.cols).name, as: this.freshName("n") }];
    if (ints.length > 0 && r.chance(0.5)) {
      aggs.push({ fn: r.pick(["MIN", "MAX", "SUM"] as const), col: r.pick(ints).name, as: this.freshName("n") });
    }
    const intDomain = [0, 1, 2, 3, 25];
    const cols: Col[] = [...withQuals(by, []), ...aggs.map(a => ({ name: a.as, type: "int" as const, domain: intDomain }))];
    return { node: { k: "group", by: by.map(c => c.name), aggs, r: child.node }, cols, stable: true };
  }

  private wrap(depth: number, k: "sort" | "distinct"): Typed {
    const child = this.expr(depth - 1);
    if (k === "distinct") return { node: { k, r: child.node }, cols: child.cols, stable: child.stable };
    const cols = this.rand.subset(child.cols, 2).map(c => c.name);
    return { node: { k, cols, desc: cols.map(() => this.rand.chance(0.3)), r: child.node }, cols: child.cols, stable: child.stable };
  }

  // ── Binary ──

  /** Rename every column of `t` that clashes with `taken` to a fresh name */
  private disjoint(t: Typed, taken: Col[]): Typed {
    const clash = t.cols.filter(c => taken.some(tc => tc.name === c.name));
    if (clash.length === 0) return t;
    const map: [string, string][] = clash.map(c => [c.name, this.freshName("c")]);
    const cols = t.cols.map(c => {
      const m = map.find(([from]) => from === c.name);
      return m ? { ...c, name: m[1] } : c;
    });
    return { node: { k: "renameCols", map, r: t.node }, cols, stable: t.stable };
  }

  private cross(depth: number): Typed {
    const l = this.expr(depth - 1);
    const r = this.disjoint(this.expr(depth - 1), l.cols);
    return { node: { k: "bin", op: "cross", l: l.node, r: r.node }, cols: [...l.cols, ...r.cols], stable: l.stable && r.stable };
  }

  private theta(depth: number): Typed {
    const l = this.expr(depth - 1);
    const r = this.disjoint(this.expr(depth - 1), l.cols);
    const all = [...l.cols, ...r.cols];
    const pairs = l.cols.flatMap(lc => r.cols.filter(rc => rc.type === lc.type).map(rc => [lc, rc] as const));
    let cond: Cond;
    if (pairs.length > 0) {
      const [lc, rc] = this.rand.pick(pairs);
      const op = lc.type === "int" ? this.rand.pick(["=", "=", "<", ">="]) : "=";
      cond = { k: "cmp", l: { k: "col", name: lc.name }, op, r: { k: "col", name: rc.name } };
      if (this.rand.chance(0.3)) cond = { k: this.rand.pick(["and", "or"] as const), a: cond, b: this.comparison(all) };
    } else {
      cond = this.condition(all, 1);
    }
    return { node: { k: "bin", op: "theta", l: l.node, r: r.node, cond }, cols: all, stable: l.stable && r.stable };
  }

  private natjoin(depth: number): Typed {
    for (let attempt = 0; attempt < 8; attempt++) {
      const l = this.expr(depth - 1);
      const r = this.expr(depth - 1);
      const common = r.cols.filter(c => l.cols.some(lc => lc.name === c.name));
      if (common.length === 0) continue;
      return { node: { k: "bin", op: "natjoin", l: l.node, r: r.node }, cols: naturalJoinCols(l.cols, r.cols), stable: false };
    }
    const person: Node = { k: "table", name: "person" };
    const student: Node = { k: "table", name: "student" };
    return {
      node: { k: "bin", op: "natjoin", l: person, r: student },
      cols: naturalJoinCols(withQuals(TABLES.person.cols, ["person"]), withQuals(TABLES.student.cols, ["student"])),
      stable: false,
    };
  }

  /** An expression with exactly `cols` (by name), in a random order */
  private compatible(depth: number, like: Typed): Typed {
    const names = like.cols.map(c => c.name);
    for (let attempt = 0; attempt < 10; attempt++) {
      const cand = this.expr(depth);
      if (names.every(n => cand.cols.some(c => c.name === n))) {
        const order = this.rand.shuffle(names);
        const filtered: Node = this.rand.chance(0.5)
          ? { k: "select", cond: this.condition(cand.cols, 1), r: cand.node }
          : cand.node;
        return { node: { k: "project", cols: order, r: filtered }, cols: order.map(n => like.cols.find(c => c.name === n)!), stable: true };
      }
    }
    const order = this.rand.shuffle(names);
    return {
      node: { k: "project", cols: order, r: { k: "select", cond: this.condition(like.cols, 1), r: like.node } },
      cols: order.map(n => like.cols.find(c => c.name === n)!),
      stable: true,
    };
  }

  private setOp(depth: number, op: "union" | "intersect" | "minus"): Typed {
    const l = this.expr(depth - 1);
    const r = this.compatible(depth - 1, l);
    return { node: { k: "bin", op, l: l.node, r: r.node }, cols: withQuals(l.cols, []), stable: l.stable };
  }

  private divide(depth: number): Typed {
    let l = this.expr(depth - 1);
    for (let attempt = 0; attempt < 5 && l.cols.length < 2; attempt++) l = this.expr(depth - 1);
    if (l.cols.length < 2) {
      l = { node: { k: "table", name: "kurs" }, cols: TABLES.kurs.cols, stable: true };
    }
    const divisorCols = this.rand.subset(l.cols, l.cols.length - 1);
    const divisorLike: Typed = { node: l.node, cols: divisorCols, stable: true };
    const r = this.rand.chance(0.5) && divisorCols.length === 1 && divisorCols[0].name === "kurs"
      ? { node: { k: "table", name: "oblig" } as Node, cols: TABLES.oblig.cols, stable: true }
      : this.compatible(depth - 1, divisorLike);
    const cols = l.cols.filter(c => !divisorCols.some(d => d.name === c.name));
    return { node: { k: "bin", op: "divide", l: l.node, r: r.node }, cols: withQuals(cols, []), stable: l.stable };
  }

  private semi(depth: number, op: "lsemi" | "rsemi" | "anti"): Typed {
    const l = this.expr(depth - 1);
    const r = this.expr(depth - 1);
    const out = op === "rsemi" ? r : l;
    return { node: { k: "bin", op, l: l.node, r: r.node }, cols: out.cols, stable: out.stable };
  }
}

/** The columns of l ⋈ r: l's, each shared one also qualified by r's names, then r's other columns */
function naturalJoinCols(l: Col[], r: Col[]): Col[] {
  const partner = (c: Col) => r.find(rc => rc.name === c.name);
  return [
    ...l.map(c => partner(c) ? { ...c, quals: [...(c.quals ?? []), ...(partner(c)!.quals ?? [])] } : c),
    ...r.filter(rc => !l.some(c => c.name === rc.name)),
  ];
}

function flip(op: string): string {
  return ({ "<": ">", ">": "<", "<=": ">=", ">=": "<=" } as Record<string, string>)[op] ?? op;
}

// ─── Reference evaluator (the oracle) ───────────────────────────────────────

export interface Relation {
  cols: string[];
  rows: Val[][];
}

function dedupe(rows: Val[][]): Val[][] {
  const seen = new Set<string>();
  return rows.filter(r => {
    const key = JSON.stringify(r);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function colIndex(rel: Relation, name: string): number {
  const i = rel.cols.indexOf(name);
  if (i < 0) throw new Error(`oracle: no column ${name} in [${rel.cols.join(", ")}]`);
  return i;
}

function evalOperand(o: Operand, rel: Relation, row: Val[]): Val {
  return o.k === "lit" ? o.v : row[colIndex(rel, o.name)];
}

function evalCond(c: Cond, rel: Relation, row: Val[]): boolean {
  switch (c.k) {
    case "and": return evalCond(c.a, rel, row) && evalCond(c.b, rel, row);
    case "or": return evalCond(c.a, rel, row) || evalCond(c.b, rel, row);
    case "not": return !evalCond(c.a, rel, row);
    case "cmp": {
      const a = evalOperand(c.l, rel, row);
      const b = evalOperand(c.r, rel, row);
      if (a === null || b === null) return false;
      switch (c.op) {
        case "=": return a === b;
        case "<>": case "!=": return a !== b;
        case "<": return a < b;
        case ">": return a > b;
        case "<=": return a <= b;
        case ">=": return a >= b;
      }
      throw new Error(`oracle: operator ${c.op}`);
    }
  }
}

/** Evaluate with relational-algebra set semantics */
export function evaluate(node: Node, vars: Record<string, Relation> = {}): Relation {
  switch (node.k) {
    case "table": {
      const t = TABLES[node.name];
      return { cols: t.cols.map(c => c.name), rows: dedupe(t.rows) };
    }
    case "var":
      return vars[node.name];
    case "select": {
      const r = evaluate(node.r, vars);
      return { cols: r.cols, rows: r.rows.filter(row => evalCond(node.cond, r, row)) };
    }
    case "project": {
      const r = evaluate(node.r, vars);
      const idx = node.cols.map(c => colIndex(r, c));
      return { cols: node.cols, rows: dedupe(r.rows.map(row => idx.map(i => row[i]))) };
    }
    case "renameCols": {
      const r = evaluate(node.r, vars);
      return { cols: r.cols.map(c => node.map.find(([from]) => from === c)?.[1] ?? c), rows: r.rows };
    }
    case "renameRel": {
      const r = evaluate(node.r, vars);
      return { cols: node.cols ?? r.cols, rows: r.rows };
    }
    case "sort":
    case "distinct":
      return evaluate(node.r, vars);
    case "group": {
      const r = evaluate(node.r, vars);
      const byIdx = node.by.map(c => colIndex(r, c));
      const groups = new Map<string, Val[][]>();
      for (const row of r.rows) {
        const key = JSON.stringify(byIdx.map(i => row[i]));
        groups.set(key, [...(groups.get(key) ?? []), row]);
      }
      if (node.by.length === 0 && groups.size === 0) groups.set("[]", []);
      const rows = [...groups.entries()].map(([key, members]) => [
        ...(JSON.parse(key) as Val[]),
        ...node.aggs.map(a => {
          const vals = members.map(m => m[colIndex(r, a.col)]).filter(v => v !== null);
          if (a.fn === "COUNT") return vals.length;
          if (vals.length === 0) return null;
          const nums = vals as number[];
          return a.fn === "MIN" ? Math.min(...nums) : a.fn === "MAX" ? Math.max(...nums) : nums.reduce((x, y) => x + y, 0);
        }),
      ]);
      return { cols: [...node.by, ...node.aggs.map(a => a.as)], rows };
    }
    case "bin":
      return evalBinary(node, vars);
  }
}

function evalBinary(node: Extract<Node, { k: "bin" }>, vars: Record<string, Relation>): Relation {
  const l = evaluate(node.l, vars);
  const r = evaluate(node.r, vars);
  const common = l.cols.filter(c => r.cols.includes(c));
  const matches = (lr: Val[], rr: Val[]) => common.every(c => lr[colIndex(l, c)] === rr[colIndex(r, c)]);
  switch (node.op) {
    case "cross":
      return { cols: [...l.cols, ...r.cols], rows: dedupe(l.rows.flatMap(a => r.rows.map(b => [...a, ...b]))) };
    case "theta": {
      const cols = [...l.cols, ...r.cols];
      const rel = { cols, rows: [] as Val[][] };
      const rows = l.rows.flatMap(a => r.rows.map(b => [...a, ...b])).filter(row => evalCond(node.cond!, rel, row));
      return { cols, rows: dedupe(rows) };
    }
    case "natjoin": {
      const rest = r.cols.filter(c => !common.includes(c));
      const rows = l.rows.flatMap(a => r.rows.filter(b => matches(a, b)).map(b => [...a, ...rest.map(c => b[colIndex(r, c)])]));
      return { cols: [...l.cols, ...rest], rows: dedupe(rows) };
    }
    case "lsemi":
      return { cols: l.cols, rows: l.rows.filter(a => r.rows.some(b => matches(a, b))) };
    case "rsemi":
      return { cols: r.cols, rows: r.rows.filter(b => l.rows.some(a => matches(a, b))) };
    case "anti":
      return { cols: l.cols, rows: l.rows.filter(a => !r.rows.some(b => matches(a, b))) };
    case "union":
    case "intersect":
    case "minus": {
      // Relational algebra aligns columns by name
      const aligned = r.rows.map(b => l.cols.map(c => b[colIndex(r, c)]));
      const inRight = new Set(aligned.map(x => JSON.stringify(x)));
      const rows = node.op === "union" ? dedupe([...l.rows, ...aligned])
        : node.op === "intersect" ? l.rows.filter(a => inRight.has(JSON.stringify(a)))
          : l.rows.filter(a => !inRight.has(JSON.stringify(a)));
      return { cols: l.cols, rows };
    }
    case "divide": {
      const keep = l.cols.filter(c => !r.cols.includes(c));
      const candidates = dedupe(l.rows.map(a => keep.map(c => a[colIndex(l, c)])));
      const lset = new Set(l.rows.map(a => JSON.stringify(l.cols.map(c => a[colIndex(l, c)]))));
      const rows = candidates.filter(cand => r.rows.every(b => {
        const full = l.cols.map(c => keep.includes(c) ? cand[keep.indexOf(c)] : b[colIndex(r, c)]);
        return lset.has(JSON.stringify(full));
      }));
      return { cols: keep, rows };
    }
  }
}

/** Order-independent, name-keyed form of a result, for comparing engines with the oracle */
export function canonical(rel: { cols: string[]; rows: unknown[][] }): string {
  const cols = rel.cols.map(c => c.toLowerCase());
  const order = cols.map((c, i) => [c, i] as const).sort(([a], [b]) => a.localeCompare(b));
  const rows = rel.rows
    .map(row => JSON.stringify(order.map(([, i]) => normaliseValue(row[i]))))
    .sort();
  return JSON.stringify({ cols: order.map(([c]) => c), rows });
}

function normaliseValue(v: unknown): Val {
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string" && /^-?\d+$/.test(v)) return Number(v);
  return v as Val;
}

// ─── Printers ───────────────────────────────────────────────────────────────

/**
 * How to write an expression. Every style must parse to the same AST:
 * - bracket: σ[cond](R)
 * - lecture: σ cond (R), the subscript as pasted from Word
 * - keyword: sigma[cond](R), R natjoin S
 * - latex: σ_{cond}(R), sigma_{cond}(R)
 * - word: lecture notation with ⨝ Π Σ ∖ and curly quotes
 */
export type Style = "bracket" | "lecture" | "keyword" | "latex" | "word";
export const STYLES: readonly Style[] = ["bracket", "lecture", "keyword", "latex", "word"];

const UNARY: Record<string, [string, string]> = {
  select: ["σ", "sigma"], project: ["π", "pi"], rename: ["ρ", "rho"],
  group: ["γ", "gamma"], sort: ["τ", "tau"], distinct: ["δ", "delta"],
};
const BINARY: Record<BinOp, [string, string]> = {
  cross: ["×", "cross"], natjoin: ["⋈", "natjoin"], theta: ["⋈", "join"],
  union: ["∪", "union"], intersect: ["∩", "intersect"], minus: ["−", "minus"],
  divide: ["÷", "divide"], lsemi: ["⋉", "leftsemijoin"], rsemi: ["⋊", "rightsemijoin"], anti: ["▷", "antijoin"],
};
const WORD_SYMBOLS: Record<string, string> = { "σ": "Σ", "π": "Π", "⋈": "⨝", "−": "∖" };

/**
 * Print `node` as a list of tokens. Joining them with any whitespace (spaces,
 * tabs, no-break spaces, line breaks) must give the same parse.
 */
export function printTokens(node: Node, style: Style): string[] {
  const out: string[] = [];
  print(node, style, out);
  return out;
}

export function printExpr(node: Node, style: Style, sep: () => string = () => " "): string {
  return printTokens(node, style).reduce((acc, tok, i) => i === 0 ? tok : acc + sep() + tok, "");
}

function opSymbol(kind: string, style: Style): string {
  const [sym, kw] = UNARY[kind];
  if (style === "keyword") return kw;
  if (style === "word") return WORD_SYMBOLS[sym] ?? sym;
  return sym;
}

function binSymbol(op: BinOp, style: Style): string {
  const [sym, kw] = BINARY[op];
  if (style === "keyword") return kw;
  if (style === "word") return WORD_SYMBOLS[sym] ?? sym;
  return sym;
}

function literal(v: number | string, style: Style): string {
  if (typeof v === "number") return String(v);
  return style === "word" ? `‘${v}’` : `'${v}'`;
}

function condTokens(c: Cond, style: Style, out: string[], nested = false): void {
  switch (c.k) {
    case "cmp": {
      const operand = (o: Operand) => o.k === "lit" ? literal(o.v, style) : o.qual ? `${o.qual}.${o.name}` : o.name;
      out.push(operand(c.l), c.op, operand(c.r));
      return;
    }
    case "not":
      out.push("not", "(");
      condTokens(c.a, style, out);
      out.push(")");
      return;
    case "and":
    case "or":
      if (nested) out.push("(");
      condTokens(c.a, style, out, true);
      out.push(c.k);
      condTokens(c.b, style, out, true);
      if (nested) out.push(")");
      return;
  }
}

/** Push a subscript: bracketed, LaTeX or implicit depending on the style */
function subscript(style: Style, out: string[], body: () => void): void {
  if (style === "bracket" || style === "keyword") {
    out.push("[");
    body();
    out.push("]");
  } else if (style === "latex") {
    out.push("_{");
    body();
    out.push("}");
  } else {
    body();
  }
}

function operand(node: Node, style: Style, out: string[]): void {
  out.push("(");
  print(node, style, out);
  out.push(")");
}

function print(node: Node, style: Style, out: string[]): void {
  switch (node.k) {
    case "table":
    case "var":
      out.push(node.name);
      return;
    case "select":
      out.push(opSymbol("select", style));
      subscript(style, out, () => condTokens(node.cond, style, out));
      operand(node.r, style, out);
      return;
    case "project":
      out.push(opSymbol("project", style));
      subscript(style, out, () => node.cols.forEach((c, i) => out.push(i < node.cols.length - 1 ? `${c},` : c)));
      operand(node.r, style, out);
      return;
    case "renameCols":
      out.push(opSymbol("rename", style));
      subscript(style, out, () => node.map.forEach(([a, b], i) => out.push(`${a}→${b}${i < node.map.length - 1 ? "," : ""}`)));
      operand(node.r, style, out);
      return;
    case "renameRel":
      out.push(opSymbol("rename", style));
      subscript(style, out, () => out.push(node.cols ? `${node.name}(${node.cols.join(", ")})` : node.name));
      operand(node.r, style, out);
      return;
    case "group":
      out.push(opSymbol("group", style));
      subscript(style, out, () => {
        if (node.by.length > 0) out.push(`${node.by.join(", ")};`);
        node.aggs.forEach((a, i) => out.push(`${a.fn}(${a.col})`, "AS", i < node.aggs.length - 1 ? `${a.as},` : a.as));
      });
      operand(node.r, style, out);
      return;
    case "sort":
      out.push(opSymbol("sort", style));
      subscript(style, out, () => node.cols.forEach((c, i) => {
        out.push(c);
        if (node.desc[i]) out.push("DESC");
        if (i < node.cols.length - 1) out[out.length - 1] += ",";
      }));
      operand(node.r, style, out);
      return;
    case "distinct":
      out.push(opSymbol("distinct", style));
      operand(node.r, style, out);
      return;
    case "bin":
      operand(node.l, style, out);
      out.push(binSymbol(node.op, style));
      if (node.cond) subscript(style, out, () => condTokens(node.cond!, style, out));
      operand(node.r, style, out);
      return;
  }
}

// ─── Assignments ────────────────────────────────────────────────────────────

/**
 * Move random subexpressions into assignments (V1 ← …). Returns the
 * statements in order and the remaining result expression. A qualified
 * reference (r1.col, person.col) needs the relation it names in scope, so
 * relation renames, and everything under a σ with a qualified reference,
 * stay inline.
 */
export function extractAssignments(node: Node, rand: Rand, prob = 0.4): { assignments: [string, Node][]; result: Node } {
  const assignments: [string, Node][] = [];
  const visit = (n: Node, isRoot: boolean, inline: boolean): Node => {
    let rebuilt: Node;
    switch (n.k) {
      case "table": case "var": return n;
      case "bin": rebuilt = { ...n, l: visit(n.l, false, inline), r: visit(n.r, false, inline) }; break;
      case "select": rebuilt = { ...n, r: visit(n.r, false, inline || condQualified(n.cond)) }; break;
      default: rebuilt = { ...n, r: visit(n.r, false, inline) } as Node;
    }
    if (!isRoot && !inline && rebuilt.k !== "renameRel" && rand.chance(prob)) {
      const name = `v${assignments.length + 1}`;
      assignments.push([name, rebuilt]);
      return { k: "var", name };
    }
    return rebuilt;
  };
  const result = visit(node, true, false);
  return { assignments, result };
}

/** Whether a node references a relation-rename alias in a condition (r1.col) */
function condQualified(c: Cond): boolean {
  return c.k === "cmp" ? [c.l, c.r].some(o => o.k === "col" && !!o.qual) : c.k === "not" ? condQualified(c.a) : condQualified(c.a) || condQualified(c.b);
}

export function usesQualifiedRef(node: Node): boolean {
  switch (node.k) {
    case "table": case "var": return false;
    case "select": return condQualified(node.cond) || usesQualifiedRef(node.r);
    case "bin": return usesQualifiedRef(node.l) || usesQualifiedRef(node.r);
    default: return usesQualifiedRef(node.r);
  }
}

/**
 * Join statements with a separator, adding ";" where the next statement starts
 * with γ or "(": without one it would continue the statement before.
 */
export function joinStatements(stmts: string[], sep: string | (() => string)): string {
  let out = "";
  stmts.forEach((stmt, k) => {
    if (k > 0) {
      const s = typeof sep === "string" ? sep : sep();
      const l = lex(stmt);
      const first = l.tag === "ok" && l.tokens.length > 0 ? l.tokens[0].kind : "EOF";
      out += (first === "GAMMA" || first === "LPAREN") && !s.includes(";") ? ";" + s : s;
    }
    out += stmt;
  });
  return out;
}
