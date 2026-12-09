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

import { useMemo } from "react";
import {
  UNARY_SYMBOLS, BINARY_SYMBOLS,
  LOGIC_KEYWORDS, UNARY_KEYWORD_SYMBOLS, BINARY_KEYWORD_SYMBOLS,
  IDENT_START, IDENT_CHAR,
  esc, skipWs, skipBlank, highlightSubContent, extractBracketContent,
  scanImplicitSubscript, hasComparison, normalizeRA, keywordLength,
} from "./raShared";

/**
 * Renders a relational algebra expression with proper formatting:
 * - Keyword operators replaced with Unicode symbols
 * - Bracket content rendered as subscripts using <sub> tags
 * - Assignment arrows rendered as ←
 *
 * Two modes:
 * - CSS classes (default): uses .ra-prev-* classes from App.css, supports dark: variants
 * - Inline styles (forExport=true): hardcoded light colors for PNG export on white background
 */

// Inline styles for export only (always light, white background)
const EXPORT_STYLES = {
  op: "color: #7c3aed; font-weight: bold;",
  logic: "color: #1d4ed8; font-weight: bold;",
  str: "color: #047857;",
  num: "color: #b45309;",
  comment: "color: #6b7280; font-style: italic;",
  assign: "color: #7c3aed; font-weight: bold;",
  sub: "font-size: 0.9em; color: #1f2937;",
  paren: "color: #9ca3af;",
};

type TagFn = (token: string, content: string) => string;
type SubFn = (content: string) => string;

function cssTag(token: string, content: string): string {
  return `<span class="ra-prev-${token}">${content}</span>`;
}

function cssSub(content: string): string {
  return `<sub class="ra-prev-sub">${content}</sub>`;
}

function makeExportTag(): TagFn {
  return (token: string, content: string) => {
    const style = EXPORT_STYLES[token as keyof typeof EXPORT_STYLES] || "";
    return style ? `<span style="${style}">${content}</span>` : content;
  };
}

function makeExportSub(): SubFn {
  return (content: string) => `<sub style="${EXPORT_STYLES.sub}">${content}</sub>`;
}

function makeSubWrap(tag: TagFn) {
  return (type: string, text: string) => tag(type, text);
}

function renderSubscriptHtml(content: string, tag: TagFn, sub: SubFn): string {
  return sub(highlightSubContent(content, makeSubWrap(tag)));
}

/** Join operators that take a condition (theta and outer joins) */
const CONDITION_JOINS = new Set(["⋈", "⟕", "⟖", "⟗"]);

/** Whether a bracketed subscript ([…], {…} or _{…}) starts at i */
function bracketAt(code: string, i: number): boolean {
  if (code[i] === "[" || code[i] === "{") return true;
  if (code[i] !== "_") return false;
  const j = skipWs(code, i + 1);
  return code[j] === "[" || code[j] === "{";
}

/** Consume a unary operator's subscript and return [newIndex, html] */
function consumeSubscript(code: string, i: number, tag: TagFn, sub: SubFn, op: string): [number, string] {
  // Bracketed: σ[…], σ {…}, σ_{…}, also on the next line (whitespace never matters)
  const j = skipBlank(code, i);
  if (bracketAt(code, j)) {
    const [bracketI, bracketContent] = extractBracketContent(code, j);
    if (bracketContent !== null) return [bracketI, renderSubscriptHtml(bracketContent, tag, sub)];
  }
  if (op === "δ") return [i, ""]; // δ has no subscript

  // Implicit, as in lecture notation: σ age > 20 (R)
  const implicit = scanImplicitSubscript(code, skipWs(code, i), op);
  if (implicit) return [implicit[0], renderSubscriptHtml(implicit[1], tag, sub)];
  return [i, ""];
}

/**
 * Consume a binary operator's subscript, if any: a bracketed one after any
 * operator, or an implicit condition after a join. Returns [newIndex, html].
 */
function consumeBinarySubscript(code: string, i: number, tag: TagFn, sub: SubFn, op: string): [number, string] {
  const j = skipBlank(code, i);
  if (bracketAt(code, j)) {
    return consumeSubscript(code, j, tag, sub, op);
  }
  if (CONDITION_JOINS.has(op)) {
    // R ⋈ R.id = S.id S: a subscript only if it is a condition, otherwise a natural join
    const implicit = scanImplicitSubscript(code, skipWs(code, i), op);
    if (implicit && hasComparison(implicit[1])) return [implicit[0], renderSubscriptHtml(implicit[1], tag, sub)];
  }
  return [i, ""];
}

