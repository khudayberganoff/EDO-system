import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, Lightbulb, Loader2, MessageSquareQuote, RefreshCw, Scale, Sparkles, X, XCircle } from "lucide-react";
import clsx from "clsx";
import { fetchAnalysis, requestAnalysis, type AnalysisBrief, type AnalysisTarget, type CallAnalysis, type CriteriaKey } from "../../api/calls";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../i18n/LanguageContext";
import { LOCALE_OF } from "../../i18n/callsTranslations";
import type { TranslationKey } from "../../i18n/translations";

export const CRITERIA: CriteriaKey[] = ["greeting", "needs", "product", "islamic", "objections", "closing"];
/** Baho rangi: 75+ yaxshi, 60-74 o'rtacha, undan past - zaif */
export const scoreTone = (s: number | null | undefined) =>
  s == null ? "bg-slate-100 text-slate-500" : s >= 75 ? "bg-emerald-100 text-emerald-800" : s >= 60 ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-700";

const errText = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(". ") : typeof m === "string" ? m : null;
};

/**
 * Qo'ng'iroq/yozuv yonidagi AI baho belgisi: navbatda, baho (bosilsa - batafsil tahlil), mavzuga oid emas yoki xato.
 * Tahlil hali bo'lmasa (yoqilmagan yoki navbatga tushmagan) - hech narsa ko'rsatilmaydi.
 */
