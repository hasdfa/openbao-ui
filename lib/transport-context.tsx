"use client";

import { createContext, useContext, useSyncExternalStore } from "react";

export const TransportContext = createContext<{ hardened: boolean; apiOrigin: string | null; raw: boolean }>({
  hardened: false, apiOrigin: null, raw: false,
});

export function useTransport() {
  return useContext(TransportContext);
}

const subscribe = () => () => {};

export function useIntegrationOrigin() {
  const { hardened, apiOrigin } = useTransport();
  const origin = useSyncExternalStore(subscribe, () => window.location.origin, () => null);
  return hardened ? apiOrigin : origin;
}
