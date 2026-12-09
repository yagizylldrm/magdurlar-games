import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { msg } from "@/i18n/index.ts";
import { api } from "./api.ts";
import { ME_KEY } from "./auth.ts";
import { AppError, describeError } from "./errors.ts";
import { useSocket } from "./socket.tsx";

/** Sign out this device. A 401 means the session is already gone, which is the same outcome. */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { socket, reconnect } = useSocket();
  const [error, setError] = useState<string | null>(null);
  const signedOut = () => {
    queryClient.clear();
    queryClient.setQueryData(ME_KEY, null);
    void navigate("/", { replace: true });
  };
  const logout = useMutation({
    mutationFn: api.logout,
    // Our own "session ended" notice must not overtake the answer and send us to the sign-in page.
    onMutate: () => {
      setError(null);
      socket.disconnect();
    },
    onSuccess: signedOut,
    onError: (e) => {
      if (e instanceof AppError && e.status === 401) signedOut();
      else {
        setError(msg().app.signOutFailed(describeError(e)));
        reconnect();
      }
    },
  });
  return { run: () => logout.mutate(), pending: logout.isPending, error };
}