export function AnalysisBadge({ target, brief }: { target: AnalysisTarget; brief: AnalysisBrief | null | undefined }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  if (!brief) return null;
  const busy = brief.status === "PENDING" || brief.status === "PROCESSING";
  const label = busy ? t("ai.badge.pending") : brief.status === "DONE" ? `AI ${brief.score}` : brief.status === "FAILED" ? t("ai.badge.failed") : t("ai.badge.skipped");
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        title={t("ai.title")}
        className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold transition hover:ring-2 hover:ring-brand-200",
          brief.status === "DONE" ? scoreTone(brief.score) : brief.status === "FAILED" ? "bg-rose-50 text-rose-600" : "bg-slate-100 text-slate-500")}
      >
        {busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} {label}
      </button>
      {open && <AnalysisModal target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Suhbat tahlili oynasi: xulosa, mezonlar, kuchli tomonlar, xatolar, islom moliyasi bo'yicha eslatmalar, tavsiyalar, suhbat matni */
export function AnalysisModal({ target, onClose }: { target: AnalysisTarget; onClose: () => void }) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const qc = useQueryClient();
  const canEdit = user?.role !== "OBSERVER";
  const key = ["calls", "analysis", target];
  const { data, isLoading } = useQuery({
    queryKey: key,
    queryFn: () => fetchAnalysis(target),
    refetchInterval: (q) => (q.state.data && ["PENDING", "PROCESSING"].includes(q.state.data.status) ? 5000 : false),
  });
  const [error, setError] = useState<string | null>(null);
  const redo = useMutation({
    mutationFn: () => requestAnalysis(target),
    onSuccess: () => { setError(null); qc.invalidateQueries({ queryKey: ["calls"] }); },
    onError: (e) => setError(errText(e) ?? t("calls.saveFailed")),
  });
  const busy = data && (data.status === "PENDING" || data.status === "PROCESSING");

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-3 sm:p-6" onClick={onClose}>
      <div className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900"><Sparkles size={18} className="text-violet-600" /> {t("ai.title")}</h3>
            {data?.user && <p className="mt-0.5 text-xs text-slate-500">{t("ai.employee")}: <b className="text-slate-700">{data.user.fullName}</b></p>}
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
          {isLoading && <p className="py-6 text-center text-slate-400">{t("calls.loading")}</p>}
          {!isLoading && !data && <p className="py-6 text-center text-slate-500">{t("ai.none")}</p>}
          {busy && <p className="flex items-center justify-center gap-2 py-6 text-slate-500"><Loader2 size={16} className="animate-spin" /> {t(data.status === "PROCESSING" ? "ai.processing" : "ai.queued")}</p>}
          {data?.status === "FAILED" && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-700">{t("ai.failed")}: {data.error}</p>}
          {data?.status === "SKIPPED" && !data.result && <p className="rounded-lg bg-slate-50 p-3 text-slate-600">{t("ai.skipped")}: {data.error}</p>}
          {data?.result && <AnalysisBody a={data} />}
          {data?.transcript && <Transcript text={data.transcript} />}
          {error && <p className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-rose-700">{error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-400">
          <span>
            {data?.analyzedAt && new Date(data.analyzedAt).toLocaleString(LOCALE_OF[language], { dateStyle: "short", timeStyle: "short" })}
            {data?.model && ` · ${data.model}`} · {t("ai.disclaimer")}
          </span>
          {canEdit && data && !busy && (
            <button onClick={() => window.confirm(t("ai.redoConfirm")) && redo.mutate()} disabled={redo.isPending} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw size={13} /> {t("ai.redo")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function AnalysisBody({ a }: { a: CallAnalysis }) {
  const { t } = useLanguage();
  const r = a.result!;
  // Mavzuga oid bo'lmagan suhbat (noto'g'ri raqam, avtojavob...) - faqat xulosa
  if (!r.relevant) return <p className="rounded-lg bg-slate-50 p-3 text-slate-600">{t("ai.skipped")}: {r.summary}</p>;
  return (
    <>
      <div className="flex flex-wrap items-start gap-4">
        <div className={clsx("flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl", scoreTone(r.score))}>
          <span className="text-2xl font-bold leading-none">{r.score}</span>
          <span className="text-[10px] font-medium opacity-70">/100</span>
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-slate-700">{r.summary}</p>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {r.product && <Chip label={t("ai.product")} value={r.product} />}
            {r.clientNeed && <Chip label={t("ai.need")} value={r.clientNeed} />}
            {r.nextStep && <Chip label={t("ai.nextStep")} value={r.nextStep} />}
          </div>
        </div>
      </div>

      <div className="grid gap-x-6 gap-y-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
          {CRITERIA.map((c) => (
            <div key={c} className="flex items-center gap-2 text-xs">
              <span className="w-40 shrink-0 text-slate-600">{t(`ai.crit.${c}` as TranslationKey)}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                <span className={clsx("block h-full rounded-full", r.criteria[c] >= 8 ? "bg-emerald-500" : r.criteria[c] >= 6 ? "bg-amber-400" : "bg-rose-500")} style={{ width: `${r.criteria[c] * 10}%` }} />
              </span>
              <b className="w-6 text-right text-slate-700">{r.criteria[c]}</b>
            </div>
          ))}
      </div>

      {r.strengths.length > 0 && (
        <Section icon={<CheckCircle2 size={15} className="text-emerald-600" />} title={t("ai.strengths")}>
          {r.strengths.map((s, i) => <Item key={i} tone="border-emerald-200 bg-emerald-50/50" text={s.point} quote={s.quote} />)}
        </Section>
      )}
      {r.mistakes.length > 0 && (
        <Section icon={<XCircle size={15} className="text-rose-600" />} title={t("ai.mistakes")}>
          {r.mistakes.map((m, i) => (
            <Item key={i} tone="border-rose-200 bg-rose-50/50" text={m.point} quote={m.quote} fix={m.fix}
              badge={<span className={clsx("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase", m.severity === "high" ? "bg-rose-600 text-white" : m.severity === "medium" ? "bg-amber-200 text-amber-900" : "bg-slate-200 text-slate-600")}>{t(`ai.sev.${m.severity}` as TranslationKey)}</span>} />
          ))}
        </Section>
      )}
      {r.compliance.length > 0 && (
        <Section icon={<Scale size={15} className="text-amber-600" />} title={t("ai.compliance")}>
          {r.compliance.map((c, i) => <Item key={i} tone="border-amber-200 bg-amber-50/60" text={c.issue} quote={c.quote} fix={c.fix} />)}
        </Section>
      )}
      {r.missed.length > 0 && (
        <Section icon={<AlertTriangle size={15} className="text-orange-500" />} title={t("ai.missed")}>
          <ul className="list-disc space-y-1 pl-5 text-slate-700">{r.missed.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </Section>
      )}
      {r.objections.length > 0 && (
        <Section icon={<MessageSquareQuote size={15} className="text-sky-600" />} title={t("ai.objections")}>
          {r.objections.map((o, i) => (
            <div key={i} className="flex gap-2 rounded-lg border border-slate-200 px-3 py-2">
              {o.handled ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" /> : <XCircle size={15} className="mt-0.5 shrink-0 text-rose-500" />}
              <div><div className="font-medium text-slate-800">{o.objection}</div>{o.comment && <div className="text-xs text-slate-500">{o.comment}</div>}</div>
            </div>
          ))}
        </Section>
      )}
      {r.recommendations.length > 0 && (
        <Section icon={<Lightbulb size={15} className="text-violet-600" />} title={t("ai.recommendations")}>
          <ul className="list-disc space-y-1 pl-5 text-slate-700">{r.recommendations.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </Section>
      )}
    </>
  );
}

function Chip({ label, value }: { label: string; value: string }) {
  return <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{label}: <b className="font-medium text-slate-800">{value}</b></span>;
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{icon} {title}</div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

function Item({ text, quote, fix, tone, badge }: { text: string; quote?: string; fix?: string; tone: string; badge?: React.ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className={clsx("rounded-lg border px-3 py-2", tone)}>
      <div className="flex items-start gap-2"><span className="flex-1 text-slate-800">{text}</span>{badge}</div>
      {quote && <div className="mt-1 border-l-2 border-slate-300 pl-2 text-xs italic text-slate-500">«{quote}»</div>}
      {fix && <div className="mt-1 text-xs text-slate-700"><b>{t("ai.fix")}:</b> {fix}</div>}
    </div>
  );
}

function Transcript({ text }: { text: string }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-slate-200">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {t("ai.transcript")} <ChevronDown size={15} className={clsx("transition", open && "rotate-180")} />
      </button>
      {open && <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap border-t border-slate-100 px-3 py-2 font-sans text-xs leading-relaxed text-slate-700">{text}</pre>}
    </div>
  );
}
