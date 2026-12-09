import { describe, expect, it } from "vitest";
import {
  esc,
  extractBracketContent,
  hasComparison,
  matchParen,
  scanImplicitSubscript,
  highlightSubContent,
  normalizeRA,
  skipWs,
} from "./raShared";

const wrap = (type: string, text: string) => `<${type}>${text}</${type}>`;

describe("RA shared helpers", () => {
  it("escapes HTML and skips spaces", () => {
    expect(esc("<tag a=\"b\">&")).toBe("&lt;tag a=&quot;b&quot;&gt;&amp;");
    expect(skipWs("   value", 0)).toBe(3);
    expect(skipWs("value", 0)).toBe(0);
  });

  it("highlights all subscript token kinds", () => {
    const html = highlightSubContent("'Ada' 'unfinished 12.5 and ASC count name → a->b <= != &", wrap);

    expect(html).toContain("<str>'Ada'</str>");
    expect(html).toContain("<str>'unfinished 12.5 and ASC count name → a-&gt;b &lt;= != &amp;</str>");
    expect(highlightSubContent("12.5 and ASC count name → a->b <= != &", wrap)).toBe(
      "<num>12.5</num> <logic>and</logic> <logic>ASC</logic> <op>count</op> name <op>→</op> a<op>-&gt;</op>b <logic>&lt;=</logic> <logic>!=</logic> &amp;"
    );
  });

  it("extracts closed, nested, underscored, and invalid brackets", () => {
    expect(extractBracketContent(" [a {b}] rest", 0)).toEqual([8, "a {b}"]);
    expect(extractBracketContent(" _ [a]", 0)).toEqual([6, "a"]);
    expect(extractBracketContent("_{a}", 0)).toEqual([4, "a"]);
    expect(extractBracketContent("[a", 0)).toEqual([0, null]);
    expect(extractBracketContent("_name", 0)).toEqual([0, null]);
    expect(extractBracketContent("", 0)).toEqual([0, null]);
  });

  it("finds implicit subscripts up to the operand", () => {
    const sub = (code: string, op = "σ") => scanImplicitSubscript(code, 0, op)?.[1] ?? null;
    // The operand is the last group or word…
    expect(sub("age > 20 (Person)")).toBe("age > 20");
    expect(sub("age > 20 Person")).toBe("age > 20");
    expect(sub("name, city (Person)", "π")).toBe("name, city");
    // …or the next prefix operator
    expect(sub("age > 20 π name Person")).toBe("age > 20");
    expect(sub("name sigma age > 1 Person", "π")).toBe("name");
    // Groups and calls inside the subscript
    expect(sub("(age > 20 or city = 'York') (Person)")).toBe("(age > 20 or city = 'York')");
    expect(sub("(a = 1) and b = 2 (R)")).toBe("(a = 1) and b = 2");
    expect(sub("YEAR(d) = 2024 (R)")).toBe("YEAR(d) = 2024");
    expect(sub("a = LOWER(b) (R)")).toBe("a = LOWER(b)");
    expect(sub("a = b(R)")).toBe("a = b");
    expect(sub("city; COUNT(id) AS n (R)", "γ")).toBe("city; COUNT(id) AS n");
    expect(sub("P(a, b) (R)", "ρ")).toBe("P(a, b)");
    expect(sub("P.age > 20 (ρ P (Person))")).toBe("P.age > 20");
    expect(sub("name = 'a (b' (R)")).toBe("name = 'a (b'");
    // No subscript: just an operand
    expect(sub("Person")).toBeNull();
    expect(sub("(Person)")).toBeNull();
    expect(sub("")).toBeNull();
  });

  it("stops implicit subscripts at expression and statement boundaries", () => {
    const sub = (code: string, op = "σ") => scanImplicitSubscript(code, 0, op)?.[1] ?? null;
    expect(sub("a = 1 (R) ∪ S")).toBe("a = 1");
    expect(sub("a = 1 R) ∪ S")).toBe("a = 1");
    expect(sub("a = 1 (R); B ← S")).toBe("a = 1");
    expect(sub("a = 1 (R) <- S")).toBe("a = 1");
    expect(sub("a = 1 R |X| S")).toBe("a = 1");
    expect(sub("a = 1 R -- comment")).toBe("a = 1");
    expect(sub("a = 1 R\nπ b (S)")).toBe("a = 1");
    expect(sub("a = 1 R union S")).toBe("a = 1");
  });

  it("continues an incomplete implicit subscript on the next line", () => {
    const sub = (code: string, op = "σ") => scanImplicitSubscript(code, 0, op)?.[1] ?? null;
    expect(sub("a = 1 and\n  b = 2 (R)")).toBe("a = 1 and\n  b = 2");
    expect(sub("a =\n 1 (R)")).toBe("a =\n 1");
    expect(sub("a = 'x'\n(R)")).toBe("a = 'x'");
    expect(sub("name,\n city (R)", "π")).toBe("name,\n city");
    expect(sub("name\n(R)", "π")).toBe("name");
    expect(sub("\n name (R)", "π")).toBe("name");
  });

  it("detects comparisons outside string literals", () => {
    expect(hasComparison("a = b")).toBe(true);
    expect(hasComparison("a <> 'x'")).toBe(true);
    expect(hasComparison("'a = b'")).toBe(false);
    expect(hasComparison("S")).toBe(false);
  });

  it("matches parentheses, skipping string literals", () => {
    expect(matchParen("(a (b) ')' c) d", 0)).toBe(12);
    expect(matchParen("(a", 0)).toBe(-1);
  });
});

describe("normalizeRA", () => {
  it("maps look-alike symbols, curly quotes and no-break spaces to canonical characters", () => {
    expect(normalizeRA("Π a Σ b = ‘x’ (R ⨝ S) ∖ T")).toBe("π a σ b = 'x' (R ⋈ S) − T");
    expect(normalizeRA("c = “y”")).toBe("c = 'y'");
    expect(normalizeRA("A ⟵ R")).toBe("A ← R");
    expect(normalizeRA("π\u00A0a\u202F(R)")).toBe("π a (R)");
  });

  it("strips zero-width characters", () => {
    expect(normalizeRA("\uFEFFπ\u200B[a]\u200C(R\u200D)")).toBe("π[a](R)");
  });

  it("skips tabs as well as spaces, but not line breaks", () => {
    expect(skipWs(" \t x", 0)).toBe(3);
    expect(skipWs("\nx", 0)).toBe(0);
  });
});
