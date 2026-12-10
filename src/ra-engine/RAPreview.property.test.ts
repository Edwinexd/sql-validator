/**
 * Property tests for the preview (screen and PNG export) and the editor
 * highlighter, on generated expressions in every notation and layout:
 * - no subscript delimiter ([ ] { } _) is ever visible in the preview;
 * - implicit (lecture) subscripts render exactly like bracketed ones;
 * - the preview keeps every name and literal, in order;
 * - the highlighter never changes the text;
 * - neither crashes on malformed input.
 */
import { describe, expect, it } from "vitest";
import { renderRAPreview } from "./RAPreview";
import { highlightRA } from "./raHighlight";
import { BINARY_KEYWORDS, UNARY_KEYWORDS, normalizeRA } from "./raShared";
import { ExprGen, Rand, STYLES, printExpr, extractAssignments, joinStatements, type Node, type Style } from "./raTestGen";

const SPACES = [" ", "  ", "\t", " ", " \t "];
const LAYOUT = [...SPACES, "\n", " \n  ", "\n\t"];

function expressions(seed: number, count: number, maxDepth = 4): Node[] {
  const gen = new ExprGen(new Rand(seed));
  return Array.from({ length: count }, (_, i) => gen.expr(1 + (i % maxDepth)).node);
}

function decode(html: string): string {
  return html.replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
}

/** Visible text of preview HTML */
function visibleText(html: string): string {
  return decode(html.replace(/<br\/>/g, "\n"));
}

/** Text of each subscript, whitespace collapsed */
function subscripts(html: string): string[] {
  return [...html.matchAll(/<sub[^>]*>([\s\S]*?)<\/sub>/g)].map(m => decode(m[1]).replace(/\s+/g, " ").trim());
}

/** Names, numbers and string literals in order, without RA operator keywords */
function words(text: string): string[] {
  return (normalizeRA(text).match(/'[^']*'|[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F][\w\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]*|\d+/g) ?? [])
    .map(w => w.replace(/_+$/, ""))
    .filter(w => !UNARY_KEYWORDS.has(w.toLowerCase()) && !BINARY_KEYWORDS.has(w.toLowerCase()));
}

/** Program text: some subexpressions as assignments, statements on separate lines */
function program(node: Node, style: Style, rand: Rand, sep: () => string): string {
  const { assignments, result } = extractAssignments(node, rand, 0.3);
  const stmts = assignments.map(([name, expr]) => `${name} ← ${printExpr(expr, style, sep)}`);
  return joinStatements([...stmts, printExpr(result, style, sep)], rand.pick(["\n", ";\n", "; "]));
}

interface Case { style: Style; code: string; reference: string }

/** Every generated expression in every style, with random spacing */
function cases(seed: number, count: number, layout: string[]): Case[] {
  const rand = new Rand(seed);
  const out: Case[] = [];
  for (const node of expressions(seed + 1, count)) {
    for (const style of STYLES) {
      const sep = () => rand.pick(layout);
      out.push({ style, code: printExpr(node, style, sep), reference: printExpr(node, "bracket") });
    }
  }
  return out;
}

describe("preview of generated expressions", () => {
  const spaced = cases(11, 250, SPACES);
  const laidOut = cases(13, 200, LAYOUT);

  it("never shows a subscript delimiter, on screen or in the PNG export", () => {
    const failures: string[] = [];
    for (const { code } of [...spaced, ...laidOut]) {
      for (const forExport of [false, true]) {
        const text = visibleText(renderRAPreview(code, forExport));
        if (/[[\]{}_]/.test(text)) failures.push(`${JSON.stringify(code)}\n  shows ${JSON.stringify(text)}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it("renders lecture notation, keywords, LaTeX and pasted Word text exactly like brackets", () => {
    const failures: string[] = [];
    for (const { style, code, reference } of spaced) {
      const want = subscripts(renderRAPreview(reference));
      const got = subscripts(renderRAPreview(code));
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        failures.push(`${style}: ${JSON.stringify(code)}\n  got      ${JSON.stringify(got)}\n  expected ${JSON.stringify(want)}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it("renders the same subscripts when expressions are split over lines", () => {
    const failures: string[] = [];
    for (const { style, code, reference } of laidOut) {
      const want = subscripts(renderRAPreview(reference));
      const got = subscripts(renderRAPreview(code));
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        failures.push(`${style}: ${JSON.stringify(code)}\n  got      ${JSON.stringify(got)}\n  expected ${JSON.stringify(want)}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it("keeps every name, number and string, in order", () => {
    const failures: string[] = [];
    for (const { code } of [...spaced, ...laidOut]) {
      const got = words(visibleText(renderRAPreview(code)));
      const want = words(code);
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        failures.push(`${JSON.stringify(code)}\n  got      ${JSON.stringify(got)}\n  expected ${JSON.stringify(want)}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it("renders multi-statement programs like their bracketed form", () => {
    const rand = new Rand(17);
    const failures: string[] = [];
    for (const node of expressions(19, 200)) {
      const style = rand.pick(STYLES);
      const seed = rand.int(1_000_000);
      const code = program(node, style, new Rand(seed), () => rand.pick(SPACES));
      const reference = program(node, "bracket", new Rand(seed), () => " ");
      const want = subscripts(renderRAPreview(reference));
      const got = subscripts(renderRAPreview(code));
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        failures.push(`${style}: ${JSON.stringify(code)}\n  got      ${JSON.stringify(got)}\n  expected ${JSON.stringify(want)}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });
});

describe("editor highlighter on generated expressions", () => {
  it("shows exactly the typed text for every notation and layout", () => {
    const failures: string[] = [];
    for (const { code } of cases(23, 200, LAYOUT)) {
      for (const dark of [false, true]) {
        const text = decode(highlightRA(code, dark));
        if (text !== code) failures.push(JSON.stringify(code));
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });
});

describe("preview and highlighter on malformed input", () => {
  const ALPHABET = [
    "σ", "π", "ρ", "γ", "τ", "δ", "Σ", "Π", "×", "⋈", "⨝", "∪", "∩", "−", "∖", "÷", "⋉", "⋊", "▷", "⟕", "←", "⟵", "→",
    "(", ")", "[", "]", "{", "}", "_", "_{", ",", ";", ".", "=", "<", ">", "!", "-", "--", "<-", "->", "|X|", "|",
    "'", "‘", "’", "“", " ", "\n", "\t", " ", "​", "a", "person", "pnr", "and", "or", "not",
    "1", "20", "AS", "COUNT(", "sigma", "sigma_", "join", "union", "&", "<b>", "\"",
  ];

  it("never crashes, keeps tags balanced, and the highlighter keeps the text", () => {
    const rand = new Rand(29);
    const failures: string[] = [];
    for (let n = 0; n < 4000; n++) {
      const code = Array.from({ length: 1 + rand.int(16) }, () => rand.pick(ALPHABET)).join("");
      try {
        for (const forExport of [false, true]) {
          const html = renderRAPreview(code, forExport);
          const opened = (html.match(/<sub[ >]/g) ?? []).length;
          const closed = (html.match(/<\/sub>/g) ?? []).length;
          if (opened !== closed) failures.push(`unbalanced <sub>: ${JSON.stringify(code)}`);
          if (/<(?!\/?(?:span|sub|br)\b)/.test(html)) failures.push(`unescaped markup: ${JSON.stringify(code)}`);
        }
        if (decode(highlightRA(code)) !== code) failures.push(`highlighter changed text: ${JSON.stringify(code)}`);
      } catch (e) {
        failures.push(`${JSON.stringify(code)}: ${(e as Error).message}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });
});
