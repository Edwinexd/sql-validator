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

import type { DatabaseEngine } from "../database/types";
import { IDENT_CHAR, IDENT_START, isBareName, normalizeRA } from "./raShared";

// ─── Token Types ────────────────────────────────────────────────────────────

enum TokenType {
  // Unary operators
  SIGMA = "SIGMA",       // σ or sigma
  PI = "PI",             // π or pi
  RHO = "RHO",           // ρ or rho
  GAMMA = "GAMMA",       // γ or gamma (grouping/aggregation)
  TAU = "TAU",           // τ or tau (sorting)
  DELTA = "DELTA",       // δ or delta (duplicate elimination / DISTINCT)
  // Binary operators
  CROSS = "CROSS",       // × or cross
  STAR = "STAR",         // *: A * B (cross product, as on some slides) or COUNT(*)
  NATJOIN = "NATJOIN",   // ⋈ or natjoin
  JOIN = "JOIN",         // join (theta join with condition)
  UNION = "UNION",       // ∪ or union
  INTERSECT = "INTERSECT", // ∩ or intersect
  MINUS = "MINUS",       // − or minus or \
  DIVIDE = "DIVIDE",     // ÷ or divide
  LEFTJOIN = "LEFTJOIN", // ⟕ or leftjoin
  RIGHTJOIN = "RIGHTJOIN", // ⟖ or rightjoin
  FULLJOIN = "FULLJOIN", // ⟗ or fulljoin
  LEFTSEMIJOIN = "LEFTSEMIJOIN",   // ⋉ or leftsemijoin
  RIGHTSEMIJOIN = "RIGHTSEMIJOIN", // ⋊ or rightsemijoin
  ANTIJOIN = "ANTIJOIN", // ▷ or antijoin
  // Delimiters
  LPAREN = "LPAREN",     // (
  RPAREN = "RPAREN",     // )
  LBRACKET = "LBRACKET", // [
  RBRACKET = "RBRACKET", // ]
  COMMA = "COMMA",       // ,
  // Identifiers, literals
  IDENTIFIER = "IDENTIFIER",
  NUMBER = "NUMBER",
  STRING = "STRING",     // 'value'
  // Condition tokens (passed through inside brackets)
  CONDITION = "CONDITION",
  // Operators within conditions
  EQ = "EQ",             // =
  NEQ = "NEQ",           // <> or !=
  LT = "LT",             // <
  GT = "GT",             // >
  LTE = "LTE",           // <=
  GTE = "GTE",           // >=
  AND = "AND",
  OR = "OR",
  NOT = "NOT",
  DOT = "DOT",           // .
  ARROW = "ARROW",       // → or ->
  ASSIGN = "ASSIGN",     // ← or <-
  SEMICOLON = "SEMICOLON",
  EOF = "EOF",
}

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

// ─── Tokenizer ──────────────────────────────────────────────────────────────

// Unicode symbol → TokenType map
const UNICODE_OPS: Record<string, TokenType> = {
  "σ": TokenType.SIGMA,
  "π": TokenType.PI,
  "ρ": TokenType.RHO,
  "γ": TokenType.GAMMA,
  "τ": TokenType.TAU,
  "δ": TokenType.DELTA,
  "×": TokenType.CROSS,
  "⋈": TokenType.NATJOIN,
  "∪": TokenType.UNION,
  "∩": TokenType.INTERSECT,
  "−": TokenType.MINUS,
  "÷": TokenType.DIVIDE,
  "⟕": TokenType.LEFTJOIN,
  "⟖": TokenType.RIGHTJOIN,
  "⟗": TokenType.FULLJOIN,
  "⋉": TokenType.LEFTSEMIJOIN,
  "⋊": TokenType.RIGHTSEMIJOIN,
  "▷": TokenType.ANTIJOIN,
  "←": TokenType.ASSIGN,
  "≠": TokenType.NEQ,
  "≤": TokenType.LTE,
  "≥": TokenType.GTE,
};

// Keyword → TokenType map (case-insensitive)
const KEYWORD_OPS: Record<string, TokenType> = {
  "sigma": TokenType.SIGMA,
  "select": TokenType.SIGMA,
  "pi": TokenType.PI,
  "project": TokenType.PI,
  "rho": TokenType.RHO,
  "rename": TokenType.RHO,
  "gamma": TokenType.GAMMA,
  "tau": TokenType.TAU,
  "sort": TokenType.TAU,
  "delta": TokenType.DELTA,
  "distinct": TokenType.DELTA,
  "cross": TokenType.CROSS,
  "natjoin": TokenType.NATJOIN,
  "join": TokenType.JOIN,
  "union": TokenType.UNION,
  "intersect": TokenType.INTERSECT,
  "minus": TokenType.MINUS,
  "difference": TokenType.MINUS,
  "divide": TokenType.DIVIDE,
  "leftjoin": TokenType.LEFTJOIN,
  "rightjoin": TokenType.RIGHTJOIN,
  "fulljoin": TokenType.FULLJOIN,
  "leftsemijoin": TokenType.LEFTSEMIJOIN,
  "rightsemijoin": TokenType.RIGHTSEMIJOIN,
  "antijoin": TokenType.ANTIJOIN,
  "and": TokenType.AND,
  "or": TokenType.OR,
  "not": TokenType.NOT,
};

