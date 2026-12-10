/**
 * Relational Algebra engine for sql-validator: verified core, parser.
 * Copyright (C) 2026 Edwin Sundberg
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Recursive descent over the lexer's tokens, in the LemmaScript subset.
 * Every parse function returns ok (with the next position) or err; nothing
 * throws. Termination is proven with the measure (tokens left) * 32 + level:
 * a function calls lower levels at the same position, and any level after
 * consuming a token.
 */
import type { Token, TokKind } from "./lexer";

// ─── Syntax tree (the same shapes as the engine's RANode) ──────────────────

export type ColumnRef = { table?: string; column: string };
export type RenameMapping = { from: string; to: string };
export type SortColumn = { column: ColumnRef; desc: boolean };
export type AggregateExpr = { func: string; column: ColumnRef; alias?: string };

export type ValueExpr =
  | { type: "columnRef"; ref: ColumnRef }
  | { type: "string"; value: string }
  | { type: "number"; value: string }
  | { type: "functionCall"; name: string; args: ValueExpr[] };

export type ConditionNode =
  | { type: "comparison"; left: ValueExpr; op: string; right: ValueExpr }
  | { type: "and"; left: ConditionNode; right: ConditionNode }
  | { type: "or"; left: ConditionNode; right: ConditionNode }
  | { type: "not"; operand: ConditionNode };

export type RANode =
  | { type: "table"; name: string }
  | { type: "selection"; condition: ConditionNode; relation: RANode }
  | { type: "projection"; columns: ColumnRef[]; relation: RANode }
  | { type: "rename"; mappings: RenameMapping[]; relation: RANode; relationName?: string; columnNames?: string[] }
  | { type: "group"; groupBy: ColumnRef[]; aggregates: AggregateExpr[]; relation: RANode }
  | { type: "sort"; columns: SortColumn[]; relation: RANode }
  | { type: "distinct"; relation: RANode }
  | { type: "crossProduct"; left: RANode; right: RANode }
  | { type: "naturalJoin"; left: RANode; right: RANode }
  | { type: "thetaJoin"; condition: ConditionNode; left: RANode; right: RANode }
  | { type: "leftJoin"; condition: ConditionNode; left: RANode; right: RANode }
  | { type: "rightJoin"; condition: ConditionNode; left: RANode; right: RANode }
  | { type: "fullJoin"; condition: ConditionNode; left: RANode; right: RANode }
  | { type: "leftSemiJoin"; left: RANode; right: RANode }
  | { type: "rightSemiJoin"; left: RANode; right: RANode }
  | { type: "antiJoin"; left: RANode; right: RANode }
  | { type: "union"; left: RANode; right: RANode }
  | { type: "intersect"; left: RANode; right: RANode }
  | { type: "difference"; left: RANode; right: RANode }
  | { type: "division"; left: RANode; right: RANode };

export type Assignment = { name: string; columns?: string[]; expr: RANode };
export type Program = { assignments: Assignment[]; result: RANode };

// ─── Results ────────────────────────────────────────────────────────────────

export type RelRes = { tag: "ok"; node: RANode; pos: number } | { tag: "err"; message: string; pos: number };
export type CondRes = { tag: "ok"; cond: ConditionNode; pos: number } | { tag: "err"; message: string; pos: number };
export type ValRes = { tag: "ok"; value: ValueExpr; pos: number } | { tag: "err"; message: string; pos: number };
export type ColRes = { tag: "ok"; col: ColumnRef; pos: number } | { tag: "err"; message: string; pos: number };
export type ColsRes = { tag: "ok"; cols: ColumnRef[]; pos: number } | { tag: "err"; message: string; pos: number };
export type NamesRes = { tag: "ok"; names: string[]; pos: number } | { tag: "err"; message: string; pos: number };
export type MapsRes = { tag: "ok"; maps: RenameMapping[]; pos: number } | { tag: "err"; message: string; pos: number };
export type SortRes = { tag: "ok"; sorts: SortColumn[]; pos: number } | { tag: "err"; message: string; pos: number };
export type AggsRes = { tag: "ok"; aggs: AggregateExpr[]; pos: number } | { tag: "err"; message: string; pos: number };
export type GroupRes = { tag: "ok"; groupBy: ColumnRef[]; aggs: AggregateExpr[]; pos: number } | { tag: "err"; message: string; pos: number };
export type ProgramRes = { tag: "ok"; program: Program } | { tag: "err"; message: string; pos: number };

/** Relation rename subscript: `S` or `S(a, b)`; none when it is column mappings */
export type RelRenameRes =
  | { tag: "ok"; name: string; columns?: string[]; pos: number }
  | { tag: "mappings" }
  | { tag: "err"; message: string; pos: number };

// ─── Token access ───────────────────────────────────────────────────────────

/** The kind of token p, or EOF past the end */
function kindAt(toks: Token[], p: number): TokKind {
  //@ verify
  //@ requires 0 <= p
  if (p >= toks.length) return "EOF";
  return toks[p].kind;
}

function textAt(toks: Token[], p: number): string {
  //@ verify
  //@ requires 0 <= p
  if (p >= toks.length) return "";
  return toks[p].text;
}

/** Source position of token p (the end of the input past the last token) */
function posAt(toks: Token[], p: number, end: number): number {
  //@ verify
  //@ requires 0 <= p
  if (p >= toks.length) return end;
  return toks[p].pos;
}

function describe(toks: Token[], p: number): string {
  //@ verify
  //@ requires 0 <= p
  if (kindAt(toks, p) === "EOF") return "the end of the expression";
  return "'" + textAt(toks, p) + "'";
}

/** What the parser expected, as a student writes it */
function wantName(want: string): string {
  //@ verify
  if (want === "RPAREN") return "')'";
  if (want === "LPAREN") return "'('";
  if (want === "RBRACKET") return "']'";
  if (want === "LBRACKET") return "'['";
  if (want === "IDENTIFIER") return "a name";
  if (want === "ARROW") return "'→'";
  if (want === "ASSIGN") return "'←'";
  return want;
}

