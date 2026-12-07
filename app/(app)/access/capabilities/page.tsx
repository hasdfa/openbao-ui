"use client";

import * as React from "react";
import { LayerCard } from "@cloudflare/kumo/components/layer-card";
import { Label } from "@cloudflare/kumo/components/label";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BaoError } from "@/lib/bao-client";
import { useCapabilities } from "@/lib/access";

export default function CapabilitiesPage() {
  const [path, setPath] = React.useState("secret/data/");
  const check = useCapabilities();

  const result = check.data?.[path.trim()];

  return (
    <div className="max-w-2xl px-4 py-6 md:px-8">
      <LayerCard>
        <header className="flex flex-col gap-1.5 p-6">
          <h2 className="font-semibold tracking-tight">Capabilities tester</h2>
          <p className="text-sm text-kumo-subtle">
            Check what your current token is allowed to do on a path
            (sys/capabilities-self).
          </p>
        </header>
        <div className="px-6 pb-6">
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (path.trim()) check.mutate([path.trim()]);
            }}
          >
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="cap-path">Path</Label>
              <Input
                id="cap-path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                className="font-mono"
                placeholder="secret/data/myapp/config"
              />
            </div>
            <Button type="submit" disabled={check.isPending}>
              {check.isPending ? "Checking…" : "Check"}
            </Button>
          </form>

          {check.isError ? (
            <p className="mt-4 text-sm text-destructive">
              {check.error instanceof BaoError
                ? check.error.errors.join(", ")
                : "Failed"}
            </p>
          ) : null}

          {result ? (
            <div className="mt-6">
              <div className="mb-2 text-sm text-muted-foreground">
                Capabilities on{" "}
                <span className="font-mono text-foreground">{path.trim()}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {result.map((c) => (
                  <span
                    key={c}
                    className={`rounded px-2 py-1 text-xs font-medium ${
                      c === "deny"
                        ? "bg-destructive/10 text-destructive"
                        : "bg-secondary text-secondary-foreground"
                    }`}
                  >
                    {c}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </LayerCard>
    </div>
  );
}