function tokenize(rawInput: string): Token[] {
  const input = normalizeRA(rawInput);
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    // Skip comments (lines starting with --)
    if (input[i] === "-" && i + 1 < input.length && input[i + 1] === "-") {
      while (i < input.length && input[i] !== "\n") i++;
      continue;
    }

    // All whitespace, line breaks included, only separates tokens. Statements
    // end at ';' or where a new assignment (name ← …) begins; see Parser.parse().
    if (/\s/.test(input[i])) {
      i++;
      continue;
    }

    const pos = i;
    const ch = input[i];

    // Check for Unicode operators
    if (UNICODE_OPS[ch]) {
      tokens.push({ type: UNICODE_OPS[ch], value: ch, pos });
      i++;
      continue;
    }

    // Single-char tokens
    if (ch === "(") { tokens.push({ type: TokenType.LPAREN, value: ch, pos }); i++; continue; }
    if (ch === ")") { tokens.push({ type: TokenType.RPAREN, value: ch, pos }); i++; continue; }
    if (ch === "[") { tokens.push({ type: TokenType.LBRACKET, value: ch, pos }); i++; continue; }
    if (ch === "]") { tokens.push({ type: TokenType.RBRACKET, value: ch, pos }); i++; continue; }
    // Curly braces as alternative to square brackets (LaTeX-style σ_{cond})
    if (ch === "{") { tokens.push({ type: TokenType.LBRACKET, value: ch, pos }); i++; continue; }
    if (ch === "}") { tokens.push({ type: TokenType.RBRACKET, value: ch, pos }); i++; continue; }
    // Underscore: skip silently (allows LaTeX-style σ_{cond} — the _ is just decoration)
    if (ch === "_") { i++; continue; }
    if (ch === ",") { tokens.push({ type: TokenType.COMMA, value: ch, pos }); i++; continue; }
    if (ch === ".") { tokens.push({ type: TokenType.DOT, value: ch, pos }); i++; continue; }
    if (ch === ";") { tokens.push({ type: TokenType.SEMICOLON, value: ch, pos }); i++; continue; }
    if (ch === "\\") { tokens.push({ type: TokenType.MINUS, value: ch, pos }); i++; continue; }
    if (ch === "*") { tokens.push({ type: TokenType.STAR, value: ch, pos }); i++; continue; }

    // |X| or |><| — natural join
    if (ch === "|") {
      // Check for |X|
      if (i + 2 < input.length && (input[i + 1] === "X" || input[i + 1] === "x") && input[i + 2] === "|") {
        tokens.push({ type: TokenType.JOIN, value: "|X|", pos });
        i += 3;
        continue;
      }
      // Check for |><|
      if (i + 3 < input.length && input[i + 1] === ">" && input[i + 2] === "<" && input[i + 3] === "|") {
        tokens.push({ type: TokenType.JOIN, value: "|><|", pos });
        i += 4;
        continue;
      }
    }

    // Arrow: → or ->
    if (ch === "→") { tokens.push({ type: TokenType.ARROW, value: ch, pos }); i++; continue; }
    if (ch === "-" && i + 1 < input.length && input[i + 1] === ">") {
      tokens.push({ type: TokenType.ARROW, value: "->", pos });
      i += 2;
      continue;
    }

    // Assignment: <- (must be checked before comparison operators)
    if (ch === "<" && i + 1 < input.length && input[i + 1] === "-") {
      tokens.push({ type: TokenType.ASSIGN, value: "<-", pos }); i += 2; continue;
    }

    // Comparison operators
    if (ch === "=" ) { tokens.push({ type: TokenType.EQ, value: "=", pos }); i++; continue; }
    if (ch === "<" && i + 1 < input.length && input[i + 1] === ">") {
      tokens.push({ type: TokenType.NEQ, value: "<>", pos }); i += 2; continue;
    }
    if (ch === "!" && i + 1 < input.length && input[i + 1] === "=") {
      tokens.push({ type: TokenType.NEQ, value: "!=", pos }); i += 2; continue;
    }
    if (ch === "<" && i + 1 < input.length && input[i + 1] === "=") {
      tokens.push({ type: TokenType.LTE, value: "<=", pos }); i += 2; continue;
    }
    if (ch === ">" && i + 1 < input.length && input[i + 1] === "=") {
      tokens.push({ type: TokenType.GTE, value: ">=", pos }); i += 2; continue;
    }
    if (ch === "<") { tokens.push({ type: TokenType.LT, value: "<", pos }); i++; continue; }
    if (ch === ">") { tokens.push({ type: TokenType.GT, value: ">", pos }); i++; continue; }

    // Minus (as set difference) when not part of ->
    if (ch === "-") { tokens.push({ type: TokenType.MINUS, value: "-", pos }); i++; continue; }

    // String literals
    if (ch === "'") {
      let str = "";
      i++; // skip opening quote
      while (i < input.length && input[i] !== "'") {
        if (input[i] === "\\" && i + 1 < input.length) {
          str += input[i + 1];
          i += 2;
        } else {
          str += input[i];
          i++;
        }
      }
      if (i >= input.length) throw new RAError(`Unterminated string literal at position ${pos}`);
      i++; // skip closing quote
      tokens.push({ type: TokenType.STRING, value: str, pos });
      continue;
    }

    // Numbers
    if (/\d/.test(ch)) {
      let num = "";
      while (i < input.length && /[\d.]/.test(input[i])) {
        num += input[i];
        i++;
      }
      tokens.push({ type: TokenType.NUMBER, value: num, pos });
      continue;
    }

    // Identifiers and keywords
    if (IDENT_START.test(ch)) {
      let ident = "";
      while (i < input.length && IDENT_CHAR.test(input[i])) {
        ident += input[i];
        i++;
      }
      // LaTeX-style keyword subscripts (sigma_{cond}): the trailing _ is decoration
      const bare = ident.replace(/_+$/, "");
      if (bare !== ident && KEYWORD_OPS[bare.toLowerCase()] && /^\s*[[{]/.test(input.slice(i))) {
        tokens.push({ type: KEYWORD_OPS[bare.toLowerCase()], value: bare, pos });
        continue;
      }
      const lower = ident.toLowerCase();
      // NATURAL JOIN, as in SQL and on the lecture slides
      const naturalJoin = lower === "natural" ? /^\s+join(?![\p{L}\p{N}_])/iu.exec(input.slice(i)) : null;
      if (naturalJoin) {
        tokens.push({ type: TokenType.JOIN, value: ident + naturalJoin[0], pos });
        i += naturalJoin[0].length;
        continue;
      }
      if (KEYWORD_OPS[lower]) {
        tokens.push({ type: KEYWORD_OPS[lower], value: ident, pos });
      } else {
        tokens.push({ type: TokenType.IDENTIFIER, value: ident, pos });
      }
      continue;
    }

    throw new RAError(`Unexpected character '${ch}' at position ${pos}`);
  }

  tokens.push({ type: TokenType.EOF, value: "", pos: i });
  return tokens;
}

// ─── AST Node Types ─────────────────────────────────────────────────────────

type RANode =
  | TableNode
  | SelectionNode
  | ProjectionNode
  | RenameNode
  | GroupNode
  | SortNode
  | DistinctNode
  | CrossProductNode
  | NaturalJoinNode
  | ThetaJoinNode
  | LeftJoinNode
  | RightJoinNode
  | FullJoinNode
  | LeftSemiJoinNode
  | RightSemiJoinNode
  | AntiJoinNode
  | UnionNode
  | IntersectNode
  | DifferenceNode
  | DivisionNode;

interface TableNode { type: "table"; name: string }
interface SelectionNode { type: "selection"; condition: ConditionNode; relation: RANode }
interface ProjectionNode { type: "projection"; columns: ColumnRef[]; relation: RANode }
/**
 * Rename. Either column mappings (ρ[old→new](R)), or a relation rename
 * (ρ P (R)) optionally giving every column a new name (ρ P(a, b) (R)).
 */
interface RenameNode {
  type: "rename";
  mappings: RenameMapping[];
  relation: RANode;
  relationName?: string;
  columnNames?: string[];
}
interface GroupNode { type: "group"; groupBy: ColumnRef[]; aggregates: AggregateExpr[]; relation: RANode }
interface SortNode { type: "sort"; columns: SortColumn[]; relation: RANode }
interface DistinctNode { type: "distinct"; relation: RANode }
interface CrossProductNode { type: "crossProduct"; left: RANode; right: RANode }
interface NaturalJoinNode { type: "naturalJoin"; left: RANode; right: RANode }
interface ThetaJoinNode { type: "thetaJoin"; condition: ConditionNode; left: RANode; right: RANode }
interface LeftJoinNode { type: "leftJoin"; condition: ConditionNode; left: RANode; right: RANode }
interface RightJoinNode { type: "rightJoin"; condition: ConditionNode; left: RANode; right: RANode }
interface FullJoinNode { type: "fullJoin"; condition: ConditionNode; left: RANode; right: RANode }
interface LeftSemiJoinNode { type: "leftSemiJoin"; left: RANode; right: RANode }
interface RightSemiJoinNode { type: "rightSemiJoin"; left: RANode; right: RANode }
interface AntiJoinNode { type: "antiJoin"; left: RANode; right: RANode }
interface UnionNode { type: "union"; left: RANode; right: RANode }
interface IntersectNode { type: "intersect"; left: RANode; right: RANode }
interface DifferenceNode { type: "difference"; left: RANode; right: RANode }
interface DivisionNode { type: "division"; left: RANode; right: RANode }

interface ColumnRef { table?: string; column: string }
interface RenameMapping { from: string; to: string }
interface SortColumn { column: ColumnRef; desc: boolean }
interface AggregateExpr { func: string; column: ColumnRef; alias?: string }

type ConditionNode =
  | ComparisonNode
  | AndNode
  | OrNode
  | NotNode;

interface ComparisonNode { type: "comparison"; left: ValueExpr; op: string; right: ValueExpr }
interface AndNode { type: "and"; left: ConditionNode; right: ConditionNode }
interface OrNode { type: "or"; left: ConditionNode; right: ConditionNode }
interface NotNode { type: "not"; operand: ConditionNode }

type ValueExpr =
  | ColumnRefExpr
  | StringLiteral
  | NumberLiteral
  | FunctionCallExpr;

interface ColumnRefExpr { type: "columnRef"; ref: ColumnRef }
interface StringLiteral { type: "string"; value: string }
interface NumberLiteral { type: "number"; value: string }
interface FunctionCallExpr { type: "functionCall"; name: string; args: ValueExpr[] }

// ─── Error Type ─────────────────────────────────────────────────────────────

export class RAError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RAError";
  }
}

// ─── Parser ─────────────────────────────────────────────────────────────────

interface RAProgram {
  /** `name ← expr`; with `columns`, `name(a, b) ← expr` renames the columns in order */
  assignments: { name: string; columns?: string[]; expr: RANode }[];
  result: RANode;
}

/** Prefix (unary) operators */
const UNARY_OP_TOKENS = new Set<TokenType>([
  TokenType.SIGMA, TokenType.PI, TokenType.RHO, TokenType.GAMMA, TokenType.TAU, TokenType.DELTA,
]);

class Parser {
  private tokens: Token[];
  private pos: number;
  /**
   * When set, `name(` is never read as a function call. Used to re-parse an
   * implicit subscript such as `σ a = b (R)`, where `(R)` is the operand.
   */
  private noFunctionCalls = false;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
    this.pos = 0;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private advance(): Token {
    const token = this.tokens[this.pos];
    this.pos++;
    return token;
  }

  private expect(type: TokenType): Token {
    const token = this.peek();
    if (token.type !== type) {
      throw new RAError(`Expected ${type} but got ${token.type} ('${token.value}') at position ${token.pos}`);
    }
    return this.advance();
  }

  private match(type: TokenType): boolean {
    if (this.peek().type === type) {
      this.advance();
      return true;
    }
    return false;
  }