function isUnaryOp(k: TokKind): boolean {
  //@ verify
  return k === "SIGMA" || k === "PI" || k === "RHO" || k === "GAMMA" || k === "TAU" || k === "DELTA";
}

/** Whether an assignment begins at token k: `name ←` or `name(a, b) ←` */
export function isAssignmentStart(toks: Token[], k: number): boolean {
  //@ verify
  //@ requires 0 <= k
  if (kindAt(toks, k) !== "IDENTIFIER") return false;
  if (kindAt(toks, k + 1) === "ASSIGN") return true;
  if (kindAt(toks, k + 1) !== "LPAREN" || kindAt(toks, k + 2) !== "IDENTIFIER") return false;
  let n = k + 3;
  while (kindAt(toks, n) === "COMMA" && kindAt(toks, n + 1) === "IDENTIFIER") {
    //@ invariant k + 3 <= n && n <= toks.length
    //@ decreases toks.length - n
    n = n + 2;
  }
  return kindAt(toks, n) === "RPAREN" && kindAt(toks, n + 1) === "ASSIGN";
}

/**
 * Whether token p can begin the operand after a subscript. A "(" directly after
 * a name belongs to the subscript (a call, ρ S(a), γ COUNT(x)), not the operand.
 */
function startsOperand(toks: Token[], p: number): boolean {
  //@ verify
  //@ requires 0 <= p
  const k = kindAt(toks, p);
  if (k === "IDENTIFIER") return !isAssignmentStart(toks, p);
  if (k === "LPAREN") return !isCallParen(toks, p);
  return isUnaryOp(k);
}

/** A "(" written directly after a name: a call's (or ρ S(…), γ F(…)) parenthesis */
function isCallParen(toks: Token[], p: number): boolean {
  //@ verify
  //@ requires 0 <= p
  return p >= 1 && p < toks.length && toks[p].kind === "LPAREN" && toks[p - 1].kind === "IDENTIFIER" && toks[p].pos === toks[p - 1].end;
}

function expectedErr(toks: Token[], p: number, want: string, end: number): string {
  //@ verify
  //@ requires 0 <= p
  return "Expected " + wantName(want) + " at position " + `${posAt(toks, p, end)}` + ", but got " + describe(toks, p);
}

// ─── Programs ───────────────────────────────────────────────────────────────

/** Parse a whole program: assignments, then an optional final expression. */
export function parseProgram(toks: Token[], end: number): ProgramRes {
  //@ verify
  const assignments: Assignment[] = [];
  let p = 0;
  while (kindAt(toks, p) === "SEMICOLON") {
    //@ invariant 0 <= p && p <= toks.length
    //@ decreases toks.length - p
    p = p + 1;
  }
  while (p < toks.length) {
    //@ invariant 0 <= p && p <= toks.length
    //@ decreases toks.length - p
    if (isAssignmentStart(toks, p)) {
      const name = textAt(toks, p);
      let q = p + 1;
      let columns: string[] | undefined = undefined;
      if (kindAt(toks, q) === "LPAREN") {
        const names = parseParenNames(toks, q, end);
        if (names.tag === "err") return { tag: "err", message: names.message, pos: names.pos };
        columns = names.names;
        q = names.pos;
      }
      if (kindAt(toks, q) !== "ASSIGN") return { tag: "err", message: expectedErr(toks, q, "ASSIGN", end), pos: posAt(toks, q, end) };
      const r = parseUnion(toks, q + 1, end);
      if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
      assignments.push({ name: name, columns: columns, expr: r.node });
      p = r.pos;
      while (kindAt(toks, p) === "SEMICOLON") {
        //@ invariant 0 <= p && p <= toks.length
        //@ decreases toks.length - p
        p = p + 1;
      }
      // A statement that starts with γ or "(" needs a ";" before it: without one it would
      // continue the expression (x ← R γ COUNT(*) (S) groups by R; x ← ρ S (a) (R) renames a).
      if (p === r.pos && (kindAt(toks, p) === "GAMMA" || kindAt(toks, p) === "LPAREN")) {
        return { tag: "err", message: "Write ';' before a statement that starts with '" + textAt(toks, p) + "' at position " +
          `${posAt(toks, p, end)}` + " (without it, the statement would continue the one before)", pos: posAt(toks, p, end) };
      }
      continue;
    }
    const r = parseUnion(toks, p, end);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    p = r.pos;
    while (kindAt(toks, p) === "SEMICOLON") {
      //@ invariant 0 <= p && p <= toks.length
      //@ decreases toks.length - p
      p = p + 1;
    }
    if (p < toks.length) {
      return { tag: "err", message: "Unexpected token '" + textAt(toks, p) + "' at position " + `${posAt(toks, p, end)}`, pos: posAt(toks, p, end) };
    }
    return { tag: "ok", program: { assignments: assignments, result: r.node } };
  }
  if (assignments.length > 0) {
    const last = assignments[assignments.length - 1];
    return { tag: "ok", program: { assignments: assignments, result: { type: "table", name: last.name } } };
  }
  return { tag: "err", message: "Empty expression", pos: end };
}

// ─── Relation expressions ───────────────────────────────────────────────────

export function parseUnion(toks: Token[], pos: number, end: number): RelRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 31
  const first = parseIntersect(toks, pos, end);
  if (first.tag === "err") return { tag: "err", message: first.message, pos: first.pos };
  let left = first.node;
  let p = first.pos;
  while (kindAt(toks, p) === "UNION" || kindAt(toks, p) === "MINUS") {
    //@ invariant pos < p && p <= toks.length
    //@ decreases toks.length - p
    const isUnion = kindAt(toks, p) === "UNION";
    const r = parseIntersect(toks, p + 1, end);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    if (isUnion) left = { type: "union", left: left, right: r.node };
    else left = { type: "difference", left: left, right: r.node };
    p = r.pos;
  }
  return { tag: "ok", node: left, pos: p };
}

