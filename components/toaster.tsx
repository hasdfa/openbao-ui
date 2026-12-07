"use client";

import { Toasty, useKumoToastManager } from "@cloudflare/kumo/components/toast";
import { useEffect } from "react";

import { usePreferences } from "@/lib/preferences";
import { toast } from "@/lib/toast";

function ToastListener() {
  const { add } = useKumoToastManager();
  const { prefs } = usePreferences();

  useEffect(() => toast.subscribe(({ kind, message }) => {
    add({ title: message, variant: kind, timeout: prefs.toastDurationMs });
  }), [add, prefs.toastDurationMs]);
  return null;
}

export function Toaster() {
  return <Toasty><ToastListener /></Toasty>;
}
