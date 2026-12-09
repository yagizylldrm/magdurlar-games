import { ChangeUsernameSchema, type MeResponse } from "@magdurlar/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Field } from "@/components/ui/field.tsx";
import { Notice } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { useT } from "@/i18n/index.ts";
import { describeAccountError } from "@/lib/account-errors.ts";
import { api } from "@/lib/api.ts";
import { ME_KEY } from "@/lib/auth.ts";

export function UsernameForm({ current }: { current: string }) {
  const { account: t } = useT();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState(current);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const change = useMutation({
    mutationFn: api.changeUsername,
    onSuccess: ({ user }) => {
      // Ignore a late response if the tab has since switched accounts.
      if (queryClient.getQueryData<MeResponse | null>(ME_KEY)?.id !== user.id) return;
      queryClient.setQueryData(ME_KEY, user);
      setUsername(user.username);
      setPassword("");
      setSaved(true);
    },
    onError: (e) => setError(describeAccountError(e)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    if (!password) return setError(t.rename.needPassword);
    if (!ChangeUsernameSchema.safeParse({ username, password }).success) return setError(t.rename.invalid);
    change.mutate({ username, password });
  };

  return (
    <Panel aria-labelledby="kullanici-adi-baslik">
      <PanelTitle id="kullanici-adi-baslik">{t.rename.title}</PanelTitle>
      <p className="mt-1 text-sm text-muted">{t.rename.help}</p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
        <Field
          label={t.rename.label}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <Field
          label={t.password}
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error ? <Notice tone="error">{error}</Notice> : null}
        {saved ? <Notice tone="success">{t.rename.done}</Notice> : null}
        <Button type="submit" busy={change.isPending} className="self-start">
          {t.rename.submit}
        </Button>
      </form>
    </Panel>
  );
}