function parseIntersect(toks: Token[], pos: number, end: number): RelRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 30
  const first = parseJoin(toks, pos, end);
  if (first.tag === "err") return { tag: "err", message: first.message, pos: first.pos };
  let left = first.node;
  let p = first.pos;
  while (kindAt(toks, p) === "INTERSECT") {
    //@ invariant pos < p && p <= toks.length
    //@ decreases toks.length - p
    const r = parseJoin(toks, p + 1, end);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    left = { type: "intersect", left: left, right: r.node };
    p = r.pos;
  }
  return { tag: "ok", node: left, pos: p };
}

function parseJoin(toks: Token[], pos: number, end: number): RelRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 29
  const first = parseUnary(toks, pos, end);
  if (first.tag === "err") return { tag: "err", message: first.message, pos: first.pos };
  let left = first.node;
  let p = first.pos;
  while (p < toks.length) {
    //@ invariant pos < p && p <= toks.length
    //@ decreases toks.length - p
    const k = kindAt(toks, p);
    if (k === "NATJOIN" || k === "JOIN") {
      // ⋈[cond] S, an implicit condition ⋈ cond S, or a natural join
      let q = p + 1;
      let hasCond = false;
      let cond: ConditionNode = { type: "not", operand: { type: "comparison", left: { type: "number", value: "0" }, op: "=", right: { type: "number", value: "0" } } };
      if (kindAt(toks, q) === "LBRACKET") {
        const c = parseBracketed(toks, q, end);
        if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
        hasCond = true;
        cond = c.cond;
        q = c.pos;
      } else {
        const c = parseCondBeforeOperand(toks, q, end);
        if (c.tag === "ok") {
          hasCond = true;
          cond = c.cond;
          q = c.pos;
        } else {
          // A whole condition with nothing it can apply to (R ⋈ R.a = S.a): say so
          const whole = parseOr(toks, q, end, true);
          if (whole.tag === "ok") {
            return { tag: "err", message: "Expected a relation after the join condition at position " + `${posAt(toks, whole.pos, end)}` +
              ", but got " + describe(toks, whole.pos), pos: posAt(toks, whole.pos, end) };
          }
        }
      }
      const r = hasCond ? parseSubscriptOperand(toks, q, end, condParenOK(toks, q, end)) : parseUnary(toks, q, end);
      if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
      if (hasCond) left = { type: "thetaJoin", condition: cond, left: left, right: r.node };
      else left = { type: "naturalJoin", left: left, right: r.node };
      p = r.pos;
    } else if (k === "LEFTJOIN" || k === "RIGHTJOIN" || k === "FULLJOIN") {
      const c = parseRequiredCond(toks, p + 1, end);
      if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
      const r = parseSubscriptOperand(toks, c.pos, end, condParenOK(toks, c.pos, end));
      if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
      if (k === "LEFTJOIN") left = { type: "leftJoin", condition: c.cond, left: left, right: r.node };
      else if (k === "RIGHTJOIN") left = { type: "rightJoin", condition: c.cond, left: left, right: r.node };
      else left = { type: "fullJoin", condition: c.cond, left: left, right: r.node };
      p = r.pos;
    } else if (k === "CROSS" || k === "STAR" || k === "DIVIDE" || k === "LEFTSEMIJOIN" || k === "RIGHTSEMIJOIN" || k === "ANTIJOIN") {
      const r = parseUnary(toks, p + 1, end);
      if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
      if (k === "DIVIDE") left = { type: "division", left: left, right: r.node };
      else if (k === "LEFTSEMIJOIN") left = { type: "leftSemiJoin", left: left, right: r.node };
      else if (k === "RIGHTSEMIJOIN") left = { type: "rightSemiJoin", left: left, right: r.node };
      else if (k === "ANTIJOIN") left = { type: "antiJoin", left: left, right: r.node };
      else left = { type: "crossProduct", left: left, right: r.node };
      p = r.pos;
    } else {
      break;
    }
  }
  return { tag: "ok", node: left, pos: p };
}

/** The operand of a unary operator: `(expr)`, or another unary expression */
function parseOperand(toks: Token[], pos: number, end: number): RelRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 28
  if (kindAt(toks, pos) === "LPAREN") return parseParenthesized(toks, pos, end);
  return parseUnary(toks, pos, end);
}

/**
 * The operand after a condition, renaming or grouping: as parseOperand, but a
 * "(" directly after a name starts it only when parenOK says the subscript
 * cannot read it (condParenOK, renameParenOK, groupParenOK).
 */
function parseSubscriptOperand(toks: Token[], pos: number, end: number, parenOK: boolean): RelRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 30
  if (isCallParen(toks, pos) && !parenOK) {
    return { tag: "err", message: "Write a space before the '(' of the relation at position " + `${posAt(toks, pos, end)}` +
      ": here a '(' directly after a name also reads as part of it (a function call or a list)", pos: posAt(toks, pos, end) };
  }
  return parseOperand(toks, pos, end);
}

function parseParenthesized(toks: Token[], pos: number, end: number): RelRes {
  //@ verify
  //@ requires 0 <= pos && pos < toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 1
  const r = parseUnion(toks, pos + 1, end);
  if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
  if (kindAt(toks, r.pos) !== "RPAREN") return { tag: "err", message: expectedErr(toks, r.pos, "RPAREN", end), pos: posAt(toks, r.pos, end) };
  return { tag: "ok", node: r.node, pos: r.pos + 1 };
}

