import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const MIGRATION = "netlify/database/migrations/20261212000001_create_loom.sql";

describe("gitattributes", () => {
  it("leaves the applied migration's bytes untouched", () => {
    const out = execFileSync("git", ["check-attr", "text", "--", MIGRATION], {
      cwd: new URL("..", import.meta.url),
      encoding: "utf8",
    });
    expect(out.trim()).toMatch(/: text: unset$/u);
  });
});
