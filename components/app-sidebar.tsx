"use client";

import { Activity, BookOpen, ExternalLink, KeyRound, LayoutDashboard, Settings, Users, X } from "lucide-react";
import { SidebarRoot, SidebarHeader } from "@cloudflare/kumo/components/sidebar";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { CommandPalette } from "@/components/command-palette";
import { Logo } from "@/components/logo";
import { NamespaceSwitcher } from "@/components/namespace-switcher";
import { SessionBar } from "@/components/session-bar";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme";
import { useCan } from "@/lib/acl";
import { useMounts } from "@/lib/kv";
import { BASE_PATH } from "@/lib/base-path";
import { useTransport } from "@/lib/transport-context";
import { cn } from "@/lib/utils";

export function AppSidebar({
  displayName,
  onNavigate,
  closeButton,
}: {
  displayName: string;
  onNavigate: () => void;
  closeButton: React.Ref<HTMLButtonElement>;
}) {
  const { hardened } = useTransport();
  const pathname = usePathname();
  const rel = pathname.replace(new RegExp(`^${BASE_PATH}`), "") || "/";
  const can = useCan();
  // sys/internal/ui/mounts lists only engines this token can use, so an app
  // developer with KV paths but no sys/mounts access still gets Secrets.
  const mounts = useMounts();
  const hasEngines = Object.keys(mounts.data ?? {}).length > 0;
  const seesSecrets = mounts.isLoading || hasEngines || can("sys/mounts");

  // capability-aware: hide what the token can't use (Access stays — the
  // Capabilities tester always works on your own token)
  // land on the first Access tab the token can actually use
  const accessHref = can("sys/policies/acl") ? "/access" : "/access/capabilities";
  const nav = [
    { href: "/", label: "Overview", icon: LayoutDashboard, show: true },
    { href: "/secrets", label: "Secrets", icon: KeyRound, show: seesSecrets },
    { href: "/guides", label: "Guides", icon: BookOpen, show: seesSecrets },
    { href: accessHref, label: "Access", icon: Users, show: true },
    { href: "/operations", label: "Operations", icon: Activity, show: can("sys/audit") },
    { href: "/settings", label: "Settings", icon: Settings, show: true },
  ].filter((n) => n.show);

  return (
    <SidebarRoot className="bg-sidebar">
      <SidebarHeader className="h-14 justify-between px-4">
        <Logo variant="horizontal" className="h-6 w-auto" />
        <div className="flex items-center">
          <Button
            ref={closeButton}
            variant="ghost"
            size="icon"
            className="size-11 md:hidden"
            aria-label="Close navigation"
            onClick={onNavigate}
          >
            <X />
          </Button>
          <ThemeToggle />
        </div>
      </SidebarHeader>

      <div className="space-y-2 border-b p-3">
        <NamespaceSwitcher />
        <CommandPalette />
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {nav.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? rel === "/" : rel.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              onClick={(e) => {
                if (!e.defaultPrevented) onNavigate();
              }}
              className={cn(
                "group/nav flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground",
              )}
            >
              <Icon
                className={cn(
                  "size-4 transition-colors",
                  active ? "text-primary" : "text-muted-foreground group-hover/nav:text-foreground",
                )}
              />
              {label}
            </Link>
          );
        })}

        {/* Escape the basePath with a plain <a> so this points at OpenBao's
            stock UI (/ui) rather than /ui2/ui. */}
        {!hardened && <a
          href="/ui"
          onClick={onNavigate}
          className="group/nav flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground transition-all duration-150 hover:bg-sidebar-accent hover:text-foreground"
        >
          <ExternalLink className="size-4 text-muted-foreground transition-colors group-hover/nav:text-foreground" />
          Classic UI
        </a>}
      </nav>

      <SessionBar displayName={displayName} />
    </SidebarRoot>
  );
}
