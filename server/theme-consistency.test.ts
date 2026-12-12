import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("../client/src/index.css", import.meta.url), "utf8");
const themeContext = readFileSync(new URL("../client/src/contexts/ThemeContext.tsx", import.meta.url), "utf8");

describe("QueueSync theme consistency", () => {
  it("shares a persistent light, dark, and system preference across customer and merchant routes", () => {
    expect(themeContext).toContain('"queuesync-theme"');
    expect(themeContext).toContain('theme === "system" ? system : theme');
    expect(themeContext).toContain('root.classList.toggle("dark"');
    expect(styles).toContain(".customer-layout:not(.customer-layout-landing) { color: var(--foreground); background: var(--background); }");
    expect(styles).toContain(".customer-layout:not(.customer-layout-landing)");
    expect(styles).toContain("--primary: #6842e8");
    expect(styles).toContain(".customer-layout:not(.customer-layout-landing) .section-kicker");
    expect(styles).toContain(".dark .home-redesign .journey-node");
    expect(styles).toContain(".customer-layout-landing > .site-nav { color: var(--foreground); color-scheme: inherit;");
    expect(styles).toContain(".customer-layout-landing .site-nav { z-index: 80;");
    expect(styles).toContain(".theme-picker-menu { z-index: 1000 !important;");
    expect(styles).toContain("--qs-gradient");
  });

  it("uses semantic foregrounds for light landing cards and their muted descriptions", () => {
    expect(styles).toContain(".surface-card { color: var(--card-foreground); }");
    expect(styles).toContain(".home-redesign .hero-stage .surface-card .text-muted-foreground");
  });

  it("defines dark operational materials for public, customer, and merchant custom surfaces", () => {
    expect(styles).toContain(".dark .brand-canvas");
    expect(styles).toContain(".dark .customer-event-surface .customer-event-canvas");
    expect(styles).toContain(".dark .customer-event-account .account-record-shell");
    expect(styles).toContain(".dark .queue-stage-color-scope");
    expect(styles).toContain(".dark .merchant-live-queue-row");
    expect(styles).toContain("--chart-grid");
    expect(styles).toContain("--chart-tooltip");
    expect(styles).toContain(".recharts-cartesian-axis-tick-value");
    expect(styles).toContain(".recharts-default-tooltip");
    expect(styles).toContain(":root:not(.dark) .business-event-record main > div > section > div > div:first-child");
    expect(styles).toContain(":root:not(.dark) .customer-event-business aside > section:last-child");
  });
});
