import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { cn } from "@/lib/utils";
import { syncLegacyThemeStorage } from "@/lib/workspace-theme";

interface WorkspaceThemeToggleProps {
  className?: string;
}

export function WorkspaceThemeToggle({ className }: WorkspaceThemeToggleProps) {
  const { resolvedTheme, setTheme, theme } = useTheme();
  const darkMode = (resolvedTheme || theme) === "dark";
  const nextTheme = darkMode ? "light" : "dark";
  const label = darkMode ? "Switch to light mode" : "Switch to dark mode";

  const handleToggle = () => {
    setTheme(nextTheme);
    syncLegacyThemeStorage(nextTheme);
  };

  return (
    <button
      type="button"
      className={cn("workspace-theme-toggle", className)}
      onClick={handleToggle}
      aria-label={label}
      aria-pressed={darkMode}
      title={label}
      data-testid="workspace-theme-toggle"
    >
      {darkMode ? <Sun size={17} aria-hidden /> : <Moon size={17} aria-hidden />}
    </button>
  );
}
