import { ChangePasswordSchema, type MeResponse, PASSWORD_MIN, UpdateProfileSchema } from "@magdurlar/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { ContactDetails } from "@/components/account/contact.tsx";
import { DeletePanel } from "@/components/account/delete-panel.tsx";
import { ExportPanel } from "@/components/account/export-panel.tsx";
import { SessionsPanel } from "@/components/account/sessions.tsx";
import { UsernameForm } from "@/components/account/username-form.tsx";
import { TermsPanel } from "@/components/legal/terms-panel.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox, Field, SelectField } from "@/components/ui/field.tsx";
import { Notice } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { api } from "@/lib/api.ts";
import { audio } from "@/lib/audio.ts";
import { ME_KEY, useMe } from "@/lib/auth.ts";
import { describeError } from "@/lib/errors.ts";
import { usePageTitle } from "@/lib/page-title.ts";
import { type Prefs, prefsStore, usePrefs } from "@/lib/prefs.ts";
import { useSocket } from "@/lib/socket.tsx";
import { accountStrings as t } from "@/lib/strings/account.ts";

const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });

export function ProfilePage() {
  usePageTitle("Profil");
  const me = useMe();
  const user = me.data;
  if (!user) return null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-semibold text-3xl text-fg">Profil</h1>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div className="flex gap-2">
            <dt className="text-muted">Kullanıcı adı</dt>
            <dd className="font-medium text-fg">@{user.username}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-muted">Üyelik</dt>
            <dd className="text-fg">{dateFormat.format(new Date(user.createdAt))}</dd>
          </div>
        </dl>
      </div>
      <Group id="hesap" title={t.sections.account}>
        <DisplayNameForm current={user.displayName} />
        <UsernameForm key={user.username} current={user.username} />
        <PasswordForm />
      </Group>
      <Group id="oturumlar" title={t.sections.sessions}>
        <SessionsPanel />
      </Group>
      <Group id="veriler" title={t.sections.data}>
        <ExportPanel />
        <Panel aria-labelledby="iletisim-baslik">
          <PanelTitle id="iletisim-baslik">{t.contact.title}</PanelTitle>
          <div className="mt-3">
            <ContactDetails />
          </div>
        </Panel>
        <DeletePanel username={user.username} />
      </Group>
      <Group id="yasal" title="Yasal">
        <TermsPanel />
      </Group>
      <Group id="cihaz" title={t.sections.prefs}>
        <GameplayPrefs />
      </Group>
    </div>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div id={id} className="flex flex-col gap-3">
      <p className="border-b border-line pb-2 text-sm font-medium text-muted">{title}</p>
      <div className="grid items-start gap-6 lg:grid-cols-2">{children}</div>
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
  const { socket, reconnect } = useSocket();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const change = useMutation({
    mutationFn: api.changePassword,
    onSuccess: () => {
      // The connection moves to the new session by itself; restore it if it gave up while doing so.
      if (!socket.active) reconnect();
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
      <p className="mt-1 text-sm text-muted">Şifre değişince diğer cihazlardaki oturumlar kapanır.</p>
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

/** Device-local gameplay preferences (sound, motion, vibration). Nothing here is sent to the server. */
function GameplayPrefs() {
  const prefs = usePrefs();
  const set = (patch: Partial<Prefs>) => prefsStore.set(patch);
  return (
    <Panel aria-labelledby="oyun-tercihleri-baslik" data-testid="gameplay-prefs">
      <PanelTitle id="oyun-tercihleri-baslik">Oyun tercihleri</PanelTitle>
      <p className="mt-1 text-sm text-muted">
        Bu cihazda saklanır. Oyun ses, hareket ve titreşim olmadan da tam oynanır.
      </p>
      <div className="mt-4 flex flex-col gap-4">
        <Checkbox
          label="Hamle onayı (Satranç, Dama)"
          help="Hamle önce tahtada gösterilir; Gönder demeden iletilmez."
          checked={prefs.confirmMoves}
          onChange={(e) => set({ confirmMoves: e.target.checked })}
        />
        <Checkbox
          label="Ses efektleri"
          help="Kart, taş, zar ve sıra sesleri. Müzik yoktur."
          checked={prefs.soundEnabled}
          onChange={(e) => {
            audio.unlock();
            set({ soundEnabled: e.target.checked });
          }}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ses-seviyesi" className="text-sm font-medium text-fg">
            Ses düzeyi: <span className="tabular-nums">{Math.round(prefs.volume * 100)}%</span>
          </label>
          <input
            id="ses-seviyesi"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(prefs.volume * 100)}
            disabled={!prefs.soundEnabled}
            onChange={(e) => set({ volume: Number(e.target.value) / 100 })}
            onPointerUp={() => {
              audio.unlock();
              audio.play("play");
            }}
            className="w-full accent-[var(--color-accent)]"
          />
        </div>
        <Checkbox
          label="Sıra bildirimi sesi"
          help="Sıra sana geçince kısa bir uyarı çalar."
          checked={prefs.turnSound}
          disabled={!prefs.soundEnabled}
          onChange={(e) => set({ turnSound: e.target.checked })}
        />
        <SelectField
          label="Hareket"
          hint={'Sistem ayarı "hareketi azalt" ise sistem seçeneği animasyonları kapatır.'}
          value={prefs.motion}
          onChange={(e) => set({ motion: e.target.value as Prefs["motion"] })}
        >
          <option value="system">Sistem ayarını izle</option>
          <option value="on">Animasyonlar açık</option>
          <option value="off">Animasyonlar kapalı</option>
        </SelectField>
        {typeof navigator !== "undefined" && "vibrate" in navigator ? (
          <Checkbox
            label="Titreşim"
            help="Sıran geldiğinde ve oyun bitince kısa titreşim (destekleyen cihazlarda)."
            checked={prefs.vibration}
            onChange={(e) => set({ vibration: e.target.checked })}
          />
        ) : null}
      </div>
    </Panel>
  );
}
