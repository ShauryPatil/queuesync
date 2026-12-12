import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("../client/src/index.css", import.meta.url), "utf8");

describe("landing theme menu stacking", () => {
  it("keeps the portaled theme menu above the sticky landing navigation and hero", () => {
    expect(styles).toContain(".customer-layout-landing .site-nav { z-index: 80;");
    expect(styles).toContain(".theme-picker-menu { z-index: 1000 !important;");
  });
});
