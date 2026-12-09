import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";

export const LEGAL_STATUS_KEY = ["legal-status"] as const;

/** The signed-in account's terms status. Failing to load it never blocks anything. */
export function useLegalStatus() {
  return useQuery({ queryKey: LEGAL_STATUS_KEY, queryFn: api.legalStatus, staleTime: 60_000, retry: false });
}
