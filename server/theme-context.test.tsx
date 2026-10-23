/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, useTheme } from "@/contexts/ThemeContext";
import { ThemeControl } from "@/components/ThemeControl";

function ThemeState() {
  const { theme, resolvedTheme } = useTheme();
  return <>
    <ThemeControl />
    <output aria-label="Resolved theme">{`${theme}:${resolvedTheme}`}</output>
  </>;
}

describe("QueueSync theme preference", () => {
  let systemDark = false;
  let onSystemChange: (() => void) | undefined;

  afterEach(() => {
    cleanup();
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.style.removeProperty("color-scheme");
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    Reflect.deleteProperty(HTMLElement.prototype, "hasPointerCapture");
    Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
    Reflect.deleteProperty(HTMLElement.prototype, "releasePointerCapture");
    vi.restoreAllMocks();
  });

  function installSystemPreference() {
    systemDark = false;
    onSystemChange = undefined;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => ({
        get matches() { return systemDark; },
        media: "(prefers-color-scheme: dark)",
        onchange: null,
        addEventListener: (_type: string, listener: () => void) => { onSystemChange = listener; },
        removeEventListener: () => { onSystemChange = undefined; },
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => true,
      })),
    });
  }

  it("defaults to the system theme and updates immediately when the system preference changes", async () => {
    installSystemPreference();
    render(<ThemeProvider><ThemeState /></ThemeProvider>);
    expect(screen.getByLabelText("Resolved theme").textContent).toBe("system:light");
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(false));

    systemDark = true;
    onSystemChange?.();
    await waitFor(() => expect(screen.getByLabelText("Resolved theme").textContent).toBe("system:dark"));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("shows every theme option and persists the selected value", async () => {
    installSystemPreference();
    // jsdom omits browser APIs that Radix Select uses for pointer and scroll handling.
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLElement.prototype, "hasPointerCapture", { configurable: true, value: () => false });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { configurable: true, value: vi.fn() });
    const user = userEvent.setup();
    render(<ThemeProvider><ThemeState /></ThemeProvider>);
    const control = screen.getByRole("combobox", { name: "Color theme" });

    await user.click(control);
    const options = await screen.findAllByRole("option");
    expect(options.map(option => option.textContent)).toEqual(["System", "Light", "Dark"]);
    await user.click(screen.getByRole("option", { name: "Dark" }));
    expect(localStorage.getItem("queuesync-theme")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");

    await user.click(control);
    await user.click(screen.getByRole("option", { name: "Light" }));
    expect(localStorage.getItem("queuesync-theme")).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    await user.click(control);
    await user.click(screen.getByRole("option", { name: "System" }));
    expect(localStorage.getItem("queuesync-theme")).toBe("system");
    expect(screen.getByLabelText("Resolved theme").textContent).toBe("system:light");
  });
});
