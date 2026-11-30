import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdminTheme } from "./use-admin-theme";

export function AdminThemeToggle({ theme, toggle }: { theme: AdminTheme; toggle: () => void }) {
  const label = theme === "dark" ? "Helle Ansicht" : "Dunkle Ansicht";
  return <Button variant="ghost" size="icon" title={label} aria-label={label} onClick={toggle}>{theme === "dark" ? <Sun /> : <Moon />}</Button>;
}