  // Grammar (precedence low→high):
  //   program   = { name [ "(" names ")" ] ← expr [;] } [ expr ]
  //   expr      = union_expr
  //   union_expr = intersect_expr (( ∪ | − ) intersect_expr)*
  //   intersect_expr = join_expr ( ∩ join_expr)*
  //   join_expr = unary_expr (( × | * | ⋈ | ⋈[cond] | join[cond] | ÷ | ⟕[cond] | ⟖[cond] | ⟗[cond] | ⋉ | ⋊ | ▷ ) unary_expr)*
  //   unary_expr = (σ[cond] | π[cols] | ρ[mappings] | γ[...] | τ[...] | δ) unary_expr
  //              | cols γ aggregates unary_expr | primary
  //   primary = IDENTIFIER | '(' expr ')'

  parse(): RAProgram {
    const assignments: RAProgram["assignments"] = [];

    // Skip leading separators
    while (this.peek().type === TokenType.SEMICOLON) this.advance();

    while (this.peek().type !== TokenType.EOF) {
      // Assignment: name ← expr, or name(a, b) ← expr renaming the columns
      if (this.isAssignmentStart(this.pos)) {
        const name = this.advance().value;
        const columns = this.peek().type === TokenType.LPAREN ? this.parseParenIdentifierList() : undefined;
        this.expect(TokenType.ASSIGN);
        const expr = this.parseUnionExpr();
        assignments.push({ name, columns, expr });
        // Consume optional statement separators. Without one, the statement
        // ends where the next token cannot continue the expression.
        while (this.peek().type === TokenType.SEMICOLON) {
          this.advance();
        }
        continue;
      }

      // Parse the final result expression
      const result = this.parseUnionExpr();
      // Consume trailing separators
      while (this.peek().type === TokenType.SEMICOLON) {
        this.advance();
      }
      if (this.peek().type !== TokenType.EOF) {
        throw new RAError(`Unexpected token '${this.peek().value}' at position ${this.peek().pos}`);
      }
      return { assignments, result };
    }

    // If we only have assignments and no final expression, implicitly return the last assigned variable
    if (assignments.length > 0) {
      const lastName = assignments[assignments.length - 1].name;
      return { assignments, result: { type: "table", name: lastName } };
    }

    throw new RAError("Empty expression");
  }

  private parseUnionExpr(): RANode {
    let left = this.parseIntersectExpr();
    while (this.peek().type === TokenType.UNION || this.peek().type === TokenType.MINUS) {
      const op = this.advance();
      const right = this.parseIntersectExpr();
      if (op.type === TokenType.UNION) {
        left = { type: "union", left, right };
      } else {
        left = { type: "difference", left, right };
      }
    }
    return left;
  }

  private parseIntersectExpr(): RANode {
    let left = this.parseJoinExpr();
    while (this.peek().type === TokenType.INTERSECT) {
      this.advance();
      const right = this.parseJoinExpr();
      left = { type: "intersect", left, right };
    }
    return left;
  }

