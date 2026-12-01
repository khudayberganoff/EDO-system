import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Sparkles } from "lucide-react";
import clsx from "clsx";
import { backfillCallAi, fetchCallAiConfig, saveCallAiConfig, testCallAi, type CallAiConfig, type CallAiConfigInput } from "../../api/calls";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../i18n/LanguageContext";
import { LOCALE_OF } from "../../i18n/callsTranslations";
import type { TranslationKey } from "../../i18n/translations";

const errText = (e: any, fallback: string) => {
  const m = e?.response?.data?.message;
  return (Array.isArray(m) ? m.join(". ") : typeof m === "string" ? m : null) ?? fallback;
};

type Form = Required<Omit<CallAiConfigInput, "anthropicKey" | "sttKey">>;
const pick = (c: CallAiConfig): Form => ({
  enabled: c.enabled, model: c.model, sttProvider: c.sttProvider, sttBaseUrl: c.sttBaseUrl, sttModel: c.sttModel,
  language: c.language, minDurationSec: c.minDurationSec, dailyLimit: c.dailyLimit, knowledge: c.knowledge,
});

/**
 * Sozlamalar -> Integratsiyalar: suhbat yozuvlarini Claude orqali tahlil qilish (faqat administrator).
 * Kalitlar faqat shu yerda kiritiladi, shifrlab saqlanadi va qayta ko'rsatilmaydi.
 */
