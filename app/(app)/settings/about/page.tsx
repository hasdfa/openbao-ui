"use client";

import { LayerCard } from "@cloudflare/kumo/components/layer-card";
import { ExternalLink } from "lucide-react";

import { Logo } from "@/components/logo";
import { useSealStatus } from "@/lib/system";

const LINKS = [
  { label: "Source repository", href: "https://github.com/hasdfa/openbao-ui" },
  { label: "OpenBao documentation", href: "https://openbao.org/docs/" },
  { label: "OpenBao API", href: "https://openbao.org/api-docs/" },
  { label: "Brand guidelines", href: "https://openbao.org/community/policies/brand" },
];

export default function AboutPage() {
  const seal = useSealStatus();
  const revision = process.env.NEXT_PUBLIC_BUILD_REVISION;

  return (
    <div className="max-w-2xl px-4 py-6 md:px-8">
      <LayerCard className="rounded-xl p-8 overflow-visible">
        <Logo variant="vertical" className="mx-auto mb-6 h-24 w-auto" />
        <dl className="mx-auto grid max-w-sm grid-cols-2 gap-y-2 text-sm">
          <dt className="text-muted-foreground">OpenBao</dt>
          <dd className="font-mono">{seal.data?.version ?? "…"}</dd>
          <dt className="text-muted-foreground">Seal type</dt>
          <dd className="font-mono">{seal.data?.type ?? "…"}</dd>
          <dt className="text-muted-foreground">UI</dt>
          <dd className="font-mono">openbao-ui 0.1.0</dd>
          {revision && /^[0-9a-f]{7,40}$/i.test(revision) ? (
            <>
              <dt className="text-muted-foreground">Build</dt>
              <dd className="font-mono" title={revision}>{revision.slice(0, 12)}</dd>
            </>
          ) : null}
        </dl>

        <div className="mt-6 flex flex-col items-center gap-1">
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              {l.label} <ExternalLink className="size-3" />
            </a>
          ))}
        </div>
      </LayerCard>
    </div>
  );
}
