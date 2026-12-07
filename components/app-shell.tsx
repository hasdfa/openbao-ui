"use client";

import { Dialog } from "@cloudflare/kumo/primitives/dialog";
import { SidebarProvider } from "@cloudflare/kumo/components/sidebar";
import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import * as React from "react";

import { AppSidebar } from "@/components/app-sidebar";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { useNamespace } from "@/lib/namespace";
import { UnsavedProvider } from "@/lib/unsaved";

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
    const desktop = window.matchMedia("(min-width: 48rem)");
    const onResize = () => {
      if (desktop.matches) setNavOpen(false);
    };
    desktop.addEventListener("change", onResize);
    return () => desktop.removeEventListener("change", onResize);
  }, [navOpen]);

  const sidebar = <AppSidebar displayName={displayName} closeButton={closeButton} onNavigate={() => setNavOpen(false)} />;

  return (
    <UnsavedProvider>
      {/* Fixed to the viewport so <main> is the one scroller: the sidebar and
          the section headers stay put, and pages can size themselves with h-full. */}
      <SidebarProvider collapsible="none" className="h-dvh [--sidebar-width:15rem]!">
        {navOpen ? (
          <Dialog.Root open onOpenChange={setNavOpen}>
            <Dialog.Portal>
              <Dialog.Backdrop className="fixed inset-0 bg-foreground/40" />
              <Dialog.Popup
                id="app-navigation"
                aria-label="Navigation"
                initialFocus={closeButton}
                finalFocus={opener}
                className="fixed inset-y-0 left-0 w-60 shadow-xl"
              >
                {sidebar}
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
        ) : <div className="hidden md:flex">{sidebar}</div>}
        <div className="flex min-w-0 flex-1 flex-col">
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
      </SidebarProvider>
    </UnsavedProvider>
  );
}
