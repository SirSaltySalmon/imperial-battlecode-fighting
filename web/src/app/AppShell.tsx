import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { PageMetaProvider } from "@/ui/Page";
import { Toaster } from "@/ui/toast";
import { CommandPalette } from "./CommandPalette";
import { ContextBar } from "./ContextBar";
import { SidebarNav } from "./Sidebar";
import { useTheme } from "./theme";

/**
 * The frame every page sits in: the sidebar (a drawer below `lg`), the context bar, and the page. Only the
 * page scrolls with the document; the bar sticks.
 */
export function AppShell() {
  const { theme, setChoice } = useTheme();
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A route change moves keyboard and screen-reader users to the new page's content.
  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  return (
    <PageMetaProvider>
      <a
        href="#content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:top-2 focus-visible:left-2 focus-visible:z-50 focus-visible:rounded-sm focus-visible:bg-raised focus-visible:px-3 focus-visible:py-2 focus-visible:text-ink focus-visible:shadow-overlay"
      >
        Skip to the content
      </a>
      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-58 shrink-0 border-r border-line bg-surface lg:block">
          <SidebarNav />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <ContextBar
            theme={theme}
            onToggleTheme={() => setChoice(theme === "dark" ? "light" : "dark")}
            onOpenNav={() => setNavOpen(true)}
            onOpenPalette={() => setPaletteOpen(true)}
          />
          <main id="content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
            <Outlet />
          </main>
        </div>
      </div>

      <Dialog.Root open={navOpen} onOpenChange={setNavOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in lg:hidden" />
          <Dialog.Content
            aria-describedby=""
            className="fixed inset-y-0 left-0 z-40 w-64 max-w-[85vw] border-r border-line bg-surface shadow-overlay data-[state=closed]:animate-drawer-out data-[state=open]:animate-drawer-in lg:hidden"
          >
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <SidebarNav onNavigate={() => setNavOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} setTheme={setChoice} />
      <Toaster theme={theme} />
      <ScrollRestoration />
    </PageMetaProvider>
  );
}
