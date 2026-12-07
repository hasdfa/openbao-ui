"use client";

import {
  Activity,
  KeyRound,
  LayoutDashboard,
  Moon,
  Search,
  Settings as SettingsIcon,
  Shield,
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { CommandPalette as Palette } from "@cloudflare/kumo/components/command-palette";
import { Dialog as Modal } from "@cloudflare/kumo/primitives/dialog";

import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/theme";
import { BASE_PATH } from "@/lib/base-path";
import { useMounts } from "@/lib/kv";
import { secretsHref } from "@/lib/secrets-href";
import { useUnsavedGuard } from "@/lib/unsaved";

type Command = {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
};

export function CommandPalette() {
  const router = useRouter();
  const guard = useUnsavedGuard();
  const { toggle } = useTheme();
  const { data: mounts } = useMounts();
  const [open, setOpen] = React.useState(false);
  const origin = React.useRef<HTMLElement | null>(null);
  const show = React.useCallback(() => {
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
  }, []);

  // global ⌘K / Ctrl+K
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (!open && document.querySelector('[role="dialog"]:not(#app-navigation)')) return;
        e.preventDefault();
        if (open) setOpen(false);
        else show();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, show]);

  const go = React.useCallback(
    (href: string) => () => {
      setOpen(false);
      if (window.location.pathname.replace(/\/$/, "") === (BASE_PATH + href).replace(/\/$/, "")) return;
      guard(() => router.push(href));
    },
    [guard, router],
  );

  const commands = React.useMemo<Command[]>(() => {
    const nav: Command[] = [
      { id: "overview", label: "Overview", icon: <LayoutDashboard />, run: go("/") },
      { id: "secrets", label: "Secrets", icon: <KeyRound />, run: go("/secrets") },
      { id: "policies", label: "Access · Policies", icon: <Shield />, run: go("/access") },
      { id: "auth", label: "Access · Auth Methods", icon: <Shield />, run: go("/access/auth") },
      { id: "identity", label: "Access · Identity", icon: <Shield />, run: go("/access/identity") },
      { id: "mfa", label: "Access · MFA", icon: <Shield />, run: go("/access/mfa") },
      { id: "capabilities", label: "Access · Capabilities", icon: <Shield />, run: go("/access/capabilities") },
      { id: "tokens", label: "Access · Tokens", icon: <Shield />, run: go("/access/tokens") },
      { id: "leases", label: "Access · Leases", icon: <Shield />, run: go("/access/leases") },
      { id: "ops-status", label: "Operations · Status", icon: <Activity />, run: go("/operations") },
      { id: "ops-audit", label: "Operations · Audit", icon: <Activity />, run: go("/operations/audit") },
      { id: "ops-quotas", label: "Operations · Quotas", icon: <Activity />, run: go("/operations/quotas") },
      { id: "ops-plugins", label: "Operations · Plugins", icon: <Activity />, run: go("/operations/plugins") },
      { id: "settings", label: "Settings · Profile", icon: <SettingsIcon />, run: go("/settings") },
      { id: "settings-prefs", label: "Settings · Preferences", icon: <SettingsIcon />, run: go("/settings/preferences") },
      { id: "settings-ns", label: "Settings · Namespaces", icon: <SettingsIcon />, run: go("/settings/namespaces") },
      { id: "theme", label: "Toggle dark mode", icon: <Moon />, run: () => { toggle(); setOpen(false); } },
    ];
    const kvMounts = Object.keys(mounts ?? {}).map((path) => {
      const name = path.replace(/\/$/, "");
      return {
        id: `mount-${name}`,
        label: `Open engine ${path}`,
        hint: "secrets",
        icon: <KeyRound />,
        run: go(secretsHref(name)),
      } satisfies Command;
    });
    return [...nav, ...kvMounts];
  }, [go, toggle, mounts]);

  return (
    <>
      <Button variant="outline" onClick={show} className="w-full justify-start">
        <Search className="size-4" />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="rounded border bg-muted px-1.5 font-sans text-[10px]">⌘K</kbd>
      </Button>
      <Modal.Root open={open} onOpenChange={setOpen}>
        <Modal.Portal>
          <Modal.Backdrop className="fixed inset-0 bg-foreground/40" />
          <Modal.Popup finalFocus={origin} className="fixed top-[10vh] left-1/2 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 rounded-lg bg-kumo-base shadow-xl">
            <Modal.Title className="sr-only">Command palette</Modal.Title>
            <Palette.Panel
              items={commands}
              itemToStringValue={(command) => command.label}
              filter={(command, query) => command.label.toLowerCase().includes(query.toLowerCase())}
            >
              <Palette.Input
                aria-label="Jump to"
                placeholder="Jump to…"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    setOpen(false);
                  }
                }}
              />
              <Palette.List>
                <Palette.Empty>No matches</Palette.Empty>
                <Palette.Results className="space-y-0">
                  {(command: Command) => (
                    <Palette.Item key={command.id} value={command} onClick={command.run} className="[&_svg]:size-4">
                      {command.icon}
                      <span className="flex-1">{command.label}</span>
                      {command.hint && <span className="text-xs text-kumo-subtle">{command.hint}</span>}
                    </Palette.Item>
                  )}
                </Palette.Results>
              </Palette.List>
            </Palette.Panel>
          </Modal.Popup>
        </Modal.Portal>
      </Modal.Root>
    </>
  );
}
