import type { GameStateMessage } from "@magdurlar/shared";
import { useState } from "react";
import { GameArt } from "@/components/art/game-art.tsx";
import { BrandMark, Wordmark } from "@/components/brand.tsx";
import { GameHeader } from "@/components/game/game-header.tsx";
import { GameResult } from "@/components/game/game-result.tsx";
import { GameStage } from "@/components/game/game-stage.tsx";
import { PlayerStrip } from "@/components/game/player-seat.tsx";
import { ProgressMeter, ScorePanel } from "@/components/game/score-panel.tsx";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Checkbox, Field, Radio, SelectField } from "@/components/ui/field.tsx";
import { CrownIcon } from "@/components/ui/icons.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states.tsx";
import { PresenceDot, StatusLabel } from "@/components/ui/status.tsx";
import { Surface } from "@/components/ui/surface.tsx";
import { BottomNav, TopNav } from "@/components/ui/tabs-nav.tsx";
import { ToastProvider, useToast } from "@/components/ui/toast.tsx";
import { Tooltip } from "@/components/ui/tooltip.tsx";

/** Local-only design-system showcase. Registered in main.tsx only when import.meta.env.DEV. */
const GAMES = [
  ["pisti", "Pişti"],
  ["satranc", "Satranç"],
  ["dama", "Türk Daması"],
  ["tavla", "Tavla"],
  ["okey", "Okey"],
  ["okey-101", "101 Okey"],
  ["ihaleli-batak", "İhaleli Batak"],
  ["esli-batak", "Eşli Batak"],
] as const;

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-5">
      <h2 className="text-2xl">{title}</h2>
      {children}
    </section>
  );
}

