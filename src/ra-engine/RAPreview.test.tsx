// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import RAPreview, { renderRAPreview } from "./RAPreview";

describe("renderRAPreview", () => {
  it("renders operators, subscripts, literals, comments, and punctuation in CSS mode", () => {
    const html = renderRAPreview(
      "-- note\nσ_{age >= 20 and name = 'Ada'}(Person) ⋈[Person.id = Student.id] Student |X| Teacher |><| Course A <- π[name](Person) -> Result"
    );

    expect(html).toContain('class="ra-prev-comment"');
    expect(html).toContain("<br/>");
    expect(html).toContain('class="ra-prev-op">σ');
    expect(html).toContain('class="ra-prev-sub"');
    expect(html).toContain('class="ra-prev-logic">&gt;=');
    expect(html).toContain("class=\"ra-prev-str\">'Ada'");
    expect(html).toContain('class="ra-prev-assign">←');
    expect(html).toContain("⋈");
    expect(html).toContain("→");
  });

  it("supports bracket, implicit, and binary keyword subscripts", () => {
    const html = renderRAPreview("pi[name] Person sigma age > 20 Person join {Person.id = Student.id} Student");

    expect(html.match(/ra-prev-sub/g)).toHaveLength(3);
    expect(html).toContain("name");
    expect(html).toContain("age");
    expect(html).toContain("Person.id");
  });

  it("keeps operators without a following subscript and unterminated strings renderable", () => {
    const html = renderRAPreview("σ Person R ⋈ S 'unfinished");

    expect(html).toContain("Person");
    expect(html).toContain("R");
    expect(html).toContain("'unfinished");
  });

  it("keeps non-logic identifiers as plain text", () => {
    expect(renderRAPreview("Person")).toBe("Person");
  });

  it("does not invent a subscript before an operand and styles top-level logic", () => {
    const html = renderRAPreview("σ (Person) and");
    expect(html).toContain("Person");
    expect(html).toContain('class="ra-prev-logic">and');
  });

  it("handles raw binary operators, parenthesis, comparison tokens, numbers, and escaped characters", () => {
    const html = renderRAPreview("R ∪ S ∩ T − U × V ÷ W ⟕ X ⋉ Y ⋊ Z ▷ Q (a <> 1.5 != b) & < > ! =");

    expect(html).toContain('class="ra-prev-paren"');
    expect(html).toContain('class="ra-prev-num">1.5');
    expect(html).toContain('class="ra-prev-logic"');
    expect(html).toContain("&amp;");
    expect(html).toContain("&lt;");
    expect(html).toContain("&gt;");
  });

  it("uses inline styles for export", () => {
    const html = renderRAPreview("ρ[name→fullName](Person)", true);

    expect(html).toContain("color: #7c3aed");
    expect(html).toContain("font-size: 0.9em");
  });
});

describe("RAPreview component", () => {
  it("does not render empty or comment-only input", () => {
    const { rerender, container } = render(<RAPreview code="  " />);
    expect(container.innerHTML).toBe("");

    rerender(<RAPreview code="-- note" />);
    expect(container.innerHTML).toBe("");
  });

  it("renders a preview for an expression", () => {
    render(<RAPreview code="π[name](Person)" />);
    expect(screen.getByText("π")).toBeTruthy();
    expect(screen.getByText("Person")).toBeTruthy();
  });
});

/** Text of every subscript in the rendered preview, in order */
function subscripts(html: string): string[] {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  return Array.from(doc.querySelectorAll("sub")).map(s => s.textContent ?? "");
}

