import { describe, expect, it } from "vitest";

/**
 * PREPARED, NOT EXECUTED, NOT IMPLEMENTED AS EVIDENCE in Slice 5.
 * PGlite is one connection, so it cannot prove concurrency. The scenarios below need a dedicated LOCAL, disposable Postgres named in
 * M9_PG_URL and a fixture builder shared with tests/db/exams-m9-question-bank.test.ts. No local Postgres, psql or container exists in the
 * Slice 5 environment, so these are recorded as todo and nothing here counts as a passed concurrency test.
 */
const url = process.env.M9_PG_URL;

describe("Module 9 Slice 5 concurrency (real parallel connections)", () => {
  it.runIf(!!url)("only accepts a local database URL", () => { expect(url).toMatch(/@(localhost|127\.0\.0\.1|\[::1\])[:/]/); });
  it.todo("8 parallel generate_exam_paper calls on one paper: exactly one open revision, the rest P0409 (paper row lock)");
  it.todo("8 parallel publish_exam_paper_revision calls on one approved revision: one 'published', the rest replay");
  it.todo("parallel approve of the same question version by two approvers: one approval, one P0409 or replay");
  it.todo("parallel create_exam_question calls: unique, gap-tolerant Q-code sequence (advisory lock)");
  it.todo("approving a new question version while a paper generation reads the pool: the paper holds a consistent snapshot");
});