  private parseJoinExpr(): RANode {
    let left = this.parseUnaryExpr();
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const t = this.peek().type;
      if (t === TokenType.CROSS || t === TokenType.STAR) {
        this.advance();
        const right = this.parseUnaryExpr();
        left = { type: "crossProduct", left, right };
      } else if (t === TokenType.NATJOIN || t === TokenType.JOIN) {
        this.advance();
        // ⋈[cond] S, or an implicit subscript ⋈ cond S; otherwise a natural join
        const condition = this.parseOptionalJoinCondition();
        const right = this.parseUnaryExpr();
        left = condition
          ? { type: "thetaJoin", condition, left, right }
          : { type: "naturalJoin", left, right };
      } else if (t === TokenType.DIVIDE) {
        this.advance();
        const right = this.parseUnaryExpr();
        left = { type: "division", left, right };
      } else if (t === TokenType.LEFTJOIN) {
        this.advance();
        const condition = this.parseJoinCondition();
        const right = this.parseUnaryExpr();
        left = { type: "leftJoin", condition, left, right };
      } else if (t === TokenType.RIGHTJOIN) {
        this.advance();
        const condition = this.parseJoinCondition();
        const right = this.parseUnaryExpr();
        left = { type: "rightJoin", condition, left, right };
      } else if (t === TokenType.FULLJOIN) {
        this.advance();
        const condition = this.parseJoinCondition();
        const right = this.parseUnaryExpr();
        left = { type: "fullJoin", condition, left, right };
      } else if (t === TokenType.LEFTSEMIJOIN) {
        this.advance();
        const right = this.parseUnaryExpr();
        left = { type: "leftSemiJoin", left, right };
      } else if (t === TokenType.RIGHTSEMIJOIN) {
        this.advance();
        const right = this.parseUnaryExpr();
        left = { type: "rightSemiJoin", left, right };
      } else if (t === TokenType.ANTIJOIN) {
        this.advance();
        const right = this.parseUnaryExpr();
        left = { type: "antiJoin", left, right };
      } else {
        break;
      }
    }
    return left;
  }

  /** Whether the next token can begin an operand (a relation expression) */
  private startsOperand(): boolean {
    const t = this.peek().type;
    if (t === TokenType.IDENTIFIER) return !this.isAssignmentStart(this.pos);
    return t === TokenType.LPAREN || UNARY_OP_TOKENS.has(t);
  }

  /** Whether an assignment begins at token k: `name ←` or `name(a, b) ←` */
  private isAssignmentStart(k: number): boolean {
    const at = (n: number) => this.tokens[n]?.type;
    if (at(k) !== TokenType.IDENTIFIER) return false;
    if (at(k + 1) === TokenType.ASSIGN) return true;
    if (at(k + 1) !== TokenType.LPAREN || at(k + 2) !== TokenType.IDENTIFIER) return false;
    let n = k + 3;
    while (at(n) === TokenType.COMMA && at(n + 1) === TokenType.IDENTIFIER) n += 2;
    return at(n) === TokenType.RPAREN && at(n + 1) === TokenType.ASSIGN;
  }

  /**
   * Run a speculative parse. Returns its result, or null (with the position
   * restored) if it throws an RAError or returns null.
   */
  private attempt<T>(fn: () => T | null): T | null {
    const saved = this.pos;
    try {
      const result = fn();
      if (result !== null) return result;
    } catch (e) {
      if (!(e instanceof RAError)) throw e;
    }
    this.pos = saved;
    return null;
  }

  /**
   * A condition directly followed by an operand, as in the implicit subscripts
   * `⋈ R.a = S.a S` or `σ (a > 1 or b = 2) (R)`. Null if the tokens are not one.
   */
  private parseConditionBeforeOperand(): ConditionNode | null {
    const parse = () => {
      const condition = this.parseOrCondition();
      return this.startsOperand() ? condition : null;
    };
    // First allow function calls (σ YEAR(d) = 2024 (R)); if no operand is left
    // over, the last `name(...)` was really `name` followed by the operand.
    return this.attempt(parse) ?? this.attempt(() => {
      this.noFunctionCalls = true;
      try {
        return parse();
      } finally {
        this.noFunctionCalls = false;
      }
    });
  }

  /**
   * Join condition after ⋈/join: bracketed, implicit, or none (natural join).
   * `R ⋈ S` has no condition because `S` alone is not a comparison.
   */
  private parseOptionalJoinCondition(): ConditionNode | null {
    if (this.peek().type === TokenType.LBRACKET) return this.parseBracketedCondition();
    return this.parseConditionBeforeOperand();
  }

  /** Required join condition (outer joins): bracketed or implicit */
  private parseJoinCondition(): ConditionNode {
    if (this.peek().type === TokenType.LBRACKET) return this.parseBracketedCondition();
    return this.parseConditionBeforeOperand() ?? this.parseOrCondition();
  }

  /**
   * Check if the next token starts a subscript (bracket or implicit).
   * Returns true if it's `[`, `{`, or any non-`(` token that could begin
   * an implicit subscript (i.e., the subscript content before `(`).
   */
  private hasSubscript(): boolean {
    return this.peek().type === TokenType.LBRACKET || this.peek().type !== TokenType.LPAREN;
  }

  /**
   * Parse a subscript that may be:
   * 1. Bracketed: `[...]` or `{...}`
   * 2. Implicit: tokens up to the next unmatched `(`
   *
   * For implicit subscripts, we temporarily inject LBRACKET/RBRACKET
   * around the subscript tokens so the same parsing logic can be reused.
   */
  private parseSubscriptCondition(): ConditionNode {
    if (this.peek().type === TokenType.LBRACKET) {
      return this.parseBracketedCondition();
    }
    // Implicit subscript: the condition runs until the operand starts.
    // If it cannot be split that way, parse it plainly for a precise error.
    return this.parseConditionBeforeOperand() ?? this.parseOrCondition();
  }

  private parseSubscriptColumns(): ColumnRef[] {
    if (this.peek().type === TokenType.LBRACKET) {
      this.expect(TokenType.LBRACKET);
      const cols = this.parseColumnList();
      this.expect(TokenType.RBRACKET);
      return cols;
    }
    // Implicit: parse column list until LPAREN
    return this.parseColumnList();
  }

  private parseSubscriptRenameMappings(): RenameMapping[] {
    if (this.peek().type === TokenType.LBRACKET) {
      this.expect(TokenType.LBRACKET);
      const mappings = this.parseRenameMappings();
      this.expect(TokenType.RBRACKET);
      return mappings;
    }
    return this.parseRenameMappings();
  }

  private parseSubscriptGroupSpec(): { groupBy: ColumnRef[]; aggregates: AggregateExpr[] } {
    if (this.peek().type === TokenType.LBRACKET) {
      this.expect(TokenType.LBRACKET);
      const spec = this.parseGroupSpec();
      this.expect(TokenType.RBRACKET);
      return spec;
    }
    return this.parseGroupSpec();
  }

  private parseSubscriptSortColumns(): SortColumn[] {
    if (this.peek().type === TokenType.LBRACKET) {
      this.expect(TokenType.LBRACKET);
      const cols = this.parseSortColumns();
      this.expect(TokenType.RBRACKET);
      return cols;
    }
    return this.parseSortColumns();
  }

  /**
   * Parse the operand of a unary operator.
   * If `(` follows, parse `(expr)`. Otherwise parse another unary or a table name.
   * This allows `π[cols] σ[cond] Person` without mandatory parentheses.
   */
  private parseUnaryOperand(): RANode {
    if (this.peek().type === TokenType.LPAREN) {
      this.advance();
      const expr = this.parseUnionExpr();
      this.expect(TokenType.RPAREN);
      return expr;
    }
    return this.parseUnaryExpr();
  }

  private parseUnaryExpr(): RANode {
    const t = this.peek().type;

    if (t === TokenType.SIGMA) {
      this.advance();
      // σ (a > 1 or b = 2) (R): an implicit condition that starts with a parenthesis
      if (this.peek().type === TokenType.LPAREN) {
        const condition = this.parseConditionBeforeOperand();
        if (condition) {
          const relation = this.parseUnaryOperand();
          return { type: "selection", condition, relation };
        }
      }
      if (this.hasSubscript()) {
        const condition = this.parseSubscriptCondition();
        const relation = this.parseUnaryOperand();
        return { type: "selection", condition, relation };
      }
      throw new RAError("Selection (σ) requires a condition — write σ condition (R), e.g. σ age > 20 (Person), or σ[condition](R)");
    }

    if (t === TokenType.PI) {
      this.advance();
      if (this.hasSubscript()) {
        const columns = this.parseSubscriptColumns();
        const relation = this.parseUnaryOperand();
        return { type: "projection", columns, relation };
      }
      throw new RAError("Projection (π) requires a column list — write π cols (R), e.g. π name, city (Person), or π[cols](R)");
    }

    if (t === TokenType.RHO) {
      this.advance();
      // ρ P (R), ρ P(a, b) (R), ρ[P](R): rename the relation (and optionally its columns)
      const relRename = this.parseRelationRename();
      if (relRename) {
        const relation = this.parseUnaryOperand();
        return { type: "rename", mappings: [], relation, ...relRename };
      }
      if (this.hasSubscript()) {
        const mappings = this.parseSubscriptRenameMappings();
        const relation = this.parseUnaryOperand();
        return { type: "rename", mappings, relation };
      }
      throw new RAError("Rename (ρ) requires a new name — write ρ S (R), ρ old→new (R), or ρ[old→new](R)");
    }

    if (t === TokenType.GAMMA) {
      this.advance();
      if (this.hasSubscript()) {
        const { groupBy, aggregates } = this.parseSubscriptGroupSpec();
        const relation = this.parseUnaryOperand();
        return { type: "group", groupBy, aggregates, relation };
      }
      throw new RAError("Grouping (γ) requires a specification — write γ groupCols; AGG(col) (R) or γ[groupCols; AGG(col)](R)");
    }

    if (t === TokenType.TAU) {
      this.advance();
      if (this.hasSubscript()) {
        const columns = this.parseSubscriptSortColumns();
        const relation = this.parseUnaryOperand();
        return { type: "sort", columns, relation };
      }
      throw new RAError("Sort (τ) requires a column list — write τ col (R) or τ[col](R)");
    }

    if (t === TokenType.DELTA) {
      this.advance();
      const relation = this.parseUnaryOperand();
      return { type: "distinct", relation };
    }

    // Company γ COUNT(Person) (R): grouping columns written before the symbol
    // Tried as a whole: `R × S` may also end a statement before one starting with γ.
    const prefixGroup = this.attempt((): RANode | null => {
      if (this.peek().type !== TokenType.IDENTIFIER) return null;
      const groupBy = this.parseColumnList();
      if (!this.match(TokenType.GAMMA)) return null;
      const aggregates = this.parseSubscriptAggregates();
      const relation = this.parseUnaryOperand();
      return { type: "group", groupBy, aggregates, relation };
    });
    if (prefixGroup) return prefixGroup;

    return this.parsePrimary();
  }

  /**
   * Parse the subscript of a relation rename, or return null (position
   * restored) when the subscript is column mappings (old→new) instead.
   */
  private parseRelationRename(): { relationName: string; columnNames?: string[] } | null {
    return this.attempt(() => {
      const bracketed = this.match(TokenType.LBRACKET);
      if (this.peek().type !== TokenType.IDENTIFIER) return null;
      const relationName = this.advance().value;
      if (this.peek().type === TokenType.ARROW || this.peek().type === TokenType.DOT) return null;
      let columnNames: string[] | undefined;
      if (this.peek().type === TokenType.LPAREN) {
        // ρ P(a, b) (R) has a column list; in ρ P (R) the parenthesis is the operand
        columnNames = this.attempt(() => {
          const names = this.parseParenIdentifierList();
          return bracketed || this.startsOperand() ? names : null;
        }) ?? undefined;
      }
      if (bracketed) this.expect(TokenType.RBRACKET);
      else if (!columnNames && !this.startsOperand()) return null;
      return { relationName, columnNames };
    });
  }

  /** `(a, b, c)`: a parenthesised list of plain identifiers */
  private parseParenIdentifierList(): string[] {
    this.expect(TokenType.LPAREN);
    const names = [this.expect(TokenType.IDENTIFIER).value];
    while (this.match(TokenType.COMMA)) names.push(this.expect(TokenType.IDENTIFIER).value);
    this.expect(TokenType.RPAREN);
    return names;
  }

  private parsePrimary(): RANode {
    if (this.peek().type === TokenType.LPAREN) {
      this.advance();
      const expr = this.parseUnionExpr();
      this.expect(TokenType.RPAREN);
      return expr;
    }

    if (this.peek().type === TokenType.IDENTIFIER) {
      const name = this.advance().value;
      return { type: "table", name };
    }

    throw new RAError(`Expected table name or '(' at position ${this.peek().pos}, got '${this.peek().value}'`);
  }

  // ─── Condition parsing ──────────────────────────────────────

  private parseBracketedCondition(): ConditionNode {
    this.expect(TokenType.LBRACKET);
    const cond = this.parseOrCondition();
    this.expect(TokenType.RBRACKET);
    return cond;
  }

  private parseOrCondition(): ConditionNode {
    let left = this.parseAndCondition();
    while (this.peek().type === TokenType.OR) {
      this.advance();
      const right = this.parseAndCondition();
      left = { type: "or", left, right };
    }
    return left;
  }

  private parseAndCondition(): ConditionNode {
    let left = this.parseNotCondition();
    while (this.peek().type === TokenType.AND) {
      this.advance();
      const right = this.parseNotCondition();
      left = { type: "and", left, right };
    }
    return left;
  }

  private parseNotCondition(): ConditionNode {
    if (this.peek().type === TokenType.NOT) {
      this.advance();
      const operand = this.parseNotCondition();
      return { type: "not", operand };
    }
    return this.parseComparisonCondition();
  }

  private parseComparisonCondition(): ConditionNode {
    if (this.peek().type === TokenType.LPAREN) {
      this.advance();
      const cond = this.parseOrCondition();
      this.expect(TokenType.RPAREN);
      return cond;
    }

    const left = this.parseValueExpr();
    const opToken = this.peek();
    let op: string;
    if (opToken.type === TokenType.EQ) { op = "="; this.advance(); }
    else if (opToken.type === TokenType.NEQ) { op = "<>"; this.advance(); }
    else if (opToken.type === TokenType.LT) { op = "<"; this.advance(); }
    else if (opToken.type === TokenType.GT) { op = ">"; this.advance(); }
    else if (opToken.type === TokenType.LTE) { op = "<="; this.advance(); }
    else if (opToken.type === TokenType.GTE) { op = ">="; this.advance(); }
    else {
      throw new RAError(`Expected comparison operator at position ${opToken.pos}, got '${opToken.value}'`);
    }
    const right = this.parseValueExpr();
    return { type: "comparison", left, op, right };
  }

  private parseValueExpr(): ValueExpr {
    if (this.peek().type === TokenType.STRING) {
      const token = this.advance();
      return { type: "string", value: token.value };
    }
    if (this.peek().type === TokenType.NUMBER) {
      const token = this.advance();
      return { type: "number", value: token.value };
    }
    if (this.peek().type === TokenType.IDENTIFIER) {
      const nameToken = this.advance();
      const name = nameToken.value;

      // Function call: NAME(args), with the parenthesis directly after the name.
      // `σ a = b (R)` (space or line break before the parenthesis) is a
      // condition followed by its operand, as in lecture notation.
      const next = this.peek();
      const adjacent = next.pos === nameToken.pos + name.length;
      if (next.type === TokenType.LPAREN && adjacent && !this.noFunctionCalls) {
        this.advance();
        const args: ValueExpr[] = [];
        if (this.peek().type !== TokenType.RPAREN) {
          args.push(this.parseValueExpr());
          while (this.match(TokenType.COMMA)) {
            args.push(this.parseValueExpr());
          }
        }
        this.expect(TokenType.RPAREN);
        return { type: "functionCall", name, args };
      }

      // Check for table.column
      if (this.peek().type === TokenType.DOT) {
        this.advance();
        const col = this.expect(TokenType.IDENTIFIER).value;
        return { type: "columnRef", ref: { table: name, column: col } };
      }
      return { type: "columnRef", ref: { column: name } };
    }
    throw new RAError(`Expected value expression at position ${this.peek().pos}, got '${this.peek().value}'`);
  }

  // ─── Column list parsing ────────────────────────────────────

  private parseColumnList(): ColumnRef[] {
    const columns: ColumnRef[] = [];
    columns.push(this.parseColumnRef());
    while (this.match(TokenType.COMMA)) {
      columns.push(this.parseColumnRef());
    }
    return columns;
  }

  private parseColumnRef(): ColumnRef {
    const name = this.expect(TokenType.IDENTIFIER).value;
    if (this.peek().type === TokenType.DOT) {
      this.advance();
      const col = this.expect(TokenType.IDENTIFIER).value;
      return { table: name, column: col };
    }
    return { column: name };
  }

  // ─── Rename mappings ───────────────────────────────────────

  private parseRenameMappings(): RenameMapping[] {
    const mappings: RenameMapping[] = [];
    mappings.push(this.parseRenameMapping());
    while (this.match(TokenType.COMMA)) {
      mappings.push(this.parseRenameMapping());
    }
    return mappings;
  }

  private parseRenameMapping(): RenameMapping {
    const from = this.expect(TokenType.IDENTIFIER).value;
    this.expect(TokenType.ARROW);
    const to = this.expect(TokenType.IDENTIFIER).value;
    return { from, to };
  }

  // ─── Group/aggregate spec ──────────────────────────────────
  // Format: γ[groupCol1, groupCol2; COUNT(col) AS alias, SUM(col2)]
  // The semicolon separates group-by columns from aggregates

  private parseGroupSpec(): { groupBy: ColumnRef[]; aggregates: AggregateExpr[] } {
    const groupBy: ColumnRef[] = [];
    const aggregates: AggregateExpr[] = [];

    // Parse group-by columns (before semicolon)
    if (this.peek().type === TokenType.IDENTIFIER) {
      // Check if this is a group-by column or an aggregate function
      const saved = this.pos;
      const name = this.advance().value;
      if (this.peek().type === TokenType.LPAREN) {
        // It's an aggregate function, backtrack
        this.pos = saved;
      } else if (this.peek().type === TokenType.DOT) {
        // It's a table.column group-by
        this.pos = saved;
        groupBy.push(this.parseColumnRef());
        while (this.peek().type === TokenType.COMMA) {
          this.advance();
          // Check if next item is aggregate or column
          const saved2 = this.pos;
          this.expect(TokenType.IDENTIFIER);
          if (this.peek().type === TokenType.LPAREN) {
            this.pos = saved2;
            break;
          }
          this.pos = saved2;
          groupBy.push(this.parseColumnRef());
        }
      } else if (this.peek().type === TokenType.SEMICOLON) {
        // Single group-by column followed by semicolon
        groupBy.push({ column: name });
        this.advance(); // consume semicolon
      } else if (this.peek().type === TokenType.COMMA) {
        groupBy.push({ column: name });
        while (this.peek().type === TokenType.COMMA) {
          this.advance();
          if (this.peek().type === TokenType.IDENTIFIER) {
            const saved3 = this.pos;
            const nextName = this.advance().value;
            if (this.peek().type === TokenType.LPAREN) {
              this.pos = saved3;
              break;
            }
            if (this.peek().type === TokenType.SEMICOLON) {
              groupBy.push({ column: nextName });
              this.advance();
              break;
            }
            this.pos = saved3;
            groupBy.push(this.parseColumnRef());
          }
        }
      } else {
        groupBy.push({ column: name });
      }
    }

    // Handle semicolon separator if not yet consumed
    if (this.peek().type === TokenType.SEMICOLON) {
      this.advance();
    }

    if (this.peek().type === TokenType.IDENTIFIER) aggregates.push(...this.parseAggregates());
    return { groupBy, aggregates };
  }

  /** aggregate { "," aggregate }, where aggregate = NAME(column | *) [AS alias] */
  private parseAggregates(): AggregateExpr[] {
    const aggregates: AggregateExpr[] = [];
    do {
      const funcName = this.expect(TokenType.IDENTIFIER).value.toUpperCase();
      this.expect(TokenType.LPAREN);
      const col: ColumnRef = this.match(TokenType.STAR) ? { column: "*" } : this.parseColumnRef();
      this.expect(TokenType.RPAREN);
      let alias: string | undefined;
      // Check for AS alias
      if (this.peek().type === TokenType.IDENTIFIER && this.peek().value.toUpperCase() === "AS") {
        this.advance();
        alias = this.expect(TokenType.IDENTIFIER).value;
      }
      aggregates.push({ func: funcName, column: col, alias });
    } while (this.match(TokenType.COMMA));
    return aggregates;
  }

  /** The aggregates after `cols γ`, bracketed or plain */
  private parseSubscriptAggregates(): AggregateExpr[] {
    if (this.match(TokenType.LBRACKET)) {
      const aggregates = this.parseAggregates();
      this.expect(TokenType.RBRACKET);
      return aggregates;
    }
    return this.parseAggregates();
  }

  // ─── Sort columns ──────────────────────────────────────────
  // Format: τ[col1, col2 DESC]

  private parseSortColumns(): SortColumn[] {
    const columns: SortColumn[] = [];
    const col = this.parseColumnRef();
    let desc = false;
    if (this.peek().type === TokenType.IDENTIFIER && this.peek().value.toUpperCase() === "DESC") {
      this.advance();
      desc = true;
    } else if (this.peek().type === TokenType.IDENTIFIER && this.peek().value.toUpperCase() === "ASC") {
      this.advance();
    }
    columns.push({ column: col, desc });

    while (this.match(TokenType.COMMA)) {
      const c = this.parseColumnRef();
      let d = false;
      if (this.peek().type === TokenType.IDENTIFIER && this.peek().value.toUpperCase() === "DESC") {
        this.advance();
        d = true;
      } else if (this.peek().type === TokenType.IDENTIFIER && this.peek().value.toUpperCase() === "ASC") {
        this.advance();
      }
      columns.push({ column: c, desc: d });
    }

    return columns;
  }
}

