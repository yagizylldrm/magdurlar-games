import { LoginSchema, RegisterSchema } from "@magdurlar/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { HeroArt } from "@/components/art/hero-art.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox, Field } from "@/components/ui/field.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { useLocale, useT } from "@/i18n/index.ts";
import { LEGAL_INDEX, legalPath } from "@/legal/paths.ts";
import { api } from "@/lib/api.ts";
import { ME_KEY, safeNextPath, useMe } from "@/lib/auth.ts";
import { describeError, errorCode } from "@/lib/errors.ts";
import { usePageTitle } from "@/lib/page-title.ts";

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

export function LoginPage() {
  const t = useT();
  const locale = useLocale();
  usePageTitle(t.app.auth.signInTitle);
  const me = useMe();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const next = safeNextPath(params.get("sonra")) ?? "/lobi";
  const reasonText: Record<string, string> = {
    sure: t.app.auth.reasonExpired,
    cikis: t.app.auth.reasonSignedOut,
    silindi: t.account.deletedNotice,
  };
  const reason = reasonText[params.get("neden") ?? ""];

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
      setFormError(t.app.auth.checkCredentials);
      return;
    }
    login.mutate({ username, password });
  };

  return (
    <AuthCard
      title={t.app.auth.signInTitle}
      intro={
        <>
          {t.app.auth.noAccount}{" "}
          <Link to="/kayit" className="text-accent underline underline-offset-4">
            {t.app.auth.signUpTitle}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {reason ? <Notice>{reason}</Notice> : null}
        <Field
          label={t.app.auth.username}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
        />
        <Field
          label={t.app.auth.password}
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {formError ? <Notice tone="error">{formError}</Notice> : null}
        <Button type="submit" size="lg" busy={login.isPending}>
          {t.app.auth.signInTitle}
        </Button>
        <p className="text-muted text-sm">
          <Link to={LEGAL_INDEX[locale]} className={linkClass}>
            {t.app.auth.legalLink}
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}

type RegisterField = "username" | "displayName" | "password" | "terms" | "adult";

const linkClass = "rounded-sm text-accent underline underline-offset-4";

export function RegisterPage() {
  const t = useT();
  const locale = useLocale();
  usePageTitle(t.app.auth.signUpTitle);
  const FIELD_ERROR: Record<RegisterField, string> = {
    username: t.app.auth.usernameHint,
    displayName: t.app.auth.displayNameError,
    password: t.app.auth.passwordError,
    terms: t.app.auth.termsError,
    adult: t.app.auth.adultError,
  };
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: ["config"], queryFn: api.config, staleTime: 5 * 60_000 });
  const [values, setValues] = useState({ username: "", displayName: "", password: "" });
  const [errors, setErrors] = useState<Partial<Record<RegisterField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // Never pre-ticked, never bundled: two separate declarations.
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [adult, setAdult] = useState(false);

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
      else if (code === "TERMS_NOT_ACCEPTED") setErrors({ terms: describeError(error) });
      else if (code === "ADULT_DECLARATION_REQUIRED") setErrors({ adult: describeError(error) });
      else if (code === "POLICY_VERSION_MISMATCH") {
        // The texts changed while the form was open: load the new versions and let the person re-read.
        setAcceptTerms(false);
        void queryClient.invalidateQueries({ queryKey: ["config"] });
        setFormError(describeError(error));
      } else setFormError(describeError(error));
    },
  });

  if (me.data && !register.isPending) return <Navigate to="/lobi" replace />;
  if (config.isPending) return <Spinner />;
  const mode = config.data?.registrationMode ?? "open";

  if (mode === "closed") {
    return (
      <AuthCard title={t.app.auth.signUpTitle} intro={t.app.auth.closedIntro}>
        <Notice>{t.app.auth.closedNotice}</Notice>
        <Link to="/giris" className="mt-4 inline-block text-accent underline underline-offset-4">
          {t.app.auth.signInTitle}
        </Link>
      </AuthCard>
    );
  }

  const set = (key: RegisterField) => (event: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: event.target.value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const versions = config.data?.legal;
    const input = {
      username: values.username,
      displayName: values.displayName,
      password: values.password,
      // The server checks every one of these again; the version is the one the page showed.
      acceptedTermsVersion: acceptTerms ? versions?.terms : undefined,
      adultConfirmed: adult,
      privacyNoticeVersion: versions?.privacy,
      kvkkNoticeVersion: versions?.kvkk,
      // The language the person is reading the texts in; recorded with the acceptance.
      locale,
    };
    const parsed = RegisterSchema.safeParse(input);
    const next: Partial<Record<RegisterField, string>> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "username" || key === "displayName" || key === "password") {
          next[key] = FIELD_ERROR[key];
        }
      }
    }
    if (!acceptTerms) next.terms = FIELD_ERROR.terms;
    if (!adult) next.adult = FIELD_ERROR.adult;
    if (!parsed.success || !acceptTerms || !adult) {
      setErrors(next);
      return;
    }
    setErrors({});
    register.mutate(input);
  };

  return (
    <AuthCard
      title={t.app.auth.signUpTitle}
      intro={
        <>
          {t.app.auth.haveAccount}{" "}
          <Link to="/giris" className="text-accent underline underline-offset-4">
            {t.app.auth.signInTitle}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field
          label={t.app.auth.username}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          hint={errors.username ? undefined : t.app.auth.usernameHint}
          error={errors.username}
          value={values.username}
          onChange={set("username")}
          required
        />
        <Field
          label={t.app.auth.displayName}
          name="displayName"
          autoComplete="nickname"
          hint={errors.displayName ? undefined : t.app.auth.displayNameHint}
          error={errors.displayName}
          value={values.displayName}
          onChange={set("displayName")}
          required
        />
        <Field
          label={t.app.auth.password}
          name="password"
          type="password"
          autoComplete="new-password"
          hint={errors.password ? undefined : t.app.auth.passwordHint}
          error={errors.password}
          value={values.password}
          onChange={set("password")}
          required
        />
        <p className="text-sm text-secondary">
          {t.app.auth.noticesBefore}{" "}
          <Link to={legalPath("privacy", locale)} target="_blank" rel="noopener" className={linkClass}>
            {t.app.auth.privacyLink}
          </Link>{" "}
          {t.app.auth.noticesAnd}{" "}
          <Link to={legalPath("kvkk", locale)} target="_blank" rel="noopener" className={linkClass}>
            {t.app.auth.kvkkLink}
          </Link>
          {t.app.auth.noticesAfter}
        </p>
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">{t.app.auth.declarations}</legend>
          <Checkbox
            name="terms"
            checked={acceptTerms}
            onChange={(e) => setAcceptTerms(e.target.checked)}
            aria-invalid={errors.terms ? true : undefined}
            aria-describedby={errors.terms ? "terms-error" : undefined}
            label={
              <>
                {t.app.auth.termsBefore}
                <Link to={legalPath("terms", locale)} target="_blank" rel="noopener" className={linkClass}>
                  {t.app.auth.termsLink}
                </Link>
                {t.app.auth.termsAfter}
              </>
            }
          />
          {errors.terms ? (
            <p id="terms-error" role="alert" className="text-danger text-sm">
              {errors.terms}
            </p>
          ) : null}
          <Checkbox
            name="adult"
            checked={adult}
            onChange={(e) => setAdult(e.target.checked)}
            aria-invalid={errors.adult ? true : undefined}
            aria-describedby={errors.adult ? "adult-error" : undefined}
            label={t.app.auth.adult}
            help={t.app.auth.adultHelp}
          />
          {errors.adult ? (
            <p id="adult-error" role="alert" className="text-danger text-sm">
              {errors.adult}
            </p>
          ) : null}
        </fieldset>
        {formError ? <Notice tone="error">{formError}</Notice> : null}
        <Button type="submit" size="lg" busy={register.isPending}>
          {t.app.auth.createAccount}
        </Button>
      </form>
    </AuthCard>
  );
}
