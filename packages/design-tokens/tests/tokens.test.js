import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import preset from "../tailwind.preset.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const themesDir = path.join(__dirname, "..", "themes");

describe("design-tokens", () => {
  it("theme files exist", () => {
    for (const name of ["dychen.css", "cycloud.css"]) {
      expect(fs.existsSync(path.join(themesDir, name))).toBe(true);
    }
  });

  it("required CSS vars are present in each theme", () => {
    for (const name of ["dychen.css", "cycloud.css"]) {
      const css = fs.readFileSync(path.join(themesDir, name), "utf8");
      expect(css).toMatch(/--color-bg:/);
      expect(css).toMatch(/--color-primary:/);
      expect(css).toMatch(/--color-text:/);
    }
  });

  it("tailwind preset exports theme.extend", () => {
    expect(preset.theme?.extend).toBeTruthy();
    expect(preset.theme.extend.colors?.primary).toBe("var(--color-primary)");
  });

  it("no secrets in CSS", () => {
    for (const name of ["dychen.css", "cycloud.css"]) {
      const css = fs.readFileSync(path.join(themesDir, name), "utf8").toLowerCase();
      expect(css).not.toContain("api_key");
      expect(css).not.toContain("password");
    }
  });
});