function parseUnary(toks: Token[], pos: number, end: number): RelRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 27
  const k = kindAt(toks, pos);
  const q = pos + 1;

  if (k === "SIGMA") {
    // σ (a > 1 or b = 2) (R): an implicit condition that starts with a parenthesis
    let c: CondRes = { tag: "err", message: "", pos: 0 };
    if (kindAt(toks, q) === "LPAREN") c = parseCondBeforeOperand(toks, q, end);
    if (c.tag === "err" && kindAt(toks, q) === "LPAREN") {
      return { tag: "err", message: "Selection (σ) requires a condition — write σ condition (R), e.g. σ age > 20 (Person), or σ[condition](R)", pos: posAt(toks, pos, end) };
    }
    if (c.tag === "err") c = parseSubscriptCond(toks, q, end);
    if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
    const r = parseSubscriptOperand(toks, c.pos, end, condParenOK(toks, c.pos, end));
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    return { tag: "ok", node: { type: "selection", condition: c.cond, relation: r.node }, pos: r.pos };
  }

  if (k === "PI") {
    if (kindAt(toks, q) === "LPAREN") {
      return { tag: "err", message: "Projection (π) requires a column list — write π cols (R), e.g. π name, city (Person), or π[cols](R)", pos: posAt(toks, pos, end) };
    }
    const cols = parseSubscriptColumns(toks, q, end);
    if (cols.tag === "err") return { tag: "err", message: cols.message, pos: cols.pos };
    const r = parseOperand(toks, cols.pos, end);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    return { tag: "ok", node: { type: "projection", columns: cols.cols, relation: r.node }, pos: r.pos };
  }

  if (k === "RHO") {
    // ρ P (R), ρ P(a, b) (R), ρ[P](R): rename the relation (and maybe its columns)
    const rr = parseRelationRename(toks, q, end);
    if (rr.tag === "err") return { tag: "err", message: rr.message, pos: rr.pos };
    if (rr.tag === "ok") {
      const r = parseSubscriptOperand(toks, rr.pos, end, renameParenOK(toks, rr.pos, end));
      if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
      return { tag: "ok", node: { type: "rename", mappings: [], relation: r.node, relationName: rr.name, columnNames: rr.columns }, pos: r.pos };
    }
    if (kindAt(toks, q) === "LPAREN") {
      return { tag: "err", message: "Rename (ρ) requires a new name — write ρ S (R), ρ old→new (R), or ρ[old→new](R)", pos: posAt(toks, pos, end) };
    }
    const maps = parseSubscriptMappings(toks, q, end);
    if (maps.tag === "err") return { tag: "err", message: maps.message, pos: maps.pos };
    const r = parseSubscriptOperand(toks, maps.pos, end, renameParenOK(toks, maps.pos, end));
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    return { tag: "ok", node: { type: "rename", mappings: maps.maps, relation: r.node }, pos: r.pos };
  }

  if (k === "GAMMA") {
    if (kindAt(toks, q) === "LPAREN") {
      return { tag: "err", message: "Grouping (γ) requires a specification — write γ groupCols; AGG(col) (R) or γ[groupCols; AGG(col)](R)", pos: posAt(toks, pos, end) };
    }
    const g = parseSubscriptGroup(toks, q, end);
    if (g.tag === "err") return { tag: "err", message: g.message, pos: g.pos };
    const r = parseSubscriptOperand(toks, g.pos, end, groupParenOK(toks, g.pos, end));
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    return { tag: "ok", node: { type: "group", groupBy: g.groupBy, aggregates: g.aggs, relation: r.node }, pos: r.pos };
  }

  if (k === "TAU") {
    if (kindAt(toks, q) === "LPAREN") {
      return { tag: "err", message: "Sort (τ) requires a column list — write τ col (R) or τ[col](R)", pos: posAt(toks, pos, end) };
    }
    const s = parseSubscriptSorts(toks, q, end);
    if (s.tag === "err") return { tag: "err", message: s.message, pos: s.pos };
    const r = parseOperand(toks, s.pos, end);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    return { tag: "ok", node: { type: "sort", columns: s.sorts, relation: r.node }, pos: r.pos };
  }

  if (k === "DELTA") {
    const r = parseOperand(toks, q, end);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    return { tag: "ok", node: { type: "distinct", relation: r.node }, pos: r.pos };
  }

  // Company γ COUNT(Person) (R): grouping columns written before the symbol.
  // Tried as a whole: `R × S` may also end a statement before one starting with γ.
  if (k === "IDENTIFIER") {
    const cols = parseColumnList(toks, pos, end);
    if (cols.tag === "ok" && kindAt(toks, cols.pos) === "GAMMA") {
      const aggs = parseSubscriptAggregates(toks, cols.pos + 1, end);
      if (aggs.tag === "ok") {
        const r = parseSubscriptOperand(toks, aggs.pos, end, groupParenOK(toks, aggs.pos, end));
        if (r.tag === "ok") {
          return { tag: "ok", node: { type: "group", groupBy: cols.cols, aggregates: aggs.aggs, relation: r.node }, pos: r.pos };
        }
      }
    }
    // `y ← …` or `y(a) ← …` begins the next assignment, not an operand
    if (isAssignmentStart(toks, pos)) {
      return { tag: "err", message: "Expected a relation before the assignment to '" + textAt(toks, pos) + "' at position " + `${posAt(toks, pos, end)}`, pos: posAt(toks, pos, end) };
    }
    return { tag: "ok", node: { type: "table", name: textAt(toks, pos) }, pos: q };
  }

  if (k === "LPAREN") return parseParenthesized(toks, pos, end);

  return { tag: "err", message: "Expected a relation (a table name or '(') at position " + `${posAt(toks, pos, end)}` + ", but got " + describe(toks, pos), pos: posAt(toks, pos, end) };
}

/**
 * The subscript of a relation rename, `S`, `S(a, b)`, `[S]` or `[S(a, b)]`;
 * none when the subscript is column mappings (old→new) instead.
 */
function parseRelationRename(toks: Token[], pos: number, end: number): RelRenameRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  const bracketed = kindAt(toks, pos) === "LBRACKET";
  const p = bracketed ? pos + 1 : pos;
  if (kindAt(toks, p) !== "IDENTIFIER") return { tag: "mappings" };
  const name = textAt(toks, p);
  const q = p + 1;
  if (kindAt(toks, q) === "ARROW" || kindAt(toks, q) === "DOT") return { tag: "mappings" };
  // ρ S(a, b) (R): a "(" directly after the name lists the new column names,
  // unless (outside brackets) no operand follows the list: then, as in ρ S (R)
  // and ρ S(R), the parenthesis is the operand's
  let columns: string[] | undefined = undefined;
  let r = q;
  if (isCallParen(toks, q) && (bracketed || listViable(toks, q, end))) {
    const names = parseParenNames(toks, q, end);
    if (names.tag === "err") return { tag: "err", message: names.message, pos: names.pos };
    columns = names.names;
    r = names.pos;
  }
  if (bracketed) {
    if (kindAt(toks, r) !== "RBRACKET") return { tag: "mappings" };
    return { tag: "ok", name: name, columns: columns, pos: r + 1 };
  }
  return { tag: "ok", name: name, columns: columns, pos: r };
}

