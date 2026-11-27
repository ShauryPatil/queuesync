import React from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTheme, type ThemePreference } from "@/contexts/ThemeContext";

const themeLabels: Record<ThemePreference, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

export function ThemeControl({
  className = "",
  iconOnly = false,
}: {
  className?: string;
  iconOnly?: boolean;
}) {
  const { theme, setTheme } = useTheme();
  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;

  return (
    <div className={`${iconOnly ? "theme-control-icon-only inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-border/80 bg-card px-2 text-foreground shadow-sm" : "theme-control inline-flex min-h-9 shrink-0 items-center gap-2 rounded-xl border border-border/80 bg-card px-2.5 text-xs font-bold text-foreground shadow-sm"} ${className}`}>
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
      <Select value={theme} onValueChange={value => setTheme(value as ThemePreference)}>
        <SelectTrigger aria-label={`Color theme: ${themeLabels[theme]}`} className={`h-8 shrink-0 border-0 bg-transparent py-0 shadow-none focus-visible:ring-2 focus-visible:ring-ring ${iconOnly ? "w-8 min-w-8 justify-center p-0 [&>svg]:ml-0" : "w-[6rem] min-w-[6rem] px-1.5"}`}>
          {iconOnly ? null : <SelectValue className="whitespace-nowrap" />}
        </SelectTrigger>
        <SelectContent position="popper" align="end" sideOffset={8} className="theme-picker-menu z-[80] min-w-[9rem] border-border bg-popover text-popover-foreground shadow-xl">
          {Object.entries(themeLabels).map(([value, label]) => (
            <SelectItem key={value} value={value}>{label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
