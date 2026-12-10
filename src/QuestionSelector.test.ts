import { describe, expect, it } from "vitest";
import { getQuestion, questionForMode } from "./QuestionSelector";
import type { QuestionCategory } from "./i18n/context";

const questions: QuestionCategory[] = [{
  category_id: 2,
  display_number: 7,
  questions: [{
    id: 12,
    description: "Question",
    display_sequence: "A",
    result: { columns: ["id"], values: [[1]] },
    alternative_results: [{ columns: ["id"], values: [[2]] }],
  }, {
    id: 13,
    description: "Name and city",
    display_sequence: "B",
    result: { columns: ["name", "city"], values: [["Eva", "Solna"], ["Eva", "Solna"]] },
    ra: {
      description: "Id, name and city",
      result: { columns: ["id", "name", "city"], values: [[1, "Eva", "Solna"], [2, "Eva", "Solna"]] },
    },
  }],
}];

describe("getQuestion", () => {
  it("maps a language-pool question into an evaluable question", () => {
    expect(getQuestion(12, questions)).toMatchObject({
      id: 12,
      category: { id: 2, display_number: "7" },
      evaluable_result: { columns: ["id"], data: [[1]] },
      alternative_evaluable_results: [{ columns: ["id"], data: [[2]] }],
    });
  });

  it("returns undefined for an unknown id", () => {
    expect(getQuestion(99, questions)).toBeUndefined();
  });
});

describe("questionForMode", () => {
  it("uses the RA variant's wording and results in RA mode", () => {
    const q = getQuestion(13, questions)!;
    expect(questionForMode(q, "ra")).toMatchObject({
      id: 13,
      description: "Id, name and city",
      evaluable_result: { columns: ["id", "name", "city"], data: [[1, "Eva", "Solna"], [2, "Eva", "Solna"]] },
      alternative_evaluable_results: undefined,
    });
  });

  it("keeps the SQL wording in SQL mode and for questions without an RA variant", () => {
    const withVariant = getQuestion(13, questions)!;
    const withoutVariant = getQuestion(12, questions)!;
    expect(questionForMode(withVariant, "sql")).toBe(withVariant);
    expect(questionForMode(withoutVariant, "ra")).toBe(withoutVariant);
  });
});
