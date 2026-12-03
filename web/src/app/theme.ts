// Light or dark. index.html applies the stored choice before first paint; this hook changes it.

import { useCallback, useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";
export type Theme = "light" | "dark";

const KEY = "ibc-theme";
const media = () => matchMedia("(prefers-color-scheme: dark)");

function stored(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function resolve(choice: ThemeChoice): Theme {
  return choice === "system" ? (media().matches ? "dark" : "light") : choice;
}

export function useTheme(): { choice: ThemeChoice; theme: Theme; setChoice(choice: ThemeChoice): void } {
  const [choice, setState] = useState<ThemeChoice>(stored);
  const [theme, setTheme] = useState<Theme>(() => resolve(stored()));

  useEffect(() => {
    const apply = () => {
      const next = resolve(choice);
      document.documentElement.dataset.theme = next;
      setTheme(next);
    };
    apply();
    if (choice !== "system") return;
    const m = media();
    m.addEventListener("change", apply);
    return () => m.removeEventListener("change", apply);
  }, [choice]);

  const setChoice = useCallback((next: ThemeChoice) => {
    try {
      if (next === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      // Storage blocked: the choice lasts until the page reloads.
    }
    setState(next);
  }, []);

  return { choice, theme, setChoice };
}