export function CallAiSettingsCard() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const qc = useQueryClient();
  const isAdmin = user?.role === "ADMIN";
  const { data } = useQuery({ queryKey: ["calls", "ai", "config"], queryFn: fetchCallAiConfig, enabled: isAdmin, refetchInterval: 20_000 });
  const [form, setForm] = useState<Form | null>(null);
  const [anthropicKey, setAnthropicKey] = useState("");
  const [sttKey, setSttKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState<{ claude: string | null; stt: string | null } | null>(null);
  useEffect(() => { if (data && !form) setForm(pick(data)); }, [data, form]);

  const onDone = (c: CallAiConfig) => {
    qc.setQueryData(["calls", "ai", "config"], c);
    setForm(pick(c)); setAnthropicKey(""); setSttKey(""); setError(null);
    setSaved(true); setTimeout(() => setSaved(false), 3000);
  };
  const save = useMutation({
    mutationFn: (extra: Partial<CallAiConfigInput> = {}) => saveCallAiConfig({
      ...form!, ...(anthropicKey.trim() ? { anthropicKey: anthropicKey.trim() } : {}), ...(sttKey.trim() ? { sttKey: sttKey.trim() } : {}), ...extra,
    }),
    onSuccess: onDone,
    onError: (e) => setError(errText(e, t("calls.saveFailed"))),
  });
  const check = useMutation({ mutationFn: testCallAi, onSuccess: (r) => { setTest(r); setError(null); }, onError: (e) => setError(errText(e, t("calls.saveFailed"))) });
  const backfill = useMutation({ mutationFn: () => backfillCallAi(7), onSuccess: onDone, onError: (e) => setError(errText(e, t("calls.saveFailed"))) });

  if (!isAdmin || !data || !form) return null;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const queued = (data.counts.PENDING ?? 0) + (data.counts.PROCESSING ?? 0);
  const ready = data.hasAnthropicKey && data.hasSttKey;

  return (
    <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Sparkles size={16} className="text-violet-600" /> {t("ai.set.title")}</h2>
        <span className={clsx("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium", data.enabled && ready ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600")}>
          {data.enabled ? (ready ? t("ai.set.on") : t("ai.set.noKeys")) : t("ai.set.off")}
        </span>
      </div>
      <p className="mb-3 text-sm text-slate-600">{t("ai.set.desc")}</p>

      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        <Stat label={t("ai.set.queued")} value={queued} />
        <Stat label={t("ai.set.done")} value={data.counts.DONE ?? 0} />
        <Stat label={t("ai.set.today")} value={`${data.doneToday} / ${data.dailyLimit}`} />
        <Stat label={t("ai.set.skippedN")} value={data.counts.SKIPPED ?? 0} />
        <Stat label={t("ai.set.failedN")} value={data.counts.FAILED ?? 0} tone={data.counts.FAILED ? "text-rose-600" : undefined} />
      </div>
      {data.paused && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("ai.set.paused")}</p>}
      {data.lastError && (
        <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {t("ai.set.lastError")} ({new Date(data.lastError.at).toLocaleString(LOCALE_OF[language], { dateStyle: "short", timeStyle: "short" })}): {data.lastError.message}
        </p>
      )}
      {error && <p className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-sm text-rose-700">{error}</p>}

      <label className="mb-4 flex items-center gap-2 text-sm font-medium text-slate-800">
        <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} className="h-4 w-4 accent-brand-700" /> {t("ai.set.enable")}
      </label>

      <div className="grid gap-4 md:grid-cols-2">
        <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">1. {t("ai.set.stt")}</legend>
          <Field label={t("ai.set.provider")}>
            <select value={form.sttProvider} onChange={(e) => setForm({ ...form, sttProvider: e.target.value as Form["sttProvider"], sttModel: "" })} className="input">
              <option value="elevenlabs">ElevenLabs Scribe — {t("ai.set.elevenHint")}</option>
              <option value="openai">OpenAI Whisper / {t("ai.set.compatible")}</option>
            </select>
          </Field>
          {form.sttProvider === "openai" && (
            <Field label={t("ai.set.baseUrl")}><input value={form.sttBaseUrl} onChange={(e) => set("sttBaseUrl", e.target.value)} className="input" placeholder="https://api.openai.com/v1" /></Field>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("ai.set.sttModel")}><input value={form.sttModel} onChange={(e) => set("sttModel", e.target.value)} className="input" placeholder={form.sttProvider === "elevenlabs" ? "scribe_v1" : "whisper-1"} /></Field>
            <Field label={t("ai.set.language")}>
              <select value={form.language} onChange={(e) => set("language", e.target.value as Form["language"])} className="input">
                <option value="">{t("ai.set.langAuto")}</option><option value="uz">O'zbek</option><option value="ru">Русский</option>
              </select>
            </Field>
          </div>
          <KeyField label={t("ai.set.sttKey")} has={data.hasSttKey} value={sttKey} onChange={setSttKey} onClear={() => window.confirm(t("ai.set.clearConfirm")) && save.mutate({ sttKey: "" })} />
        </fieldset>

        <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">2. {t("ai.set.claude")}</legend>
          <Field label={t("ai.set.model")}>
            <select value={form.model} onChange={(e) => set("model", e.target.value)} className="input">
              {data.models.map((m) => <option key={m} value={m}>{m} — {t(`ai.model.${m.split("-")[1]}` as TranslationKey)}</option>)}
            </select>
          </Field>
          <KeyField label={t("ai.set.anthropicKey")} has={data.hasAnthropicKey} value={anthropicKey} onChange={setAnthropicKey} placeholder="sk-ant-..." onClear={() => window.confirm(t("ai.set.clearConfirm")) && save.mutate({ anthropicKey: "" })} />
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("ai.set.minDuration")}><input type="number" min={0} max={600} value={form.minDurationSec} onChange={(e) => set("minDurationSec", Number(e.target.value) || 0)} className="input" /></Field>
            <Field label={t("ai.set.dailyLimit")}><input type="number" min={1} max={5000} value={form.dailyLimit} onChange={(e) => set("dailyLimit", Math.max(1, Number(e.target.value) || 1))} className="input" /></Field>
          </div>
        </fieldset>
      </div>

      <Field label={t("ai.set.knowledge")} className="mt-4">
        <textarea value={form.knowledge} onChange={(e) => set("knowledge", e.target.value)} rows={5} maxLength={20000} className="input min-h-[110px] font-mono text-xs" placeholder={t("ai.set.knowledgePh")} />
      </Field>
      <p className="mt-1 text-xs text-slate-400">{t("ai.set.knowledgeHint")}</p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button onClick={() => save.mutate({})} disabled={save.isPending} className="rounded-lg bg-brand-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-50">
          {save.isPending ? t("calls.saving") : t("calls.save")}
        </button>
        <button onClick={() => check.mutate()} disabled={check.isPending || !ready} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">{check.isPending ? t("ctg.checking") : t("ai.set.test")}</button>
        {data.enabled && ready && (
          <button onClick={() => window.confirm(t("ai.set.backfillConfirm")) && backfill.mutate()} disabled={backfill.isPending} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">{t("ai.set.backfill")}</button>
        )}
        {saved && <span className="flex items-center gap-1 text-xs text-emerald-600"><Check size={13} /> {t("ai.set.saved")}</span>}
      </div>
      {test && (
        <div className="mt-3 space-y-1 text-xs">
          <p className={test.stt === "ok" ? "text-emerald-700" : "text-rose-600"}>{t("ai.set.stt")}: {test.stt === "ok" ? t("ai.set.ok") : test.stt}</p>
          <p className={test.claude === "ok" ? "text-emerald-700" : "text-rose-600"}>Claude: {test.claude === "ok" ? t("ai.set.ok") : test.claude}</p>
        </div>
      )}
      <p className="mt-4 text-xs text-slate-400">{t("ai.set.privacy")}</p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return <span className="rounded-lg bg-slate-50 px-3 py-1.5 text-slate-500">{label}: <b className={clsx("text-slate-800", tone)}>{value}</b></span>;
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={clsx("block", className)}><span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>{children}</label>;
}

function KeyField({ label, has, value, onChange, onClear, placeholder }: { label: string; has: boolean; value: string; onChange: (v: string) => void; onClear: () => void; placeholder?: string }) {
  const { t } = useLanguage();
  return (
    <Field label={label}>
      <input type="password" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} className="input" placeholder={has ? t("ai.set.keySaved") : placeholder ?? ""} />
      {has && <button type="button" onClick={onClear} className="mt-1 text-[11px] font-medium text-rose-600 hover:text-rose-700">{t("ai.set.clearKey")}</button>}
    </Field>
  );
}
