import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Field } from "@/components/ui/field.tsx";
import { Notice } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { useT } from "@/i18n/index.ts";
import { describeAccountError } from "@/lib/account-errors.ts";
import { api } from "@/lib/api.ts";

/** Hand the response to the browser's own download; the object URL lives only for this click. */
function saveJson(data: unknown, filename: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ExportPanel() {
  const { account: t } = useT();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const download = useMutation({
    mutationFn: api.exportData,
    // Do not keep the exported data in the mutation cache after the file is saved.
    gcTime: 0,
    onSuccess: (data) => {
      saveJson(data, "magdurlar-verilerim.json");
      setPassword("");
    },
    onError: (e) => setError(describeAccountError(e)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    download.reset();
    if (!password) return setError(t.export.needPassword);
    download.mutate(password);
  };

  return (
    <Panel aria-labelledby="indirme-baslik">
      <PanelTitle id="indirme-baslik">{t.export.title}</PanelTitle>
      <p className="mt-1 text-sm text-muted">{t.export.help}</p>
      <p className="mt-2 text-sm text-muted">{t.export.scope}</p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
        <Field
          label={t.password}
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error ? <Notice tone="error">{error}</Notice> : null}
        {download.isSuccess ? <Notice tone="success">{t.export.done}</Notice> : null}
        {download.data && !download.data.complete ? <Notice tone="warning">{t.export.partial}</Notice> : null}
        <Button type="submit" busy={download.isPending} className="self-start">
          {t.export.submit}
        </Button>
      </form>
    </Panel>
  );
}