// ─── SQL Code Generator ─────────────────────────────────────────────────────

function conditionToSQL(cond: ConditionNode): string {
  switch (cond.type) {
    case "comparison":
      return `${valueExprToSQL(cond.left)} ${cond.op} ${valueExprToSQL(cond.right)}`;
    case "and":
      return `(${conditionToSQL(cond.left)} AND ${conditionToSQL(cond.right)})`;
    case "or":
      return `(${conditionToSQL(cond.left)} OR ${conditionToSQL(cond.right)})`;
    case "not":
      return `NOT (${conditionToSQL(cond.operand)})`;
  }
}

function valueExprToSQL(expr: ValueExpr): string {
  switch (expr.type) {
    case "columnRef":
      return columnRefToSQL(expr.ref);
    case "string":
      return `'${expr.value.replace(/'/g, "''")}'`;
    case "number":
      return expr.value;
    case "functionCall":
      return `${expr.name}(${expr.args.map(valueExprToSQL).join(", ")})`;
  }
}

function columnRefToSQL(ref: ColumnRef): string {
  if (ref.table) {
    return `${ref.table}.${ref.column}`;
  }
  return ref.column;
}

let subqueryCounter = 0;

/**
 * State shared while generating SQL for one program: the database used to
 * look up column names, and the assignments (CTEs) defined so far. Assigned
 * variables only exist inside the WITH clause, so column lookups must see it.
 */
