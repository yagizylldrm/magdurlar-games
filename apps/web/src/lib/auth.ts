import type { MeResponse } from "@magdurlar/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api.ts";
import { AppError } from "./errors.ts";

export const ME_KEY = ["me"] as const;

/** The signed-in user, or null when signed out. */
export function useMe() {
  return useQuery<MeResponse | null>({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return (await api.me()).user;
      } catch (error) {
        if (error instanceof AppError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
    retry: (count, error) => !(error instanceof AppError) && count < 2,
  });
}

/** Only same-site relative paths are accepted as post-login destinations. */
export function safeNextPath(raw: string | null): string | null {
  if (!raw?.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  return raw;
}