function Demo() {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const toast = useToast();
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-14 px-5 py-10">
      <header className="flex flex-col gap-2">
        <p className="text-sm text-muted">Tasarım sistemi · yalnızca yerel</p>
        <h1 className="text-4xl">Mağdurlar Games arayüz kitabı</h1>
      </header>

      <Section id="marka" title="Marka">
        <div className="flex flex-wrap items-center gap-10">
          <div className="flex flex-wrap items-center gap-3">
            <BrandMark className="size-16" title="Mağdurlar Games" />
            <Wordmark className="text-3xl sm:text-4xl" withGames />
          </div>
          <div className="flex items-center gap-4">
            {["size-12", "size-8", "size-6", "size-4"].map((s) => (
              <BrandMark key={s} className={s} />
            ))}
          </div>
          <div className="rounded-lg bg-paper p-5">
            <div className="flex items-center gap-3 text-ink">
              <BrandMark className="size-10" />
              <span className="text-2xl font-black tracking-tight">Mağdurlar</span>
            </div>
          </div>
        </div>
      </Section>

      <Section id="oyunlar" title="Oyun illüstrasyonları">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {GAMES.map(([id, name]) => (
            <figure key={id} className="flex flex-col gap-2">
              <div className="rounded-lg bg-surface p-3">
                <GameArt id={id} className="w-full" />
              </div>
              <figcaption className="text-sm font-semibold">{name}</figcaption>
            </figure>
          ))}
        </div>
      </Section>

      <Section id="tipografi" title="Tipografi">
        <Surface className="flex flex-col gap-3">
          <p className="text-5xl font-black tracking-tight">Mağdurlar 900</p>
          <h1 className="text-3xl">Ana başlık · 700</h1>
          <h2 className="text-xl">İkincil başlık · 600</h2>
          <p className="font-medium">Kontrol metni · 500</p>
          <p className="text-secondary">Gövde metni · 400. Şu çığlık, öğle güneşi: ğüşiöç ĞÜŞİÖÇ ı İ.</p>
          <p className="text-sm text-muted">Etiket ve yardımcı metin · muted</p>
          <p className="text-sm text-subtle">Üçüncül bilgi · subtle</p>
          <p className="tabular-nums text-2xl">Oda KX7Q2M · 1.204 · 0.986 · 8/8</p>
        </Surface>
      </Section>

      <Section id="dugmeler" title="Düğmeler">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Masa kur</Button>
          <Button variant="secondary">Kodla katıl</Button>
          <Button variant="ghost">Vazgeç</Button>
          <Button variant="danger">Odadan ayrıl</Button>
          <Button variant="link">Daha fazla bilgi</Button>
          <Button size="lg">Büyük</Button>
          <Button size="sm">Küçük</Button>
          <Button disabled>Devre dışı</Button>
          <Button busy>Bekleniyor</Button>
          <Tooltip text="Yönetici">
            <Button variant="secondary" size="icon" aria-label="Yönetici">
              <CrownIcon />
            </Button>
          </Tooltip>
        </div>
      </Section>

      <Section id="formlar" title="Formlar">
        <Surface className="grid gap-5 md:grid-cols-2">
          <Field label="Kullanıcı adı" hint="3–20 karakter" placeholder="ornek_kullanici" />
          <Field label="Parola" type="password" error="Parola en az 10 karakter olmalı." defaultValue="kisa" />
          <SelectField label="Oyun">
            {GAMES.map(([id, name]) => (
              <option key={id}>{name}</option>
            ))}
          </SelectField>
          <Field label="Devre dışı" disabled defaultValue="Değiştirilemez" />
          <fieldset className="flex flex-col">
            <legend className="mb-1 text-sm font-medium">Görünürlük</legend>
            <Radio name="vis" label="Özel oda" help="Yalnızca kodu bilenler" defaultChecked />
            <Radio name="vis" label="Herkese açık" />
          </fieldset>
          <fieldset className="flex flex-col">
            <legend className="mb-1 text-sm font-medium">Seçenekler</legend>
            <Checkbox label="Sesi aç" defaultChecked />
            <Checkbox label="Hareket efektleri" help="Sistem tercihine saygı duyar" />
            <Checkbox label="Devre dışı" disabled />
          </fieldset>
        </Surface>
      </Section>

      <Section id="durum" title="Durum göstergeleri ve bildirimler">
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <StatusLabel tone="success">Hazır</StatusLabel>
          <StatusLabel tone="warning">Bekliyor</StatusLabel>
          <StatusLabel tone="danger">Bağlantı koptu</StatusLabel>
          <StatusLabel tone="info">Sıra sende</StatusLabel>
          <PresenceDot online label="çevrim içi" />
          <PresenceDot online={false} label="bağlantı koptu" />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Notice>Oda kodunu arkadaşlarınla paylaş.</Notice>
          <Notice tone="success">Profil güncellendi.</Notice>
          <Notice tone="warning">Taş almak zorunlu.</Notice>
          <Notice tone="error">Kullanıcı adı veya parola hatalı.</Notice>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => toast("success", "Oda kodu kopyalandı")}>
            Bildirim göster
          </Button>
          <Button variant="secondary" onClick={() => toast("danger", "Bağlantı kesildi, yeniden deneniyor")}>
            Hata bildirimi
          </Button>
        </div>
      </Section>

      <Section id="avatar" title="Oyuncu avatarları">
        <div className="flex flex-wrap items-center gap-4">
          {["Yağız", "Ela Demir", "çağla", "İsmail K.", "Ömer", "Şule_Y"].map((n) => (
            <div key={n} className="flex items-center gap-3">
              <Avatar name={n} />
              <div>
                <p className="text-sm font-semibold">{n}</p>
                <PresenceDot online={n.length % 2 === 0} label={n.length % 2 === 0 ? "çevrim içi" : "bağlantı koptu"} />
              </div>
            </div>
          ))}
          <Avatar name="Uzun Kullanıcı Adı" size="lg" />
          <Avatar name="x" size="sm" />
        </div>
      </Section>

      <GameShellDemo />
      <Section id="kabuk" title="Gezinme">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-4 py-2">
            <div className="flex items-center gap-2">
              <BrandMark className="size-7" />
              <Wordmark className="text-lg" />
            </div>
            <TopNav />
            <Avatar name="Yağız" size="sm" />
          </div>
          <div className="max-w-sm overflow-hidden rounded-lg">
            <BottomNav />
          </div>
        </div>
      </Section>

      <Section id="yuzeyler" title="Yüzeyler ve durumlar">
        <div className="grid gap-4 md:grid-cols-3">
          <Surface>
            <h3 className="text-lg">Yüzey</h3>
            <p className="mt-1 text-sm text-secondary">Çerçevesiz, tek düzey gruplama.</p>
          </Surface>
          <Surface>
            <EmptyState title="Açık masa yok" action={<Button size="sm">Masa kur</Button>}>
              İlk masayı sen kur; arkadaşların kodla katılsın.
            </EmptyState>
          </Surface>
          <Surface>
            <ErrorState onRetry={() => undefined}>Oda listesi alınamadı.</ErrorState>
          </Surface>
        </div>
        <div className="flex flex-col gap-3 rounded-lg bg-surface p-5">
          <Spinner />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-2/3" />
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Diyalog aç
          </Button>
          <Button variant="secondary" onClick={() => setSheet(true)}>
            Alt sayfa aç
          </Button>
        </div>
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title="Kodla katıl"
          description="Arkadaşının paylaştığı 6 karakterlik kodu gir."
        >
          <div className="flex flex-col gap-4">
            <Field label="Oda kodu" placeholder="KX7Q2M" className="tabular-nums uppercase" />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Vazgeç
              </Button>
              <Button onClick={() => setOpen(false)}>Katıl</Button>
            </div>
          </div>
        </Dialog>
        <Dialog variant="sheet" open={sheet} onClose={() => setSheet(false)} title="Masa kur">
          <div className="flex flex-col gap-4">
            <SelectField label="Oyun">
              {GAMES.map(([id, name]) => (
                <option key={id}>{name}</option>
              ))}
            </SelectField>
            <Button size="lg" onClick={() => setSheet(false)}>
              Masayı aç
            </Button>
          </div>
        </Dialog>
      </Section>
    </div>
  );
}