/** `(a, b, c)`: a parenthesised list of plain identifiers */
function parseParenNames(toks: Token[], pos: number, end: number): NamesRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  if (kindAt(toks, pos) !== "LPAREN") return { tag: "err", message: expectedErr(toks, pos, "LPAREN", end), pos: posAt(toks, pos, end) };
  if (kindAt(toks, pos + 1) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, pos + 1, "IDENTIFIER", end), pos: posAt(toks, pos + 1, end) };
  const names: string[] = [textAt(toks, pos + 1)];
  let p = pos + 2;
  while (kindAt(toks, p) === "COMMA") {
    //@ invariant pos + 2 <= p && p <= toks.length
    //@ decreases toks.length - p
    if (kindAt(toks, p + 1) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, p + 1, "IDENTIFIER", end), pos: posAt(toks, p + 1, end) };
    names.push(textAt(toks, p + 1));
    p = p + 2;
  }
  if (kindAt(toks, p) !== "RPAREN") return { tag: "err", message: expectedErr(toks, p, "RPAREN", end), pos: posAt(toks, p, end) };
  return { tag: "ok", names: names, pos: p + 1 };
}

// ─── Subscripts ─────────────────────────────────────────────────────────────

/** σ's condition: bracketed, or implicit (ends where the operand starts) */
function parseSubscriptCond(toks: Token[], pos: number, end: number): CondRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 21
  if (kindAt(toks, pos) === "LBRACKET") return parseBracketed(toks, pos, end);
  const c = parseCondBeforeOperand(toks, pos, end);
  if (c.tag === "ok") return c;
  // Not splittable at an operand: parse plainly for a precise error
  return parseOr(toks, pos, end, true);
}

/** Join condition of ⟕ ⟖ ⟗: bracketed or implicit */
function parseRequiredCond(toks: Token[], pos: number, end: number): CondRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 21
  return parseSubscriptCond(toks, pos, end);
}

function parseBracketed(toks: Token[], pos: number, end: number): CondRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 20
  if (kindAt(toks, pos) !== "LBRACKET") return { tag: "err", message: expectedErr(toks, pos, "LBRACKET", end), pos: posAt(toks, pos, end) };
  const c = parseOr(toks, pos + 1, end, false);
  if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
  if (kindAt(toks, c.pos) !== "RBRACKET") return { tag: "err", message: expectedErr(toks, c.pos, "RBRACKET", end), pos: posAt(toks, c.pos, end) };
  return { tag: "ok", cond: c.cond, pos: c.pos + 1 };
}

/**
 * A condition directly followed by an operand, as in the implicit subscripts
 * `⋈ R.a = S.a S` or `σ (a > 1 or b = 2) (R)`; err if the tokens are not one.
 * `name(` is a function call (σ YEAR(d) = 2024 (R)) when the condition can go
 * on after it; otherwise the parenthesis is the operand's (σ a = b(R)).
 */
function parseCondBeforeOperand(toks: Token[], pos: number, end: number): CondRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 20
  const c = parseOr(toks, pos, end, true);
  if (c.tag === "ok" && (startsOperand(toks, c.pos) || isCallParen(toks, c.pos)) && condParenOK(toks, c.pos, end)) return c;
  return { tag: "err", message: "no condition before an operand", pos: posAt(toks, pos, end) };
}

function parseSubscriptColumns(toks: Token[], pos: number, end: number): ColsRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  if (kindAt(toks, pos) === "LBRACKET") {
    const cols = parseColumnList(toks, pos + 1, end);
    if (cols.tag === "err") return { tag: "err", message: cols.message, pos: cols.pos };
    if (kindAt(toks, cols.pos) !== "RBRACKET") return { tag: "err", message: expectedErr(toks, cols.pos, "RBRACKET", end), pos: posAt(toks, cols.pos, end) };
    return { tag: "ok", cols: cols.cols, pos: cols.pos + 1 };
  }
  return parseColumnList(toks, pos, end);
}

function parseSubscriptMappings(toks: Token[], pos: number, end: number): MapsRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  const bracketed = kindAt(toks, pos) === "LBRACKET";
  let p = bracketed ? pos + 1 : pos;
  const maps: RenameMapping[] = [];
  // eslint-disable-next-line no-constant-condition
  while (true) {
    //@ invariant pos <= p && p <= toks.length
    //@ invariant maps.length > 0 ==> pos < p
    //@ decreases toks.length - p
    if (kindAt(toks, p) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, p, "IDENTIFIER", end), pos: posAt(toks, p, end) };
    if (kindAt(toks, p + 1) !== "ARROW") return { tag: "err", message: expectedErr(toks, p + 1, "ARROW", end), pos: posAt(toks, p + 1, end) };
    if (kindAt(toks, p + 2) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, p + 2, "IDENTIFIER", end), pos: posAt(toks, p + 2, end) };
    maps.push({ from: textAt(toks, p), to: textAt(toks, p + 2) });
    p = p + 3;
    if (kindAt(toks, p) !== "COMMA") break;
    p = p + 1;
  }
  if (bracketed) {
    if (kindAt(toks, p) !== "RBRACKET") return { tag: "err", message: expectedErr(toks, p, "RBRACKET", end), pos: posAt(toks, p, end) };
    return { tag: "ok", maps: maps, pos: p + 1 };
  }
  return { tag: "ok", maps: maps, pos: p };
}

