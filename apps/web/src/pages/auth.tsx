import { LoginSchema, PASSWORD_MIN, RegisterSchema, USERNAME_MAX, USERNAME_MIN } from "@magdurlar/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { HeroArt } from "@/components/art/hero-art.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field } from "@/components/ui/field.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { api } from "@/lib/api.ts";
import { ME_KEY, safeNextPath, useMe } from "@/lib/auth.ts";
import { describeError, errorCode } from "@/lib/errors.ts";
import { usePageTitle } from "@/lib/page-title.ts";

const USERNAME_HINT = `${USERNAME_MIN}–${USERNAME_MAX} karakter: küçük harf (a–z), rakam, alt çizgi ve nokta.`;

function AuthCard({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl sm:text-4xl">{title}</h1>
          <p className="text-secondary">{intro}</p>
        </div>
        <div>{children}</div>
      </div>
      <HeroArt className="mx-auto hidden w-full max-w-lg lg:block" />
    </div>
  );
}
const REASON_TEXT: Record<string, string> = {
  sure: "Oturumunuzun süresi doldu. Lütfen yeniden giriş yapın.",
  cikis: "Oturumunuz kapatıldı. Lütfen yeniden giriş yapın.",
};

export function LoginPage() {
  usePageTitle("Giriş yap");
  const me = useMe();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const next = safeNextPath(params.get("sonra")) ?? "/lobi";
  const reason = REASON_TEXT[params.get("neden") ?? ""];

  const login = useMutation({
    mutationFn: api.login,
    onSuccess: async ({ user }) => {
      // A signed-out /api/me still in flight must not overwrite the new session with null.
      await queryClient.cancelQueries({ queryKey: ME_KEY });
      queryClient.setQueryData(ME_KEY, user);
      void navigate(next, { replace: true });
    },
    onError: (error) => setFormError(describeError(error)),
  });

  if (me.data && !login.isPending) return <Navigate to={next} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = LoginSchema.safeParse({ username, password });
    if (!parsed.success) {
      setFormError("Kullanıcı adı ve şifrenizi kontrol edin.");
      return;
    }
    login.mutate({ username, password });
  };

  return (
    <AuthCard
      title="Giriş yap"
      intro={
        <>
          Hesabın yok mu?{" "}
          <Link to="/kayit" className="text-accent underline underline-offset-4">
            Kayıt ol
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {reason ? <Notice>{reason}</Notice> : null}
        <Field
          label="Kullanıcı adı"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
        />
        <Field
          label="Şifre"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {formError ? <Notice tone="error">{formError}</Notice> : null}
        <Button type="submit" size="lg" busy={login.isPending}>
          Giriş yap
        </Button>
      </form>
    </AuthCard>
  );
}

type RegisterField = "username" | "displayName" | "password" | "inviteCode";

const FIELD_ERROR: Record<RegisterField, string> = {
  username: USERNAME_HINT,
  displayName: "Görünen ad 1–32 karakter olmalı; harf, rakam, boşluk ve temel noktalama kullanılabilir.",
  password: `Şifre en az ${PASSWORD_MIN} karakter olmalı.`,
  inviteCode: "Davet kodunu kontrol edin.",
};

export function RegisterPage() {
  usePageTitle("Kayıt ol");
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: ["config"], queryFn: api.config, staleTime: 5 * 60_000 });
  const [values, setValues] = useState({ username: "", displayName: "", password: "", inviteCode: "" });
  const [errors, setErrors] = useState<Partial<Record<RegisterField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const register = useMutation({
    mutationFn: api.register,
    onSuccess: async ({ user }) => {
      // A signed-out /api/me still in flight must not overwrite the new session with null.
      await queryClient.cancelQueries({ queryKey: ME_KEY });
      queryClient.setQueryData(ME_KEY, user);
      void navigate("/lobi", { replace: true });
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === "USERNAME_TAKEN") setErrors({ username: describeError(error) });
      else if (code === "INVALID_INVITE") setErrors({ inviteCode: describeError(error) });
      else setFormError(describeError(error));
    },
  });

  if (me.data && !register.isPending) return <Navigate to="/lobi" replace />;
  if (config.isPending) return <Spinner />;
  const mode = config.data?.registrationMode ?? "open";

  if (mode === "closed") {
    return (
      <AuthCard title="Kayıt ol" intro="Yeni hesap açılışı şu anda kapalı.">
        <Notice>Kayıtlar yönetici tarafından kapatıldı. Hesabınız varsa giriş yapabilirsiniz.</Notice>
        <Link to="/giris" className="mt-4 inline-block text-accent underline underline-offset-4">
          Giriş yap
        </Link>
      </AuthCard>
    );
  }

  const set = (key: RegisterField) => (event: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: event.target.value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const input = {
      username: values.username,
      displayName: values.displayName,
      password: values.password,
      ...(mode === "invite" ? { inviteCode: values.inviteCode } : {}),
    };
    const parsed = RegisterSchema.safeParse(input);
    if (!parsed.success) {
      const next: Partial<Record<RegisterField, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "username" || key === "displayName" || key === "password" || key === "inviteCode") {
          next[key] = FIELD_ERROR[key];
        }
      }
      setErrors(next);
      return;
    }
    setErrors({});
    register.mutate(input);
  };

  return (
    <AuthCard
      title="Kayıt ol"
      intro={
        <>
          Zaten hesabın var mı?{" "}
          <Link to="/giris" className="text-accent underline underline-offset-4">
            Giriş yap
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field
          label="Kullanıcı adı"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          hint={errors.username ? undefined : USERNAME_HINT}
          error={errors.username}
          value={values.username}
          onChange={set("username")}
          required
        />
        <Field
          label="Görünen ad"
          name="displayName"
          autoComplete="nickname"
          hint={
            errors.displayName ? undefined : "Masada diğer oyunculara görünen adın. Türkçe karakterler kullanılabilir."
          }
          error={errors.displayName}
          value={values.displayName}
          onChange={set("displayName")}
          required
        />
        <Field
          label="Şifre"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={errors.password ? undefined : `En az ${PASSWORD_MIN} karakter.`}
          error={errors.password}
          value={values.password}
          onChange={set("password")}
          required
        />
        {mode === "invite" ? (
          <Field
            label="Davet kodu"
            name="inviteCode"
            autoComplete="off"
            error={errors.inviteCode}
            value={values.inviteCode}
            onChange={set("inviteCode")}
            required
          />
        ) : null}
        {formError ? <Notice tone="error">{formError}</Notice> : null}
        <Button type="submit" size="lg" busy={register.isPending}>
          Hesap oluştur
        </Button>
      </form>
    </AuthCard>
  );
}
