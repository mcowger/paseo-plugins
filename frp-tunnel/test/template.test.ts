import { describe, expect, it } from "vitest";
import { renderSubdomain, sanitizeLabel, validateTemplate } from "../shared/template.js";

const values = {
  project: "My App",
  branch: "feature/Login_Page",
  worktree: "",
  service: "web",
  random: "ab12cd34",
};

describe("hostname templates", () => {
  it("renders variables into one sanitized DNS label", () => {
    expect(renderSubdomain("{project}-{branch}", values)).toBe("my-app-feature-login-page");
    expect(renderSubdomain("{service}--{random}", values)).toBe("web-ab12cd34");
  });

  it("limits the label to 63 characters without a trailing hyphen", () => {
    const label = sanitizeLabel(`${"a".repeat(62)}-b`);
    expect(label).toBe("a".repeat(62));
  });

  it("rejects unknown variables and empty results", () => {
    expect(validateTemplate("{nope}")).toContain("{nope}");
    expect(validateTemplate("{project")).toBe("Unbalanced braces.");
    expect(validateTemplate("{project}-{branch}")).toBeNull();
    expect(() => renderSubdomain("{worktree}", values)).toThrow("empty hostname");
  });
});