function parseSubscriptSorts(toks: Token[], pos: number, end: number): SortRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  const bracketed = kindAt(toks, pos) === "LBRACKET";
  let p = bracketed ? pos + 1 : pos;
  const sorts: SortColumn[] = [];
  // eslint-disable-next-line no-constant-condition
  while (true) {
    //@ invariant pos <= p && p <= toks.length
    //@ invariant sorts.length > 0 ==> pos < p
    //@ decreases toks.length - p
    const c = parseColumnRef(toks, p, end);
    if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
    p = c.pos;
    let desc = false;
    if (kindAt(toks, p) === "DESC") {
      desc = true;
      p = p + 1;
    } else if (kindAt(toks, p) === "ASC") {
      p = p + 1;
    }
    sorts.push({ column: c.col, desc: desc });
    if (kindAt(toks, p) !== "COMMA") break;
    p = p + 1;
  }
  if (bracketed) {
    if (kindAt(toks, p) !== "RBRACKET") return { tag: "err", message: expectedErr(toks, p, "RBRACKET", end), pos: posAt(toks, p, end) };
    return { tag: "ok", sorts: sorts, pos: p + 1 };
  }
  return { tag: "ok", sorts: sorts, pos: p };
}

/** γ subscript, in brackets or plainly (γ a; COUNT(b) (R)) */
function parseSubscriptGroup(toks: Token[], pos: number, end: number): GroupRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  if (kindAt(toks, pos) === "LBRACKET") {
    const g = parseGroupSpec(toks, pos + 1, end, false);
    if (g.tag === "err") return { tag: "err", message: g.message, pos: g.pos };
    if (kindAt(toks, g.pos) !== "RBRACKET") return { tag: "err", message: expectedErr(toks, g.pos, "RBRACKET", end), pos: posAt(toks, g.pos, end) };
    return { tag: "ok", groupBy: g.groupBy, aggs: g.aggs, pos: g.pos + 1 };
  }
  return parseGroupSpec(toks, pos, end, true);
}

/**
 * grouping = columns [ [";" | ","] aggregates ] | [";"] aggregates.
 * A name where aggStart says so begins the aggregates, any other is a grouping column.
 */
function parseGroupSpec(toks: Token[], pos: number, end: number, top: boolean): GroupRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  let groupBy: ColumnRef[] = [];
  let p = pos;
  if (kindAt(toks, p) === "IDENTIFIER" && !aggStart(toks, p, end, top)) {
    const g = parseGroupColumns(toks, p, end, top);
    if (g.tag === "err") return { tag: "err", message: g.message, pos: g.pos };
    groupBy = g.cols;
    p = g.pos;
  }
  let separated = false;
  if (kindAt(toks, p) === "SEMICOLON") {
    separated = true;
    p = p + 1;
  } else if (groupBy.length > 0 && kindAt(toks, p) === "COMMA") {
    separated = true;
    p = p + 1;
  }
  if (groupBy.length > 0 && !separated && !aggStart(toks, p, end, top)) {
    return { tag: "ok", groupBy: groupBy, aggs: [], pos: p };
  }
  const aggs = parseAggregates(toks, p, end);
  if (aggs.tag === "err") return { tag: "err", message: aggs.message, pos: aggs.pos };
  return { tag: "ok", groupBy: groupBy, aggs: aggs.aggs, pos: aggs.pos };
}

/** γ's grouping columns: they end before a "," that begins an aggregate (COUNT(x)) */
function parseGroupColumns(toks: Token[], pos: number, end: number, top: boolean): ColsRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  const cols: ColumnRef[] = [];
  let p = pos;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    //@ invariant pos <= p && p <= toks.length
    //@ invariant cols.length > 0 ==> pos < p
    //@ decreases toks.length - p
    const c = parseColumnRef(toks, p, end);
    if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
    cols.push(c.col);
    p = c.pos;
    if (!(kindAt(toks, p) === "COMMA" && kindAt(toks, p + 1) === "IDENTIFIER" && !aggStart(toks, p + 1, end, top))) break;
    p = p + 1;
  }
  return { tag: "ok", cols: cols, pos: p };
}

function parseSubscriptAggregates(toks: Token[], pos: number, end: number): AggsRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  if (kindAt(toks, pos) === "LBRACKET") {
    const a = parseAggregates(toks, pos + 1, end);
    if (a.tag === "err") return { tag: "err", message: a.message, pos: a.pos };
    if (kindAt(toks, a.pos) !== "RBRACKET") return { tag: "err", message: expectedErr(toks, a.pos, "RBRACKET", end), pos: posAt(toks, a.pos, end) };
    return { tag: "ok", aggs: a.aggs, pos: a.pos + 1 };
  }
  return parseAggregates(toks, pos, end);
}

/** aggregate { "," aggregate }, where aggregate = NAME(column | *) [AS alias] */
function parseAggregates(toks: Token[], pos: number, end: number): AggsRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  const aggs: AggregateExpr[] = [];
  let p = pos;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    //@ invariant pos <= p && p <= toks.length
    //@ invariant aggs.length > 0 ==> pos < p
    //@ decreases toks.length - p
    if (kindAt(toks, p) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, p, "IDENTIFIER", end), pos: posAt(toks, p, end) };
    const func = asciiUpper(textAt(toks, p));
    if (!isCallParen(toks, p + 1)) {
      return { tag: "err", message: "Expected '(' directly after " + textAt(toks, p) + " at position " + `${posAt(toks, p + 1, end)}`, pos: posAt(toks, p + 1, end) };
    }
    let col: ColumnRef = { column: "*" };
    let q = p + 2;
    if (kindAt(toks, q) === "STAR") {
      q = q + 1;
    } else {
      const c = parseColumnRef(toks, q, end);
      if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
      col = c.col;
      q = c.pos;
    }
    if (kindAt(toks, q) !== "RPAREN") return { tag: "err", message: expectedErr(toks, q, "RPAREN", end), pos: posAt(toks, q, end) };
    q = q + 1;
    let alias: string | undefined = undefined;
    if (kindAt(toks, q) === "AS") {
      if (kindAt(toks, q + 1) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, q + 1, "IDENTIFIER", end), pos: posAt(toks, q + 1, end) };
      alias = textAt(toks, q + 1);
      q = q + 2;
    }
    aggs.push({ func: func, column: col, alias: alias });
    p = q;
    if (kindAt(toks, p) !== "COMMA") break;
    p = p + 1;
  }
  return { tag: "ok", aggs: aggs, pos: p };
}