const DEMO_MEMBERS = [
  ["u1", "ayse", "Ayşe Yılmaz", 0, true],
  ["u2", "burak", "Burak Kaya", 1, true],
  ["u3", "cem", "Cem Demir", 2, true],
  ["u4", "deniz", "Uzun İsimli Oyuncu Çağlayan", 3, false],
] as const;
const DEMO_ROOM = {
  name: "Cuma akşamı masası",
  code: "K7M2QX",
  teams: [0, 1, 0, 1],
  members: DEMO_MEMBERS.map(([userId, username, displayName, seat, online]) => ({
    userId,
    username,
    displayName,
    seat,
    ready: true,
    online,
  })),
};

function GameShellDemo() {
  const message: GameStateMessage = {
    gameSessionId: "s",
    gameId: "esli-batak",
    startedAt: "",
    version: 1,
    status: "COMPLETED",
    seat: 0,
    players: [],
    view: null,
    outcome: { winnerSeats: [0, 2], scores: { 0: 412, 1: 305, 2: 412, 3: 305 } },
  };
  const names = (seat: number) => DEMO_MEMBERS[seat]?.[2] ?? "?";
  return (
    <Section id="oyun-iskeleti" title="Oyun iskeleti">
      <div className="flex flex-col gap-4" data-testid="shell-demo">
        <GameHeader room={DEMO_ROOM} game={undefined} />
        <GameStage
          board={
            <div className="grid aspect-4/3 place-items-center rounded-lg bg-table text-secondary">Oyun tahtası</div>
          }
          aside={
            <>
              <PlayerStrip room={DEMO_ROOM} myId="u1" turnUserId="u2" scores={{ 0: 412, 1: 305, 2: 412, 3: 305 }} />
              <ProgressMeter label="Hedef puan" value={412} max={500} />
              <ScorePanel title="Puan tablosu" summary="Takım 1: 412 · Takım 2: 305" defaultOpen>
                <p className="text-sm text-secondary">El dökümü burada açılır.</p>
              </ScorePanel>
            </>
          }
        />
        <GameResult message={message} nameOf={names} room={DEMO_ROOM} />
        <div className="flex flex-wrap gap-3">
          <button type="button" className="play-target size-16 rounded-lg bg-table" data-legal="true">
            Yasal
          </button>
          <button type="button" className="play-target size-16 rounded-lg bg-table" data-selected="true">
            Seçili
          </button>
          <button type="button" className="play-target size-16 rounded-lg bg-table" disabled>
            Kapalı
          </button>
        </div>
      </div>
    </Section>
  );
}

export function DesignPage() {
  return (
    <ToastProvider>
      <Demo />
    </ToastProvider>
  );
}
