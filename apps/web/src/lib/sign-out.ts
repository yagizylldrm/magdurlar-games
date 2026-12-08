import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "./api.ts";
import { ME_KEY } from "./auth.ts";
import { AppError, describeError } from "./errors.ts";

/** Sign out this device. A 401 means the session is already gone, which is the same outcome. */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const signedOut = () => {
    queryClient.clear();
    queryClient.setQueryData(ME_KEY, null);
    void navigate("/", { replace: true });
  };
  const logout = useMutation({
    mutationFn: api.logout,
    onMutate: () => setError(null),
    onSuccess: signedOut,
    onError: (e) => {
      if (e instanceof AppError && e.status === 401) signedOut();
      else setError(`Çıkış yapılamadı: ${describeError(e)}`);
    },
  });
  return { run: () => logout.mutate(), pending: logout.isPending, error };
}