// ─── Columns ────────────────────────────────────────────────────────────────

function parseColumnRef(toks: Token[], pos: number, end: number): ColRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  if (kindAt(toks, pos) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, pos, "IDENTIFIER", end), pos: posAt(toks, pos, end) };
  const name = textAt(toks, pos);
  if (kindAt(toks, pos + 1) === "DOT") {
    if (kindAt(toks, pos + 2) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, pos + 2, "IDENTIFIER", end), pos: posAt(toks, pos + 2, end) };
    return { tag: "ok", col: { table: name, column: textAt(toks, pos + 2) }, pos: pos + 3 };
  }
  return { tag: "ok", col: { column: name }, pos: pos + 1 };
}

function parseColumnList(toks: Token[], pos: number, end: number): ColsRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  const cols: ColumnRef[] = [];
  let p = pos;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    //@ invariant pos <= p && p <= toks.length
    //@ invariant cols.length > 0 ==> pos < p
    //@ decreases toks.length - p
    const c = parseColumnRef(toks, p, end);
    if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
    cols.push(c.col);
    p = c.pos;
    if (kindAt(toks, p) !== "COMMA") break;
    p = p + 1;
  }
  return { tag: "ok", cols: cols, pos: p };
}

// ─── Conditions ─────────────────────────────────────────────────────────────

/**
 * Conditions. `top`: at the top level of a subscript written without brackets,
 * where the operand follows the condition (see parseValue).
 */
function parseOr(toks: Token[], pos: number, end: number, top: boolean): CondRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 19
  const first = parseAnd(toks, pos, end, top);
  if (first.tag === "err") return { tag: "err", message: first.message, pos: first.pos };
  let left = first.cond;
  let p = first.pos;
  while (kindAt(toks, p) === "OR") {
    //@ invariant pos < p && p <= toks.length
    //@ decreases toks.length - p
    const r = parseAnd(toks, p + 1, end, top);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    left = { type: "or", left: left, right: r.cond };
    p = r.pos;
  }
  return { tag: "ok", cond: left, pos: p };
}

function parseAnd(toks: Token[], pos: number, end: number, top: boolean): CondRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 18
  const first = parseNot(toks, pos, end, top);
  if (first.tag === "err") return { tag: "err", message: first.message, pos: first.pos };
  let left = first.cond;
  let p = first.pos;
  while (kindAt(toks, p) === "AND") {
    //@ invariant pos < p && p <= toks.length
    //@ decreases toks.length - p
    const r = parseNot(toks, p + 1, end, top);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    left = { type: "and", left: left, right: r.cond };
    p = r.pos;
  }
  return { tag: "ok", cond: left, pos: p };
}

function parseNot(toks: Token[], pos: number, end: number, top: boolean): CondRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 17
  if (kindAt(toks, pos) === "NOT") {
    const r = parseNot(toks, pos + 1, end, top);
    if (r.tag === "err") return { tag: "err", message: r.message, pos: r.pos };
    return { tag: "ok", cond: { type: "not", operand: r.cond }, pos: r.pos };
  }
  return parseComparison(toks, pos, end, top);
}

function comparator(k: TokKind): string {
  //@ verify
  if (k === "EQ") return "=";
  if (k === "NEQ") return "<>";
  if (k === "LT") return "<";
  if (k === "GT") return ">";
  if (k === "LTE") return "<=";
  if (k === "GTE") return ">=";
  return "";
}

function parseComparison(toks: Token[], pos: number, end: number, top: boolean): CondRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 16
  if (kindAt(toks, pos) === "LPAREN") {
    const c = parseOr(toks, pos + 1, end, false);
    if (c.tag === "err") return { tag: "err", message: c.message, pos: c.pos };
    if (kindAt(toks, c.pos) !== "RPAREN") return { tag: "err", message: expectedErr(toks, c.pos, "RPAREN", end), pos: posAt(toks, c.pos, end) };
    return { tag: "ok", cond: c.cond, pos: c.pos + 1 };
  }
  const left = parseValue(toks, pos, end, top);
  if (left.tag === "err") return { tag: "err", message: left.message, pos: left.pos };
  const op = comparator(kindAt(toks, left.pos));
  if (op === "") {
    return { tag: "err", message: "Expected a comparison (=, <>, <, >, <=, >=) at position " + `${posAt(toks, left.pos, end)}` + ", but got " + describe(toks, left.pos), pos: posAt(toks, left.pos, end) };
  }
  const right = parseValue(toks, left.pos + 1, end, top);
  if (right.tag === "err") return { tag: "err", message: right.message, pos: right.pos };
  return { tag: "ok", cond: { type: "comparison", left: left.value, op: op, right: right.value }, pos: right.pos };
}

/**
 * A value. `name(` is a function call; at the top level of a subscript (top),
 * only when the condition can go on after it (callFollows): otherwise the name
 * is a column and the "(" starts the operand (σ a = b(R) is σ a = b (R)).
 */
