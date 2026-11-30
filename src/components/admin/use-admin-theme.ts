import { useCallback, useEffect, useLayoutEffect, useState } from "react";

/** Darstellung der Redaktion; gilt nur dort und nur auf diesem Gerät. Die Wetterseite bleibt unberührt. */
export type AdminTheme = "dark" | "light";
export const ADMIN_THEME_KEY = "owt-admin-theme";
const CLASS = "admin-dark";

function readTheme(): AdminTheme {
  try {
    return localStorage.getItem(ADMIN_THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark"; // Speicher gesperrt: Standard der Redaktion.
  }
}

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Setzt die Klasse am Wurzelelement, damit auch Dialoge und Menüs (ausserhalb des Seitenbaums) dunkel werden,
 * und nimmt sie beim Verlassen der Redaktion wieder weg.
 */
export function useAdminTheme() {
  const [theme, setTheme] = useState<AdminTheme>("dark");
  useIsoLayoutEffect(() => {
    setTheme(readTheme());
  }, []);
  useIsoLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle(CLASS, theme === "dark");
    return () => root.classList.remove(CLASS);
  }, [theme]);
  const toggle = useCallback(() => {
    setTheme((old) => {
      const next: AdminTheme = old === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(ADMIN_THEME_KEY, next);
      } catch {
        // Ohne Speicher gilt die Wahl bis zum Neuladen.
      }
      return next;
    });
  }, []);
  return { theme, toggle };
}