interface SQLContext {
  db?: DatabaseEngine;
  /** `name AS (sql)` definitions emitted so far, in order */
  ctes: string[];
  /** Lower-cased names of the CTEs in `ctes` */
  cteNames: Set<string>;
}

function newContext(db?: DatabaseEngine): SQLContext {
  return { db, ctes: [], cteNames: new Set() };
}

/**
 * Return a SQL alias for a node: the table name for bare tables, the new name
 * for a relation rename (ρ P (R)), otherwise _raN
 */
function aliasFor(node: RANode): string {
  if (node.type === "table") return node.name;
  if (node.type === "rename" && node.relationName) return node.relationName;
  return `_ra${subqueryCounter++}`;
}

/**
 * Aliases for the two sides of a join. A self-join (R ⋈ R) would otherwise
 * use the same alias twice, which PostgreSQL rejects.
 */
function joinAliases(left: RANode, right: RANode): [string, string] {
  const l = aliasFor(left);
  const r = aliasFor(right);
  return l.toLowerCase() === r.toLowerCase() ? [l, `_ra${subqueryCounter++}`] : [l, r];
}

/**
 * `(sql)` for use in a FROM clause, keeping a relation rename's name visible
 * to the enclosing operator (so σ P.age > 20 (ρ P (Person)) works).
 */
function fromSource(node: RANode, sql: string): string {
  return node.type === "rename" && node.relationName ? `${paren(sql)} AS ${node.relationName}` : paren(sql);
}

/**
 * A FROM-clause source: a bare table/variable name as is, anything else as a
 * parenthesised subquery. PostgreSQL rejects a parenthesised bare name
 * (`FROM (Person)`), SQLite accepts both.
 */
function paren(sql: string): string {
  return isBareName(sql.trim()) ? sql.trim() : `(${sql})`;
}

/**
 * Resolve the column names produced by a SQL expression using the database.
 * Uses db.getColumnNames() which handles both SQLite and PostgreSQL internally.
 */
async function resolveColumns(sql: string, ctx: SQLContext): Promise<string[]> {
  const db = ctx.db;
  if (!db) return [];
  let probe = sql;
  if (ctx.ctes.length > 0) {
    const trimmed = sql.trim();
    const bare = isBareName(trimmed);
    // A bare name that is a real table can still use the fast catalog lookup;
    // anything that may reference an assigned variable is probed inside the WITH clause.
    if (!bare || ctx.cteNames.has(trimmed.toLowerCase())) {
      const select = bare ? `SELECT * FROM ${trimmed}` : sql;
      probe = `WITH ${ctx.ctes.join(", ")} ${select}`;
    }
  }
  try {
    return await db.getColumnNames(probe);
  } catch (e) {
    const msg = (e as Error).message || String(e);
    if (/no such table/i.test(msg)) {
      const match = msg.match(/no such table:\s*(\S+)/i);
      throw new RAError(match ? `Table '${match[1]}' does not exist` : msg);
    }
    if (/does not exist/i.test(msg) || /not found/i.test(msg)) {
      throw new RAError(msg);
    }
    throw new RAError(msg);
  }
}
/** Ensure a node produces a full SELECT statement (needed for UNION/INTERSECT/EXCEPT) */
async function asSelect(node: RANode, ctx: SQLContext): Promise<string> {
  const sql = await nodeToSQL(node, ctx);
  // Bare table names need wrapping; anything starting with SELECT is already a query
  return sql.trimStart().toUpperCase().startsWith("SELECT") ? sql : `SELECT * FROM ${sql}`;
}

/**
 * An operand of ∪/∩/−. A nested set operation is wrapped in a subquery:
 * SQL would otherwise regroup it (A − (B ∪ C) as A EXCEPT B UNION C, which
 * means (A − B) ∪ C), and PostgreSQL also binds INTERSECT tighter than UNION.
 */
async function setOperand(node: RANode, ctx: SQLContext): Promise<string> {
  const sql = await asSelect(node, ctx);
  // ORDER BY (τ) is not allowed inside a compound SELECT either
  const needsWrap = node.type === "union" || node.type === "intersect" || node.type === "difference" || node.type === "sort";
  return needsWrap ? `SELECT * FROM (${sql}) AS _ra${subqueryCounter++}` : sql;
}

/**
 * Build a WHERE clause correlating two aliases on their common columns.
 * Returns empty string if no db or no common columns found.
 */
async function buildCorrelation(leftSQL: string, rightSQL: string, lAlias: string, rAlias: string, ctx: SQLContext): Promise<string> {
  if (!ctx.db) return "";
  // Errors propagate: without the columns, the semi-join would silently
  // degrade to an uncorrelated EXISTS and return wrong rows.
  const leftCols = await resolveColumns(leftSQL, ctx);
  const rightCols = await resolveColumns(rightSQL, ctx);
  const common = commonColumns(leftCols, rightCols);
  if (common.length === 0) return "";
  return " WHERE " + common.map(c => `${lAlias}.${c} = ${rAlias}.${c}`).join(" AND ");
}

/** Columns of `left` that `right` also has; SQL names compare case-insensitively */
function commonColumns(left: string[], right: string[]): string[] {
  const names = new Set(right.map(c => c.toLowerCase()));
  return left.filter(c => names.has(c.toLowerCase()));
}

