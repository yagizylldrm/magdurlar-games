import { ChangePasswordSchema, type MeResponse, PASSWORD_MIN, UpdateProfileSchema } from "@magdurlar/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Field } from "@/components/ui/field.tsx";
import { Notice } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { api } from "@/lib/api.ts";
import { ME_KEY, useMe } from "@/lib/auth.ts";
import { describeError } from "@/lib/errors.ts";
import { usePageTitle } from "@/lib/page-title.ts";

const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });

export function ProfilePage() {
  usePageTitle("Profil");
  const me = useMe();
  const user = me.data;
  if (!user) return null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-3xl text-cream-50">Profil</h1>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div className="flex gap-2">
            <dt className="text-cream-500">Kullanıcı adı</dt>
            <dd className="font-medium text-cream-100">@{user.username}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-cream-500">Üyelik</dt>
            <dd className="text-cream-100">{dateFormat.format(new Date(user.createdAt))}</dd>
          </div>
        </dl>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <DisplayNameForm current={user.displayName} />
        <PasswordForm />
      </div>
    </div>
  );
}

function DisplayNameForm({ current }: { current: string }) {
  const queryClient = useQueryClient();
  const [displayName, setDisplayName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const update = useMutation({
    mutationFn: api.updateProfile,
    onSuccess: ({ user }) => {
      // Ignore a late response if the tab has since switched accounts.
      const current = queryClient.getQueryData<MeResponse | null>(ME_KEY);
      if (current?.id !== user.id) return;
      queryClient.setQueryData(ME_KEY, user);
      setSaved(true);
    },
    onError: (e) => setError(describeError(e)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    if (!UpdateProfileSchema.safeParse({ displayName }).success) {
      setError("Görünen ad 1–32 karakter olmalı; harf, rakam, boşluk ve temel noktalama kullanılabilir.");
      return;
    }
    update.mutate({ displayName });
  };

  return (
    <Panel aria-labelledby="gorunen-ad-baslik">
      <PanelTitle id="gorunen-ad-baslik">Görünen ad</PanelTitle>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
        <Field
          label="Görünen ad"
          name="displayName"
          autoComplete="nickname"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          error={error}
          hint="Masada ve lobide diğer oyunculara bu ad görünür."
        />
        {saved ? <Notice tone="success">Görünen ad güncellendi.</Notice> : null}
        <Button type="submit" busy={update.isPending} className="self-start">
          Kaydet
        </Button>
      </form>
    </Panel>
  );
}

function PasswordForm() {
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const change = useMutation({
    mutationFn: api.changePassword,
    onSuccess: () => {
      setSaved(true);
      setCurrent("");
      setNew("");
    },
    onError: (e) => setError(describeError(e)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    if (!ChangePasswordSchema.safeParse({ currentPassword, newPassword }).success) {
      setError(`Mevcut şifrenizi girin; yeni şifre en az ${PASSWORD_MIN} karakter olmalı.`);
      return;
    }
    change.mutate({ currentPassword, newPassword });
  };

  return (
    <Panel aria-labelledby="sifre-baslik">
      <PanelTitle id="sifre-baslik">Şifre değiştir</PanelTitle>
      <p className="mt-1 text-sm text-cream-500">Şifre değişince diğer cihazlardaki oturumlar kapanır.</p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
        <Field
          label="Mevcut şifre"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <Field
          label="Yeni şifre"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint={`En az ${PASSWORD_MIN} karakter.`}
          value={newPassword}
          onChange={(e) => setNew(e.target.value)}
        />
        {error ? <Notice tone="error">{error}</Notice> : null}
        {saved ? <Notice tone="success">Şifreniz değiştirildi.</Notice> : null}
        <Button type="submit" busy={change.isPending} className="self-start">
          Şifreyi değiştir
        </Button>
      </form>
    </Panel>
  );
}
