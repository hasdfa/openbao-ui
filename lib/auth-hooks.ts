"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_BASE } from "@/lib/base-path";
import { readApiJson } from "@/lib/bao-client";

export type Session = {
  displayName: string;
  policies: string[];
  ttl: number;
  renewable: boolean;
};

export function useSession() {
  return useQuery({
    queryKey: ["session"],
    queryFn: async (): Promise<Session | null> => {
      const res = await fetch(`${API_BASE}/auth/session`);
      if (res.status === 401) return null;
      return readApiJson<Session>(res);
    },
    // keep ttl reasonably fresh
    refetchInterval: 60_000,
  });
}

export function useRenew() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Token renewed" },
    mutationFn: async () => {
      const res = await fetch(`${API_BASE}/auth/renew`, { method: "POST" });
      return readApiJson<{ ttl: number }>(res);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["session"] }),
  });
}
