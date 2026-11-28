import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The host resolves `Icon` names by lucide export name, so every name must be PascalCase. A kebab-case
 * name resolves to nothing and renders no icon. The plugin has no lucide package of its own; the host's
 * `lucide-react-native` exports every name listed here (checked when the names were set).
 */
const cardSource = readFileSync(new URL("./card.tsx", import.meta.url), "utf8");

function iconNames(source: string): string[] {
  const names = new Set<string>();
  for (const match of source.matchAll(/name(?::\s*|=)"([^"]+)"/g)) names.add(match[1] ?? "");
  return [...names];
}

describe("card icon names", () => {
  const names = iconNames(cardSource);

  it("finds the icon names used by the card", () => {
    expect(names).toContain("CircleCheck");
    expect(names).toContain("CloudUpload");
    expect(names.length).toBeGreaterThan(10);
  });

  it("uses PascalCase lucide export names only", () => {
    for (const name of names) {
      expect(name, `icon "${name}" must be PascalCase`).toMatch(/^[A-Z][A-Za-z0-9]*$/);
    }
  });

  it("maps the finish-reason and status glyphs to PascalCase names", () => {
    expect(cardSource).toContain('"LoaderCircle"');
    expect(cardSource).toContain('"RulerDimensionLine"');
    expect(cardSource).not.toMatch(/name: "[a-z]+-[a-z-]+"/);
  });
});