async function nodeToSQL(node: RANode, ctx: SQLContext): Promise<string> {
  switch (node.type) {
    case "table":
      return node.name;

    case "selection":
      return `SELECT * FROM ${fromSource(node.relation, await nodeToSQL(node.relation, ctx))} WHERE ${conditionToSQL(node.condition)}`;

    case "projection":
      // Projection (π) follows relational-algebra set semantics: it eliminates duplicate
      // tuples. Without DISTINCT, dropping non-key columns would leave SQL bag-duplicates
      // that don't exist in RA. δ remains available as an explicit (now usually redundant)
      // duplicate-elimination operator.
      return `SELECT DISTINCT ${node.columns.map(columnRefToSQL).join(", ")} FROM ${fromSource(node.relation, await nodeToSQL(node.relation, ctx))}`;

    case "rename": {
      const inner = await nodeToSQL(node.relation, ctx);
      if (node.relationName) {
        // ρ P (R): alias the relation; ρ P(a, b) (R): also rename every column positionally
        if (!node.columnNames) {
          return `SELECT * FROM ${paren(inner)} AS ${node.relationName}`;
        }
        if (!ctx.db) {
          return `SELECT * FROM ${paren(inner)} AS ${node.relationName}(${node.columnNames.join(", ")})`;
        }
        const cols = await resolveColumns(inner, ctx);
        if (cols.length !== node.columnNames.length) {
          throw new RAError(
            `Rename (ρ) ${node.relationName}(${node.columnNames.join(", ")}) gives ${node.columnNames.length} column name(s), ` +
            `but the relation has ${cols.length} column(s): [${cols.join(", ")}].`
          );
        }
        const select = cols.map((c, k) => `${node.relationName}.${c} AS ${node.columnNames![k]}`).join(", ");
        return `SELECT ${select} FROM ${paren(inner)} AS ${node.relationName}`;
      }
      // Rename columns. Every other column is kept, as in relational algebra.
      if (ctx.db) {
        const cols = await resolveColumns(inner, ctx);
        const lower = cols.map(c => c.toLowerCase());
        for (const m of node.mappings) {
          if (!lower.includes(m.from.toLowerCase())) {
            throw new RAError(`Rename (ρ): column '${m.from}' does not exist. Available columns: [${cols.join(", ")}].`);
          }
        }
        const select = cols.map(c => {
          const m = node.mappings.find(mm => mm.from.toLowerCase() === c.toLowerCase());
          return m ? `${c} AS ${m.to}` : c;
        }).join(", ");
        return `SELECT ${select} FROM ${paren(inner)}`;
      }
      const colMappings = node.mappings.map(m => `${m.from} AS ${m.to}`).join(", ");
      return `SELECT ${colMappings} FROM ${paren(inner)}`;
    }

    case "group": {
      const inner = await nodeToSQL(node.relation, ctx);
      const groupCols = node.groupBy.map(columnRefToSQL);
      const aggExprs = node.aggregates.map(a => {
        const expr = `${a.func}(${columnRefToSQL(a.column)})`;
        return a.alias ? `${expr} AS ${a.alias}` : expr;
      });
      const selectParts = [...groupCols, ...aggExprs].join(", ");
      const groupByClause = groupCols.length > 0 ? ` GROUP BY ${groupCols.join(", ")}` : "";
      return `SELECT ${selectParts} FROM ${fromSource(node.relation, inner)}${groupByClause}`;
    }

    case "sort": {
      const inner = await nodeToSQL(node.relation, ctx);
      const orderParts = node.columns.map(c =>
        `${columnRefToSQL(c.column)}${c.desc ? " DESC" : ""}`
      ).join(", ");
      return `SELECT * FROM ${fromSource(node.relation, inner)} ORDER BY ${orderParts}`;
    }

    case "distinct":
      return `SELECT DISTINCT * FROM ${fromSource(node.relation, await nodeToSQL(node.relation, ctx))}`;

    case "crossProduct": {
      const [la, ra] = joinAliases(node.left, node.right);
      return `SELECT * FROM ${paren(await nodeToSQL(node.left, ctx))} AS ${la} CROSS JOIN ${paren(await nodeToSQL(node.right, ctx))} AS ${ra}`;
    }

    case "naturalJoin": {
      const leftSQL = await nodeToSQL(node.left, ctx);
      const rightSQL = await nodeToSQL(node.right, ctx);
      if (ctx.db) {
        const leftCols = await resolveColumns(leftSQL, ctx);
        const rightCols = await resolveColumns(rightSQL, ctx);
        if (leftCols.length > 0 && rightCols.length > 0) {
          const common = leftCols.filter(c => rightCols.includes(c));
          if (common.length === 0) {
            throw new RAError(
              "Natural join has no common columns between the two relations. " +
              "Left columns: [" + leftCols.join(", ") + "], Right columns: [" + rightCols.join(", ") + "]. " +
              "Use a cross product (×) if a cartesian product is intended, or a theta join (⋈[condition]) to specify the join condition."
            );
          }
        }
      }
      const [la, ra] = joinAliases(node.left, node.right);
      return `SELECT * FROM ${paren(leftSQL)} AS ${la} NATURAL JOIN ${paren(rightSQL)} AS ${ra}`;
    }

    case "thetaJoin": {
      const [la, ra] = joinAliases(node.left, node.right);
      return `SELECT * FROM ${paren(await nodeToSQL(node.left, ctx))} AS ${la} JOIN ${paren(await nodeToSQL(node.right, ctx))} AS ${ra} ON ${conditionToSQL(node.condition)}`;
    }

    case "leftJoin": {
      const [la, ra] = joinAliases(node.left, node.right);
      return `SELECT * FROM ${paren(await nodeToSQL(node.left, ctx))} AS ${la} LEFT JOIN ${paren(await nodeToSQL(node.right, ctx))} AS ${ra} ON ${conditionToSQL(node.condition)}`;
    }

    case "rightJoin": {
      const [la, ra] = joinAliases(node.left, node.right);
      return `SELECT * FROM ${paren(await nodeToSQL(node.left, ctx))} AS ${la} RIGHT JOIN ${paren(await nodeToSQL(node.right, ctx))} AS ${ra} ON ${conditionToSQL(node.condition)}`;
    }

    case "fullJoin": {
      const [la, ra] = joinAliases(node.left, node.right);
      return `SELECT * FROM ${paren(await nodeToSQL(node.left, ctx))} AS ${la} FULL OUTER JOIN ${paren(await nodeToSQL(node.right, ctx))} AS ${ra} ON ${conditionToSQL(node.condition)}`;
    }

    case "leftSemiJoin": {
      const lAlias = `_ra${subqueryCounter++}`;
      const rAlias = `_ra${subqueryCounter++}`;
      const leftSQL = await nodeToSQL(node.left, ctx);
      const rightSQL = await nodeToSQL(node.right, ctx);
      const corr = await buildCorrelation(leftSQL, rightSQL, lAlias, rAlias, ctx);
      return `SELECT ${lAlias}.* FROM ${paren(leftSQL)} AS ${lAlias} WHERE EXISTS (SELECT 1 FROM ${paren(rightSQL)} AS ${rAlias}${corr})`;
    }

    case "rightSemiJoin": {
      const lAlias = `_ra${subqueryCounter++}`;
      const rAlias = `_ra${subqueryCounter++}`;
      const leftSQL = await nodeToSQL(node.left, ctx);
      const rightSQL = await nodeToSQL(node.right, ctx);
      // Outer relation is right; EXISTS checks left — correlate right (outer) with left (inner)
      const corr = await buildCorrelation(rightSQL, leftSQL, rAlias, lAlias, ctx);
      return `SELECT ${rAlias}.* FROM ${paren(rightSQL)} AS ${rAlias} WHERE EXISTS (SELECT 1 FROM ${paren(leftSQL)} AS ${lAlias}${corr})`;
    }

    case "antiJoin": {
      const lAlias = `_ra${subqueryCounter++}`;
      const rAlias = `_ra${subqueryCounter++}`;
      const leftSQL = await nodeToSQL(node.left, ctx);
      const rightSQL = await nodeToSQL(node.right, ctx);
      const corr = await buildCorrelation(leftSQL, rightSQL, lAlias, rAlias, ctx);
      return `SELECT ${lAlias}.* FROM ${paren(leftSQL)} AS ${lAlias} WHERE NOT EXISTS (SELECT 1 FROM ${paren(rightSQL)} AS ${rAlias}${corr})`;
    }

    case "union":
    case "intersect":
    case "difference": {
      const leftSQL = await setOperand(node.left, ctx);
      let rightSQL = await setOperand(node.right, ctx);
      if (ctx.db) {
        const leftCols = await resolveColumns(leftSQL, ctx);
        const rightCols = await resolveColumns(rightSQL, ctx);
        if (leftCols.length > 0 && rightCols.length > 0 && leftCols.length !== rightCols.length) {
          const opName = node.type === "union" ? "Union (∪)" : node.type === "intersect" ? "Intersect (∩)" : "Difference (−)";
          throw new RAError(
            `${opName} requires both sides to have the same number of columns. ` +
            `Left has ${leftCols.length} column(s): [${leftCols.join(", ")}], ` +
            `right has ${rightCols.length} column(s): [${rightCols.join(", ")}].`
          );
        }
        // Relational algebra matches columns by name, SQL by position: when both
        // sides have the same columns in a different order, align the right side.
        const rightByName = new Map(rightCols.map(c => [c.toLowerCase(), c]));
        const sameNames = leftCols.length === rightCols.length && leftCols.every(c => rightByName.has(c.toLowerCase()));
        if (sameNames && leftCols.some((c, k) => c.toLowerCase() !== rightCols[k].toLowerCase())) {
          const aligned = leftCols.map(c => rightByName.get(c.toLowerCase())).join(", ");
          rightSQL = `SELECT ${aligned} FROM (${rightSQL}) AS _ra${subqueryCounter++}`;
        }
      }
      const sqlOp = node.type === "union" ? "UNION" : node.type === "intersect" ? "INTERSECT" : "EXCEPT";
      return `${leftSQL} ${sqlOp} ${rightSQL}`;
    }

    case "division": {
      const lAlias = `_ra${subqueryCounter++}`;
      const rAlias = `_ra${subqueryCounter++}`;
      const innerAlias = `_ra${subqueryCounter++}`;
      const leftSQL = await nodeToSQL(node.left, ctx);
      const rightSQL = await nodeToSQL(node.right, ctx);

      if (ctx.db) {
        try {
          const leftCols = await resolveColumns(leftSQL, ctx);
          const rightCols = await resolveColumns(rightSQL, ctx);
          const shared = new Set(commonColumns(leftCols, rightCols).map(c => c.toLowerCase()));
          const aOnlyCols = leftCols.filter(c => !shared.has(c.toLowerCase()));
          const bCols = rightCols;

          if (aOnlyCols.length === 0) {
            throw new RAError(
              "Division requires the dividend to have columns not present in the divisor. " +
              `Left columns: [${leftCols.join(", ")}], Right columns: [${rightCols.join(", ")}].`
            );
          }

          const aOnlyMatch = aOnlyCols.map(c => `${innerAlias}.${c} = ${lAlias}.${c}`).join(" AND ");
          const bMatch = bCols.map(c => `${innerAlias}.${c} = ${rAlias}.${c}`).join(" AND ");

          const selectCols = aOnlyCols.map(c => `${lAlias}.${c}`).join(", ");
          return `SELECT DISTINCT ${selectCols} FROM ${paren(leftSQL)} AS ${lAlias} WHERE NOT EXISTS (SELECT 1 FROM ${paren(rightSQL)} AS ${rAlias} WHERE NOT EXISTS (SELECT 1 FROM ${paren(leftSQL)} AS ${innerAlias} WHERE ${aOnlyMatch} AND ${bMatch}))`;
        } catch (e) {
          if (e instanceof RAError) throw e;
          // Fall through to no-db version
        }
      }

      // Without db: best-effort uncorrelated version
      return `SELECT * FROM (SELECT DISTINCT * FROM ${paren(leftSQL)} AS ${lAlias}) AS ${innerAlias} WHERE NOT EXISTS (SELECT * FROM ${paren(rightSQL)} AS ${rAlias} WHERE NOT EXISTS (SELECT * FROM ${paren(leftSQL)} AS _ra${subqueryCounter++}))`;
    }
  }
}

