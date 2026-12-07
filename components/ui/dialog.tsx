"use client";

import { Dialog as KumoDialog } from "@cloudflare/kumo/components/dialog";
import { X } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const CloseContext = React.createContext<(() => void) | null>(null);

function useDialogClose(fallback: () => void) {
  return React.useContext(CloseContext) ?? fallback;
}

export function Dialog({
  open,
  onClose,
  children,
  className,
  dismissible = true,
  dirty = false,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  /** false while work is in flight: Esc, the backdrop and the X do nothing. */
  dismissible?: boolean;
  /** Unsaved input: a stray Esc or backdrop click must not throw it away. X and Cancel still close. */
  dirty?: boolean;
}) {
  const close = () => {
    if (dismissible) onClose();
  };

  return (
    <KumoDialog.Root open={open} onOpenChange={(next, details) => {
      if (!next && dismissible && !dirty) onClose();
      else details.cancel();
    }}>
      <CloseContext.Provider value={close}>
        <KumoDialog size="lg" className={cn("w-[calc(100%-2rem)] p-6", className)}>
          {children}
        </KumoDialog>
      </CloseContext.Provider>
    </KumoDialog.Root>
  );
}

export function DialogHeader({
  title,
  description,
  onClose,
}: {
  title: string;
  description?: React.ReactNode;
  onClose?: () => void;
}) {
  const close = React.useContext(CloseContext) ?? onClose;
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <KumoDialog.Title className="text-lg font-semibold text-balance">
          {title}
        </KumoDialog.Title>
        {description ? (
          <KumoDialog.Description className="mt-1 text-sm text-muted-foreground text-pretty">{description}</KumoDialog.Description>
        ) : null}
      </div>
      {onClose ? (
        <Button
          variant="ghost"
          size="icon"
          type="button"
          onClick={close}
          className="-mr-2 -mt-1 size-8 text-muted-foreground"
          aria-label="Close"
        >
          <X className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}

export function DialogCancel({
  onClose,
  disabled,
  children = "Cancel",
}: {
  onClose: () => void;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  const close = useDialogClose(onClose);
  return (
    <Button type="button" variant="outline" onClick={close} disabled={disabled}>
      {children}
    </Button>
  );
}