describe("renderRAPreview subscripts", () => {
  it("renders a join condition as a subscript with or without a space before the bracket", () => {
    expect(subscripts(renderRAPreview("A ⋈ [x = y] B"))).toEqual(["x = y"]);
    expect(subscripts(renderRAPreview("A ⋈[x = y] B"))).toEqual(["x = y"]);
    expect(subscripts(renderRAPreview("A ⋈\t[x = y] B"))).toEqual(["x = y"]);
    expect(subscripts(renderRAPreview("A join [x = y] B"))).toEqual(["x = y"]);
  });

  // Mirrors the parser's "lecture lines pasted from Word" tests: implicit
  // subscripts must render exactly like their bracketed equivalents.
  const pairs: [string, string][] = [
    ["σ ort = 'Solna' (Person)", "σ[ort = 'Solna'](Person)"],
    ["π namn, adress (σ ort = 'Solna' (Person))", "π[namn, adress](σ[ort = 'Solna'](Person))"],
    ["Person ⋈ Person.pnr = Student.pnr Student", "Person ⋈[Person.pnr = Student.pnr] Student"],
    ["Person ⋈ Person.pnr = Student.pnr (Student)", "Person ⋈[Person.pnr = Student.pnr] (Student)"],
    ["Person join Person.pnr = Student.pnr Student", "Person join[Person.pnr = Student.pnr] Student"],
    ["Person ⟕ Person.pnr = Student.pnr Student", "Person ⟕[Person.pnr = Student.pnr] Student"],
    ["σ (ålder > 20 OR ort = 'Solna') (Person)", "σ[(ålder > 20 OR ort = 'Solna')](Person)"],
    ["A ← σ ort = 'Solna' (Person)\nπ namn (A ⋈ Student)", "A ← σ[ort = 'Solna'](Person)\nπ[namn](A ⋈ Student)"],
    ["ρ P (Person)", "ρ[P](Person)"],
    ["ρ P(a, b) (Person)", "ρ[P(a, b)](Person)"],
  ];

  it.each(pairs)("%s renders like its bracketed form", (implicit, bracketed) => {
    const expected = subscripts(renderRAPreview(bracketed));
    expect(expected.length).toBeGreaterThan(0);
    expect(subscripts(renderRAPreview(implicit))).toEqual(expected);
  });

  it.each([["no-break spaces", " "], ["tabs", "\t"]])("renders implicit subscripts separated by %s", (_name, sep) => {
    for (const [implicit, bracketed] of pairs) {
      const spaced = implicit.split(/('[^']*')/).map((p, i) => i % 2 ? p : p.replace(/ /g, sep)).join("");
      const normalise = (subs: string[]) => subs.map(s => s.replace(/\s+/g, " "));
      expect(normalise(subscripts(renderRAPreview(spaced)))).toEqual(subscripts(renderRAPreview(bracketed)));
    }
  });

  it("does not turn a natural join operand or a following operator into a subscript", () => {
    expect(subscripts(renderRAPreview("R ⋈ S"))).toEqual([]);
    expect(subscripts(renderRAPreview("R ⋈ S ∪ T"))).toEqual([]);
    expect(subscripts(renderRAPreview("π namn (A ⋈ Student)"))).toEqual(["namn"]);
    expect(subscripts(renderRAPreview("R ∪ _tmp"))).toEqual([]);
    expect(subscripts(renderRAPreview("σ (Person)"))).toEqual([]);
  });

  it("normalises pasted look-alike characters like the parser", () => {
    const html = renderRAPreview("Π namn Σ ort = ‘Solna’ (Person ⨝ Student) ∖ R");
    expect(html).toContain("π");
    expect(html).toContain("σ");
    expect(html).toContain("⋈");
    expect(html).toContain("−");
    expect(subscripts(html)).toEqual(["namn", "ort = 'Solna'"]);
  });
});

// ─── Generated: bracket delimiters never reach the rendered preview ─────────
// Brackets are only a typing aid for subscripts. For every combination of
// operator, delimiter style, whitespace and operand below, the visible text
// of the preview (screen and PNG export) must not contain [ ] { } or the _ prefix.

/** Visible text of rendered preview HTML (string-based: thousands of cases) */
function visibleText(html: string): string {
  return html
    .replace(/<br\/>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
}

const DELIMITERS: [string, string][] = [["[", "]"], ["{", "}"], ["_{", "}"], ["_[", "]"], ["_ {", "}"]];
const GAPS = ["", " ", "  ", "\t", " ", " \t "];

const UNARY_CASES: [string, string][] = [
  ["σ", "age > 20 and city = 'York'"],
  ["sigma", "(age > 20 or city = 'York')"],
  ["select", "not age >= 20"],
  ["Σ", "name <> 'Ada'"],
  ["π", "name, city"],
  ["pi", "Person.name"],
  ["project", "name"],
  ["Π", "name"],
  ["ρ", "name→fullName"],
  ["rho", "name->fullName, city->town"],
  ["rename", "P"],
  ["ρ", "P(a, b)"],
  ["γ", "city; COUNT(id) AS n"],
  ["gamma", "COUNT(id)"],
  ["τ", "name DESC, age"],
  ["tau", "name"],
  ["sort", "age ASC"],
];

const BINARY_CASES = ["⋈", "⨝", "join", "natjoin", "⟕", "leftjoin", "⟖", "rightjoin", "⟗", "fulljoin", "|X|"];
const JOIN_CONDITIONS = ["R.id = S.id", "R.id = S.id and age > 20", "(a = b or c < 1)"];
const OPERANDS = ["(Person)", " Person", "(Person ⋈ Student)", " (σ[age > 1](Person))"];

/** Deterministic PRNG so the nested cases are the same on every run */
function prng(seed: number): () => number {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

function generatedExpressions(): string[] {
  const out: string[] = [];
  for (const [op, sub] of UNARY_CASES) {
    for (const [open, close] of DELIMITERS) {
      for (const gap of GAPS) {
        for (const operand of OPERANDS) {
          out.push(`${op}${gap}${open}${sub}${close}${operand}`);
        }
      }
    }
  }
  for (const op of BINARY_CASES) {
    for (const [open, close] of DELIMITERS) {
      for (const gap of GAPS) {
        for (const cond of JOIN_CONDITIONS) {
          out.push(`R ${op}${gap}${open}${cond}${close} S`);
          out.push(`(R)${gap}${op}${gap}${open}${cond}${close}${gap}(S)`);
        }
      }
    }
  }
  // Random nesting: operators inside operands, over several lines and assignments
  const rand = prng(20261209);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const bracket = (content: string) => {
    const [open, close] = pick(DELIMITERS);
    return `${pick(GAPS)}${open}${content}${close}`;
  };
  const expr = (depth: number): string => {
    if (depth === 0) return pick(["Person", "Student", "(Teacher)", "A"]);
    if (rand() < 0.5) {
      const [op, sub] = pick(UNARY_CASES);
      return `${op}${bracket(sub)}(${expr(depth - 1)})`;
    }
    return `${expr(depth - 1)} ${pick(BINARY_CASES)}${bracket(pick(JOIN_CONDITIONS))} ${expr(depth - 1)}`;
  };
  for (let n = 0; n < 300; n++) {
    out.push(`A ← ${expr(2)}\n${expr(1 + (n % 3))}`);
  }
  return out;
}

describe("generated: brackets never render in the preview", () => {
  const cases = generatedExpressions();

  it("generates a broad set of cases", () => {
    expect(cases.length).toBeGreaterThan(2000);
  });

  it.each([false, true])("no [ ] { } _ in visible text (export: %s)", (forExport) => {
    const failures = cases.filter(code => /[[\]{}_]/.test(visibleText(renderRAPreview(code, forExport))));
    expect(failures.slice(0, 10)).toEqual([]);
  });

  it("every bracketed subscript becomes a <sub>", () => {
    const failures = cases.filter(code => {
      const delimiters = code.split(/'[^']*'/).join("").match(/[[{]/g)?.length ?? 0;
      return (renderRAPreview(code).match(/<sub[ >]/g)?.length ?? 0) < delimiters;
    });
    expect(failures.slice(0, 10)).toEqual([]);
  });
});

describe("keyword subscripts and ASCII joins", () => {
  it("renders LaTeX-style keyword subscripts (sigma_{…})", () => {
    expect(subscripts(renderRAPreview("sigma_{age > 20}(Person)"))).toEqual(["age > 20"]);
    expect(subscripts(renderRAPreview("R join_[R.id = S.id] S"))).toEqual(["R.id = S.id"]);
  });

  it("renders |X| and |><| join conditions as subscripts", () => {
    expect(subscripts(renderRAPreview("R |X| [R.id = S.id] S"))).toEqual(["R.id = S.id"]);
    expect(subscripts(renderRAPreview("R |><| R.id = S.id S"))).toEqual(["R.id = S.id"]);
    expect(subscripts(renderRAPreview("R |X| S"))).toEqual([]);
  });

  it("does not read an ASCII assignment arrow as a join condition", () => {
    expect(subscripts(renderRAPreview("R ⋈ S A <- π[name](Person)"))).toEqual(["name"]);
  });
});