export function renderRAPreview(rawCode: string, forExport = false): string {
  // Same normalisation as the parser (pasted symbols, curly quotes), tabs shown as spaces
  const code = normalizeRA(rawCode).replace(/\t/g, " ");
  const tag: TagFn = forExport ? makeExportTag() : cssTag;
  const sub: SubFn = forExport ? makeExportSub() : cssSub;
  const result: string[] = [];
  let i = 0;

  while (i < code.length) {
    if (code[i] === "-" && i + 1 < code.length && code[i + 1] === "-") {
      let comment = "";
      while (i < code.length && code[i] !== "\n") { comment += code[i]; i++; }
      result.push(tag("comment", esc(comment)));
      continue;
    }

    if (code[i] === "\n") {
      result.push("<br/>");
      i++;
      continue;
    }

    if (UNARY_SYMBOLS.has(code[i])) {
      const op = code[i];
      result.push(tag("op", esc(op)));
      i++;
      const [newI, html] = consumeSubscript(code, i, tag, sub, op);
      i = newI;
      result.push(html);
      continue;
    }

    if (code[i] === "|") {
      const len = i + 2 < code.length && (code[i + 1] === "X" || code[i + 1] === "x") && code[i + 2] === "|" ? 3
        : i + 3 < code.length && code[i + 1] === ">" && code[i + 2] === "<" && code[i + 3] === "|" ? 4
          : 0;
      if (len > 0) {
        // |X| and |><| are joins too: render their condition as a subscript
        result.push(tag("op", "⋈"));
        const [newI, html] = consumeBinarySubscript(code, i + len, tag, sub, "⋈");
        i = newI;
        result.push(html);
        continue;
      }
    }

    if (BINARY_SYMBOLS.has(code[i])) {
      const op = code[i];
      result.push(tag(op === "←" ? "assign" : "op", esc(op)));
      i++;
      const [newI, html] = consumeBinarySubscript(code, i, tag, sub, op);
      i = newI;
      result.push(html);
      continue;
    }

    if (code[i] === "<" && i + 1 < code.length && code[i + 1] === "-") {
      result.push(tag("assign", "←"));
      i += 2;
      continue;
    }

    if (code[i] === "-" && i + 1 < code.length && code[i + 1] === ">") {
      result.push(tag("op", "→"));
      i += 2;
      continue;
    }

    if (code[i] === "'") {
      let str = "'";
      i++;
      while (i < code.length && code[i] !== "'") { str += code[i]; i++; }
      if (i < code.length) { str += "'"; i++; }
      result.push(tag("str", esc(str)));
      continue;
    }

    if (/\d/.test(code[i])) {
      let num = "";
      while (i < code.length && /[\d.]/.test(code[i])) { num += code[i]; i++; }
      result.push(tag("num", esc(num)));
      continue;
    }

    if (IDENT_START.test(code[i])) {
      let ident = "";
      while (i < code.length && IDENT_CHAR.test(code[i])) { ident += code[i]; i++; }
      // sigma_{cond}: leave the _ for the subscript, it is decoration
      const keepLen = keywordLength(ident, code.slice(i));
      i -= ident.length - keepLen;
      ident = ident.slice(0, keepLen);
      const lower = ident.toLowerCase();
      if (UNARY_KEYWORD_SYMBOLS[lower]) {
        const op = UNARY_KEYWORD_SYMBOLS[lower];
        result.push(tag("op", op));
        const [newI, html] = consumeSubscript(code, i, tag, sub, op);
        i = newI;
        result.push(html);
      } else if (BINARY_KEYWORD_SYMBOLS[lower]) {
        const op = BINARY_KEYWORD_SYMBOLS[lower];
        result.push(tag("op", op));
        const [newI, html] = consumeBinarySubscript(code, i, tag, sub, op);
        i = newI;
        result.push(html);
      } else if (LOGIC_KEYWORDS.has(lower)) {
        result.push(tag("logic", esc(ident)));
      } else {
        result.push(esc(ident));
      }
      continue;
    }

    if ("<>!=".includes(code[i])) {
      let op = code[i]; i++;
      if (i < code.length && (code[i] === "=" || code[i] === ">")) { op += code[i]; i++; }
      result.push(tag("logic", esc(op)));
      continue;
    }

    if (code[i] === "(" || code[i] === ")") {
      result.push(tag("paren", esc(code[i])));
      i++;
      continue;
    }

    result.push(esc(code[i]));
    i++;
  }

  return result.join("");
}

interface RAPreviewProps {
  code: string;
}

export default function RAPreview({ code }: RAPreviewProps) {
  const html = useMemo(() => {
    const trimmed = code.trim();
    if (!trimmed || trimmed.startsWith("--") && !trimmed.includes("\n")) {
      return null;
    }
    return renderRAPreview(trimmed);
  }, [code]);

  if (!html) return null;

  return (
    <div className="w-full max-w-4xl mt-2">
      <div
        className="font-mono text-base text-left px-3 py-2 rounded-md bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 overflow-x-auto"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
