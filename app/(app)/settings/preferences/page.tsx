"use client";

import { LayerCard } from "@cloudflare/kumo/components/layer-card";
import { Checkbox } from "@cloudflare/kumo/components/checkbox";
import { Button as ButtonPrimitive } from "@cloudflare/kumo/primitives/button";
import { Monitor, Moon, Sun } from "lucide-react";
import { Label } from "@cloudflare/kumo/components/label";

import { Select } from "@/components/ui/select";
import { ThemePref, useTheme } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { EDITOR_MODES } from "@/components/kv/kv-fields";

const THEME_OPTIONS: { value: ThemePref; label: string; icon: React.ElementType }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Label className="flex items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-sm text-muted-foreground">{description}</span>
      </span>
      <Checkbox
        aria-label={label}
        checked={checked}
        onCheckedChange={onChange}
        className="mt-1 size-4 shrink-0"
      />
    </Label>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <LayerCard render={<section />} className="rounded-xl p-6 overflow-visible">
      <h2 className="mb-4 text-sm font-medium">{title}</h2>
      <div className="flex flex-col gap-4">{children}</div>
    </LayerCard>
  );
}

export default function PreferencesPage() {
  const { theme, setTheme } = useTheme();
  const { prefs, setPref, reset } = usePreferences();

  function resetAll() {
    reset();
    try {
      localStorage.removeItem("theme");
      document.cookie = "bao_ns=; path=/; max-age=0";
    } catch {
      /* ignore */
    }
    location.reload();
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4 px-4 py-6 md:px-8">
      <Section title="Theme">
        <p className="-mt-2 text-sm text-muted-foreground">
          &quot;System&quot; follows your OS setting.
        </p>
        <div className="grid grid-cols-3 gap-3">
          {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
            <ButtonPrimitive
              key={value}
              onClick={() => setTheme(value)}
              className={cn(
                "flex flex-col items-center gap-2 rounded-lg border p-4 text-sm transition-colors hover:bg-accent",
                theme === value ? "border-primary bg-accent font-medium" : "text-muted-foreground",
              )}
            >
              <Icon className="size-5" />
              {label}
            </ButtonPrimitive>
          ))}
        </div>
      </Section>

      <Section title="Secrets">
        <Toggle
          label="Reveal values by default"
          description="Show secret values un-masked when opening a secret (instead of dots)."
          checked={prefs.revealSecrets}
          onChange={(v) => setPref("revealSecrets", v)}
        />
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>
            <span className="block text-sm font-medium">Default editor</span>
            <span className="block text-sm text-muted-foreground">
              How the secret editor opens for new/edited secrets.
            </span>
          </span>
          <div className="flex max-w-full flex-wrap gap-1 rounded-md border p-0.5">
            {EDITOR_MODES.map((m) => (
              <ButtonPrimitive
                key={m.value}
                type="button"
                aria-pressed={prefs.editorMode === m.value}
                onClick={() => setPref("editorMode", m.value)}
                className={cn(
                  "rounded px-3 py-1 text-sm",
                  prefs.editorMode === m.value ? "bg-accent font-medium" : "text-muted-foreground",
                )}
              >
                {m.label}
              </ButtonPrimitive>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Notifications & refresh">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="toast-duration" className="flex-1">Toast duration</Label>
          <Select
            id="toast-duration" className="w-auto"
            value={prefs.toastDurationMs}
            onValueChange={(value) => setPref("toastDurationMs", value)}
            items={[2000, 4000, 6000, 10000].map((value) => ({ value, label: `${value / 1000} seconds` }))}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="audit-refresh" className="flex-1">Audit log refresh</Label>
          <Select
            id="audit-refresh" className="w-auto"
            value={prefs.auditRefreshMs}
            onValueChange={(value) => setPref("auditRefreshMs", value)}
            items={[5000, 10000, 30000, 0].map((value) => ({ value, label: value ? `Every ${value / 1000}s` : "Off" }))}
          />
        </div>
      </Section>

      <Section title="Local data">
        <p className="-mt-2 text-sm text-muted-foreground">
          Preferences are stored only in your browser and don&apos;t affect your
          OpenBao session.
        </p>
        <Button variant="outline" size="sm" className="self-start" onClick={resetAll}>
          Reset local preferences
        </Button>
      </Section>
    </div>
  );
}