function parseValue(toks: Token[], pos: number, end: number, top: boolean): ValRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 15
  const k = kindAt(toks, pos);
  if (k === "STRING") return { tag: "ok", value: { type: "string", value: textAt(toks, pos) }, pos: pos + 1 };
  if (k === "NUMBER") return { tag: "ok", value: { type: "number", value: textAt(toks, pos) }, pos: pos + 1 };
  if (k !== "IDENTIFIER") {
    return { tag: "err", message: "Expected a value (a column, number, string or function call) at position " + `${posAt(toks, pos, end)}` + ", but got " + describe(toks, pos), pos: posAt(toks, pos, end) };
  }
  const name = textAt(toks, pos);
  if (isCallParen(toks, pos + 1)) {
    const c = parseCall(toks, pos, end);
    if (!top) return c;
    if (c.tag === "ok" && callFollows(toks, c.pos)) return c;
    return { tag: "ok", value: { type: "columnRef", ref: { column: name } }, pos: pos + 1 };
  }
  if (kindAt(toks, pos + 1) === "DOT") {
    if (kindAt(toks, pos + 2) !== "IDENTIFIER") return { tag: "err", message: expectedErr(toks, pos + 2, "IDENTIFIER", end), pos: posAt(toks, pos + 2, end) };
    return { tag: "ok", value: { type: "columnRef", ref: { table: name, column: textAt(toks, pos + 2) } }, pos: pos + 3 };
  }
  return { tag: "ok", value: { type: "columnRef", ref: { column: name } }, pos: pos + 1 };
}

/** NAME(args), with the "(" directly after the name */
function parseCall(toks: Token[], pos: number, end: number): ValRes {
  //@ verify
  //@ requires 0 <= pos && pos <= toks.length
  //@ ensures \result.tag === "ok" ==> pos < \result.pos && \result.pos <= toks.length
  //@ decreases (toks.length - pos) * 32 + 14
  if (!isCallParen(toks, pos + 1)) return { tag: "err", message: expectedErr(toks, pos + 1, "LPAREN", end), pos: posAt(toks, pos + 1, end) };
  const name = textAt(toks, pos);
  const args: ValueExpr[] = [];
  let p = pos + 2;
  if (kindAt(toks, p) !== "RPAREN") {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      //@ invariant pos + 2 <= p && p <= toks.length
      //@ decreases toks.length - p
      const a = parseValue(toks, p, end, false);
      if (a.tag === "err") return { tag: "err", message: a.message, pos: a.pos };
      args.push(a.value);
      p = a.pos;
      if (kindAt(toks, p) !== "COMMA") break;
      p = p + 1;
    }
  }
  if (kindAt(toks, p) !== "RPAREN") return { tag: "err", message: expectedErr(toks, p, "RPAREN", end), pos: posAt(toks, p, end) };
  return { tag: "ok", value: { type: "functionCall", name: name, args: args }, pos: p + 1 };
}

// ─── Words ──────────────────────────────────────────────────────────────────

/** ASCII upper case (aggregate names: COUNT, SUM, …) */
function asciiUpper(s: string): string {
  //@ verify
  //@ ensures \result.length === s.length
  let out = "";
  let i = 0;
  while (i < s.length) {
    //@ invariant 0 <= i && i <= s.length
    //@ invariant out.length === i
    //@ decreases s.length - i
    let c = s.charCodeAt(i);
    if (c >= 0x61 && c <= 0x7a) c = c - 32;
    out = out + String.fromCharCode(c);
    i = i + 1;
  }
  return out;
}

// ─── Reading a "(" directly after a name ───────────────────────────────────

/** Whether token p can begin an operand, a "(" directly after a name included */
function startsOperandAny(toks: Token[], p: number): boolean {
  //@ verify
  //@ requires 0 <= p
  return startsOperand(toks, p) || kindAt(toks, p) === "LPAREN";
}

/** What may follow a call in a subscript condition: a comparator, and, or, or the operand */
function callFollows(toks: Token[], p: number): boolean {
  //@ verify
  //@ requires 0 <= p
  const k = kindAt(toks, p);
  return comparator(k) !== "" || k === "AND" || k === "OR" || startsOperandAny(toks, p);
}

/**
 * Whether `name(…)` at i reads as a function call that the condition can go on
 * from. When it does not, the "(" is the operand's (σ a = b(R) is σ a = b (R)).
 */
function callViable(toks: Token[], i: number, end: number): boolean {
  //@ verify
  //@ requires 0 <= i
  if (!isCallParen(toks, i + 1)) return false;
  const c = parseCall(toks, i, end);
  if (c.tag === "err") return false;
  return callFollows(toks, c.pos);
}

/** Whether `(a, b)` at k reads as ρ's column list, followed by the operand */
function listViable(toks: Token[], k: number, end: number): boolean {
  //@ verify
  //@ requires 0 <= k
  if (k > toks.length) return false;
  const names = parseParenNames(toks, k, end);
  if (names.tag === "err") return false;
  return startsOperandAny(toks, names.pos);
}

/** Whether aggregates start at i (COUNT(x), …), followed by the operand */
function aggViable(toks: Token[], i: number, end: number): boolean {
  //@ verify
  //@ requires 0 <= i
  if (i > toks.length) return false;
  const a = parseAggregates(toks, i, end);
  if (a.tag === "err") return false;
  return startsOperandAny(toks, a.pos);
}

/** After a condition: an operand may start with a "(" directly after a name only if the name is no call */
function condParenOK(toks: Token[], k: number, end: number): boolean {
  //@ verify
  //@ requires 0 <= k
  return !isCallParen(toks, k) || !callViable(toks, k - 1, end);
}

/** After a renaming: … only if the parenthesis is no column list */
function renameParenOK(toks: Token[], k: number, end: number): boolean {
  //@ verify
  //@ requires 0 <= k
  return !isCallParen(toks, k) || !listViable(toks, k, end);
}

/** After a grouping: … only if the name begins no aggregates */
function groupParenOK(toks: Token[], k: number, end: number): boolean {
  //@ verify
  //@ requires 0 <= k
  return !isCallParen(toks, k) || !aggViable(toks, k - 1, end);
}

/**
 * Whether the name at p begins an aggregate (COUNT(x)): it has a "(" directly
 * after it and, outside brackets (top), the aggregates are followed by the operand.
 * Otherwise it is a grouping column (γ city(R) is γ city (R)).
 */
function aggStart(toks: Token[], p: number, end: number, top: boolean): boolean {
  //@ verify
  //@ requires 0 <= p
  return kindAt(toks, p) === "IDENTIFIER" && isCallParen(toks, p + 1) && (!top || aggViable(toks, p, end));
}