/**
 * Rewrite table references in an AST node using a name mapping.
 * Used to handle variable reassignment (A <- ...; A <- ...) by pointing
 * references to the correct versioned CTE name.
 */
function rewriteTableRefs(node: RANode, nameMap: Record<string, string>): RANode {
  switch (node.type) {
    case "table":
      return nameMap[node.name] ? { type: "table", name: nameMap[node.name] } : node;
    case "selection":
      return { ...node, relation: rewriteTableRefs(node.relation, nameMap) };
    case "projection":
      return { ...node, relation: rewriteTableRefs(node.relation, nameMap) };
    case "rename":
      return { ...node, relation: rewriteTableRefs(node.relation, nameMap) };
    case "group":
      return { ...node, relation: rewriteTableRefs(node.relation, nameMap) };
    case "sort":
      return { ...node, relation: rewriteTableRefs(node.relation, nameMap) };
    case "distinct":
      return { ...node, relation: rewriteTableRefs(node.relation, nameMap) };
    case "crossProduct":
    case "naturalJoin":
    case "union":
    case "intersect":
    case "difference":
    case "division":
    case "leftSemiJoin":
    case "rightSemiJoin":
    case "antiJoin":
      return { ...node, left: rewriteTableRefs(node.left, nameMap), right: rewriteTableRefs(node.right, nameMap) };
    case "thetaJoin":
    case "leftJoin":
    case "rightJoin":
    case "fullJoin":
      return { ...node, left: rewriteTableRefs(node.left, nameMap), right: rewriteTableRefs(node.right, nameMap) };
    default:
      return node;
  }
}

async function programToSQL(program: RAProgram, db?: DatabaseEngine): Promise<string> {
  const ctx = newContext(db);
  if (program.assignments.length === 0) {
    const sql = await nodeToSQL(program.result, ctx);
    // A bare relation name (just "Person") must still be a runnable query
    return isBareName(sql) ? `SELECT * FROM ${sql}` : sql;
  }

  // Use CTEs (WITH clauses) for assignments.
  // Handle reassignment (A <- ..., A <- ...) by versioning CTE names
  // and rewriting references in subsequent expressions.
  const ctes = ctx.ctes;
  // Maps variable name -> current CTE name (may be versioned like A_v2)
  const nameMap: Record<string, string> = {};
  // Track how many times each name has been assigned
  const assignCount: Record<string, number> = {};

  for (const a of program.assignments) {
    if (a.expr.type === "table" && a.expr.name === a.name && !nameMap[a.name] && !a.columns) {
      // Self-referential assignment (A <- A) where A is a real table — skip, it's a no-op
      continue;
    }

    // Rewrite the expression: replace table references with their current CTE aliases
    const rewrittenExpr = rewriteTableRefs(a.expr, nameMap);
    const sql = await nodeToSQL(rewrittenExpr, ctx);
    const wrappedSQL = isBareName(sql) ? `SELECT * FROM ${sql}` : sql;

    // Determine the CTE name for this assignment
    assignCount[a.name] = (assignCount[a.name] || 0) + 1;
    const cteName = assignCount[a.name] > 1 ? `${a.name}_v${assignCount[a.name]}` : a.name;
    nameMap[a.name] = cteName;

    if (a.columns && ctx.db) {
      const cols = await resolveColumns(wrappedSQL, ctx);
      if (cols.length !== a.columns.length) {
        throw new RAError(
          `${a.name}(${a.columns.join(", ")}) ← … gives ${a.columns.length} column name(s), ` +
          `but the relation has ${cols.length} column(s): [${cols.join(", ")}].`
        );
      }
    }
    const header = a.columns ? `${cteName}(${a.columns.join(", ")})` : cteName;
    ctes.push(`${header} AS (${wrappedSQL})`);
    ctx.cteNames.add(cteName.toLowerCase());
  }

  // Rewrite the result expression with final name mappings
  const rewrittenResult = rewriteTableRefs(program.result, nameMap);
  const resultSQL = await nodeToSQL(rewrittenResult, ctx);
  const wrappedResult = isBareName(resultSQL) ? `SELECT * FROM ${resultSQL}` : resultSQL;

  if (ctes.length === 0) {
    return wrappedResult;
  }
  return `WITH ${ctes.join(", ")} ${wrappedResult}`;
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Parse a relational algebra expression and transpile it to SQL.
 *
 * Supported syntax:
 *
 * Subscripts may be written in lecture notation (`σ age > 20 (R)`,
 * `R ⋈ R.id = S.id S`) or delimited with brackets (`σ[age > 20](R)`).
 * Line breaks are plain whitespace; statements end at `;` or where a new
 * assignment (`A ← …`) begins.
 *
 * **Unary operators** (prefix, with condition/columns as a subscript):
 * - `σ[condition](R)` or `sigma[condition](R)` — Selection (WHERE)
 * - `π[col1, col2](R)` or `pi[col1, col2](R)` — Projection (SELECT)
 * - `ρ[old→new](R)` or `rho[old->new](R)` — Rename columns
 * - `ρ S (R)` / `ρ S(a, b) (R)` — Rename the relation (and all its columns)
 * - `γ[groupCol; COUNT(col) AS alias](R)` or `gamma[...]` — Grouping/Aggregation
 * - `τ[col DESC](R)` or `tau[col](R)` — Sorting (ORDER BY)
 * - `δ(R)` or `delta(R)` — Duplicate elimination (DISTINCT)
 *
 * **Binary operators** (infix):
 * - `R × S` or `R cross S` — Cross product
 * - `R ⋈ S` or `R natjoin S` — Natural join
 * - `R ⋈[cond] S` or `R join[cond] S` — Theta join
 * - `R ⟕[cond] S` or `R leftjoin[cond] S` — Left outer join
 * - `R ⟖[cond] S` or `R rightjoin[cond] S` — Right outer join
 * - `R ⟗[cond] S` or `R fulljoin[cond] S` — Full outer join
 * - `R ⋉ S` or `R leftsemijoin S` — Left semi-join
 * - `R ⋊ S` or `R rightsemijoin S` — Right semi-join
 * - `R ▷ S` or `R antijoin S` — Anti-join
 * - `R ∪ S` or `R union S` — Union
 * - `R ∩ S` or `R intersect S` — Intersection
 * - `R − S` or `R minus S` — Set difference
 * - `R ÷ S` or `R divide S` — Division
 *
 * **Conditions** support: `=`, `<>`, `!=`, `<`, `>`, `<=`, `>=`, `AND`, `OR`, `NOT`
 *
 * @param input The relational algebra expression
 * @param db Optional database handle for validating natural joins (checks for common columns)
 * @returns The equivalent SQL query string
 * @throws RAError if the expression cannot be parsed or a natural join has no common columns
 */
/** The legacy parser, for the differential tests of the verified core */
export function parseRALegacy(input: string): unknown {
  return new Parser(tokenize(input)).parse();
}

/** The legacy tokenizer, for the differential tests of the verified core */
export function tokenizeRA(input: string): { type: string; value: string; pos: number }[] {
  return tokenize(input);
}

export async function raToSQL(input: string, db?: DatabaseEngine): Promise<string> {
  subqueryCounter = 0;
  const tokens = tokenize(input);
  const parser = new Parser(tokens);
  const program = parser.parse();
  return await programToSQL(program, db);
}

// Re-export for potential future use (e.g., AST visualization)
export type { RANode, ConditionNode, ColumnRef };
