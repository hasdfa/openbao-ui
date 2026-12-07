"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import * as React from "react";

import { AppSidebar } from "@/components/app-sidebar";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { trapDialogTab } from "@/components/ui/dialog";
import { useNamespace } from "@/lib/namespace";
import { UnsavedProvider } from "@/lib/unsaved";
import { cn } from "@/lib/utils";

export function AppShell({
  displayName,
  children,
}: {
  displayName: string;
  children: React.ReactNode;
}) {
  const [navOpen, setNavOpen] = React.useState(false);
  const pathname = usePathname();
  const [previousPath, setPreviousPath] = React.useState(pathname);
  if (previousPath !== pathname) {
    setPreviousPath(pathname);
    setNavOpen(false);
  }
  const { namespace } = useNamespace();

  const opener = React.useRef<HTMLButtonElement>(null);
  const closeButton = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!navOpen) return;
    closeButton.current?.focus();
    const desktop = window.matchMedia("(min-width: 48rem)");
    const onResize = () => {
      if (desktop.matches) setNavOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector('[aria-modal="true"]:not(#app-navigation)')) {
        setNavOpen(false);
      }
    };
    desktop.addEventListener("change", onResize);
    document.addEventListener("keydown", onEscape);
    const trigger = opener.current;
    return () => {
      desktop.removeEventListener("change", onResize);
      document.removeEventListener("keydown", onEscape);
      if (!desktop.matches) trigger?.focus();
    };
  }, [navOpen]);

  function onDrawerKey(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!navOpen || (e.target as HTMLElement).closest('[role="dialog"]') !== e.currentTarget) return;
    trapDialogTab(e);
  }

  return (
    <UnsavedProvider>
      {/* Fixed to the viewport so <main> is the one scroller: the sidebar and
          the section headers stay put, and pages can size themselves with h-full. */}
      <div className="flex h-dvh">
        {/* Both stay mounted on mobile so the drawer can slide both ways; closed,
            they are invisible and inert rather than removed. */}
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          className={cn(
            "fixed inset-0 z-40 bg-foreground/40 transition-opacity ease-out md:hidden",
            navOpen ? "opacity-100 duration-300" : "pointer-events-none opacity-0 duration-200",
          )}
          onClick={() => setNavOpen(false)}
        />
        <div
          id="app-navigation"
          role={navOpen ? "dialog" : undefined}
          aria-label={navOpen ? "Navigation" : undefined}
          aria-modal={navOpen || undefined}
          onKeyDown={onDrawerKey}
          className={cn(
            // Resting state is `translate: none`, never translate-x-0: any translate
            // makes this the containing block for fixed children, and the ⌘K
            // palette and dialogs opened from the sidebar would be boxed inside it.
            "fixed inset-y-0 left-0 z-50 flex h-dvh w-60 shrink-0 flex-col ease-[var(--ease-drawer)] md:visible md:static md:h-auto md:translate-none md:transition-none",
            navOpen
              ? "translate-none shadow-xl transition-[translate] duration-300 md:shadow-none"
              : "invisible -translate-x-full transition-[translate,visibility] duration-200",
          )}
        >
          <AppSidebar displayName={displayName} closeButton={closeButton} onNavigate={() => setNavOpen(false)} />
        </div>
        <div inert={navOpen} className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 items-center gap-2 border-b bg-background px-3 md:hidden">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11"
              ref={opener}
              aria-label="Open navigation"
              aria-controls="app-navigation"
              aria-expanded={navOpen}
              onClick={() => setNavOpen(true)}
            >
              <Menu />
            </Button>
            <Logo variant="horizontal" className="h-5 w-auto" />
          </header>
          {/* Remount on namespace switch: selections, drafts and forms belong to one
              namespace and must never carry over into another. */}
          <main key={namespace} className="min-h-0 min-w-0 flex-1 overflow-auto">
            {children}
          </main>
        </div>
      </div>
    </UnsavedProvider>
  );
}
