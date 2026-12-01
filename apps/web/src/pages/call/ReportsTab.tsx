import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet } from "lucide-react";
import clsx from "clsx";
import { downloadLeadsReport, fetchAiQuality, fetchReportSummary, type ReportCounts } from "../../api/calls";
import { CRITERIA, scoreTone } from "./CallAnalysis";
import { stageTitleKey } from "../../utils/leadStages";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../i18n/LanguageContext";
import type { TranslationKey } from "../../i18n/translations";
import { PowerBiCard } from "./PowerBiCard";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/**
 * Call-markaz -> Hisobotlar: davr bo'yicha ko'rsatkichlar (kelgan lidlar, birinchi aloqa, qayta aloqalar, natijalar),
 * kunlar diagrammasi, bosqichlar, manbalar, operatorlar, rad etish sabablari, loyiha turlari; Excel va Power BI.
 */
export function ReportsTab() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const now = new Date();
  const [from, setFrom] = useState(iso(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(iso(now));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = !!from && !!to && from <= to;
  const { data, isFetching } = useQuery({ queryKey: ["calls", "report-summary", from, to], queryFn: () => fetchReportSummary(from, to), enabled: valid });

  const presets: [TranslationKey, () => [Date, Date]][] = [
    ["report.today", () => [now, now]],
    ["report.last7", () => [new Date(now.getTime() - 6 * 86_400_000), now]],
    ["report.thisMonth", () => [new Date(now.getFullYear(), now.getMonth(), 1), now]],
    ["report.lastMonth", () => [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)]],
    ["report.thisYear", () => [new Date(now.getFullYear(), 0, 1), now]],
  ];
  const download = async () => {
    setBusy(true); setError(null);
    try { await downloadLeadsReport(from, to); } catch { setError(t("report.failed")); } finally { setBusy(false); }
  };
  const T = data?.totals;

  return (
    <div className="space-y-5">
      {/* Davr va yuklab olish */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-1.5">
          {presets.map(([k, f]) => {
            const [a, b] = f();
            const on = iso(a) === from && iso(b) === to;
            return <button key={k} type="button" onClick={() => { setFrom(iso(a)); setTo(iso(b)); }} className={clsx("rounded-lg border px-3 py-1.5 text-xs transition", on ? "border-brand-700 bg-brand-800 text-white" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>{t(k)}</button>;
          })}
        </div>
        <label className="block text-xs text-slate-500">{t("report.from")}<input id="rep-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="input mt-1" /></label>
        <label className="block text-xs text-slate-500">{t("report.to")}<input id="rep-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="input mt-1" /></label>
        <button disabled={!valid || busy} onClick={download} className="ml-auto flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-600 disabled:opacity-50">
          <FileSpreadsheet size={16} /> {busy ? t("report.preparing") : t("report.excel")}
        </button>
        {error && <p className="w-full text-sm text-rose-600">{error}</p>}
      </div>

      {!T ? (
        <p className="text-sm text-slate-400">{isFetching ? t("calls.loading") : ""}</p>
      ) : (
        <>
          {/* Asosiy ko'rsatkichlar */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label={t("report.k.leads")} value={T.n} />
            <Kpi label={t("report.k.contacted")} value={T.contacted} sub={`${pct(T.contacted, T.n)}%`} />
            <Kpi label={t("report.k.followUps")} value={T.followTotal} sub={t("report.k.followLeads", { n: T.followLeads })} />
            <Kpi label={t("report.k.meetings")} value={T.meetings} sub={`${pct(T.meetings, T.n)}%`} />
            <Kpi label={t("report.k.contracts")} value={T.contracts} sub={`${pct(T.contracts, T.n)}%`} tone="good" />
            <Kpi label={t("report.k.unqualified")} value={T.unqualified} sub={`${pct(T.unqualified, T.n)}%`} tone="bad" />
          </div>

          <Card title={t("report.byDay")}><DayChart days={data.days} /></Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title={t("report.byStage")}>
              <Bars rows={data.stages.map((s) => ({ label: t(stageTitleKey(s.stage)), n: s.n }))} total={T.n} color={(i) => (data.stages[i].stage === "CONTRACT" ? "bg-emerald-500" : data.stages[i].stage === "UNQUALIFIED" ? "bg-rose-400" : "bg-sky-500")} />
            </Card>
            <Card title={t("report.byLoss")}>
              <Bars rows={data.loss.map((l) => ({ label: l.reason === "NONE" ? t("report.noReason") : t(`calls.loss.${l.reason}` as TranslationKey).replace(/:$/, ""), n: l.n }))} total={T.unqualified} color={() => "bg-rose-400"} />
            </Card>
          </div>

          <Card title={t("report.bySource")}><CountsTable rows={data.sources} first={t("report.source")} /></Card>
          <Card title={t("report.byOperator")}><WorkersTable rows={data.operators} /></Card>
          <AiQualityCard from={from} to={to} />

          <Card title={t("report.byCategory")}>
            <Bars rows={data.categories.map((c) => ({ label: t(`calls.project.cat.${c.category}` as TranslationKey), n: c.n, extra: c.contracts ? t("report.contractsN", { n: c.contracts }) : "" }))} total={T.n} color={() => "bg-brand-600"} />
          </Card>
        </>
      )}

      {user?.role === "ADMIN" && <PowerBiCard />}
    </div>
  );
}

function Kpi({ label, value, sub, tone, small }: { label: string; value: number | string; sub?: string; tone?: "good" | "bad"; small?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</div>
      <div className={clsx("mt-1 font-semibold tabular-nums", small ? "text-lg" : "text-2xl", tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-rose-600" : "text-slate-900")}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-3 text-sm font-semibold text-slate-800">{title}</h3>
      {children}
    </div>
  );
}

/** Gorizontal ustunlar: nom, ustun (jamiga nisbatan), son va ulush */
function Bars({ rows, total, color }: { rows: { label: string; n: number; extra?: string }[]; total: number; color: (i: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={r.label} className="grid grid-cols-[minmax(0,180px)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-slate-700" title={r.label}>{r.label}</span>
          <div className="h-2.5 rounded-full bg-slate-100"><div className={clsx("h-2.5 rounded-full", color(i))} style={{ width: `${(r.n / max) * 100}%` }} /></div>
          <span className="w-24 text-right tabular-nums text-slate-600"><b className="text-slate-900">{r.n}</b> · {pct(r.n, total)}%{r.extra ? <span className="block text-[11px] text-emerald-700">{r.extra}</span> : null}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Kelgan lidlar diagrammasi (ustunlar; ichidagi to'q qism - aloqaga chiqilganlar). Uzun davr ekranga sig'ishi uchun
 * guruhlanadi: 2 oygacha - kunlar, 6 oygacha - haftalar (dushanbadan), undan ko'p - oylar.
 */
function DayChart({ days }: { days: ({ day: string } & ReportCounts)[] }) {
  const { t } = useLanguage();
  const mode: "day" | "week" | "month" = days.length <= 62 ? "day" : days.length <= 186 ? "week" : "month";
  const keyOf = (d: string) => {
    if (mode === "day") return d;
    if (mode === "month") return d.slice(0, 7);
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); // haftaning dushanbasi
    return x.toISOString().slice(0, 10);
  };
  const buckets: { key: string; n: number; contacted: number }[] = [];
  for (const d of days) {
    const k = keyOf(d.day);
    const last = buckets[buckets.length - 1];
    if (last && last.key === k) { last.n += d.n; last.contacted += d.contacted; } else buckets.push({ key: k, n: d.n, contacted: d.contacted });
  }
  const label = (k: string) => (mode === "month" ? `${k.slice(5, 7)}.${k.slice(0, 4)}` : `${k.slice(8, 10)}.${k.slice(5, 7)}`);
  const max = Math.max(1, ...buckets.map((b) => b.n));
  const step = Math.ceil(buckets.length / 12); // sana yozuvlari ustma-ust tushmasligi uchun
  return (
    <div>
      <div className="mb-2 text-xs text-slate-400">{t(mode === "day" ? "report.perDay" : mode === "week" ? "report.perWeek" : "report.perMonth")}</div>
      <div className="flex h-40 items-end gap-[3px]">
        {buckets.map((b) => (
          <div key={b.key} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${label(b.key)}: ${t("report.k.leads")} ${b.n}, ${t("report.k.contacted")} ${b.contacted}`}>
            {b.n > 0 && buckets.length <= 40 && <span className="mb-0.5 text-center text-[10px] tabular-nums text-slate-500">{b.n}</span>}
            <div className="relative w-full rounded-t bg-sky-200" style={{ height: `${(b.n / max) * 85}%` }}>
              <div className="absolute bottom-0 w-full rounded-t bg-sky-600" style={{ height: b.n ? `${(b.contacted / b.n) * 100}%` : 0 }} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[3px]">
        {buckets.map((b, i) => <span key={b.key} className="min-w-0 flex-1 truncate text-center text-[10px] text-slate-400">{i % step === 0 ? label(b.key) : ""}</span>)}
      </div>
      <div className="mt-2 flex gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-sky-200" /> {t("report.k.leads")}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-sky-600" /> {t("report.k.contacted")}</span>
      </div>
    </div>
  );
}

function CountsTable({ rows, first }: { rows: ({ key: string } & ReportCounts)[]; first: string }) {
  const { t } = useLanguage();
  if (!rows.length) return <p className="text-sm text-slate-400">—</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500">
          <th className="py-2 pr-3 font-medium">{first}</th>
          {(["report.k.leads", "report.k.contacted", "report.k.meetings", "report.k.contracts", "report.k.unqualified"] as TranslationKey[]).map((k) => <th key={k} className="px-2 py-2 text-right font-medium">{t(k)}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="py-2 pr-3 text-slate-800">{r.key}</td>
              <td className="px-2 py-2 text-right tabular-nums font-semibold">{r.n}</td>
              <td className="px-2 py-2 text-right tabular-nums">{r.contacted} <span className="text-slate-400">({pct(r.contacted, r.n)}%)</span></td>
              <td className="px-2 py-2 text-right tabular-nums">{r.meetings}</td>
              <td className="px-2 py-2 text-right tabular-nums text-emerald-700">{r.contracts} <span className="text-slate-400">({pct(r.contracts, r.n)}%)</span></td>
              <td className="px-2 py-2 text-right tabular-nums text-rose-600">{r.unqualified}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Xodimlar: kim nechta lid bilan ishlagani va natijalari (bosqichlar tarixidan) */
function WorkersTable({ rows }: { rows: { key: string; handled: number; firstContacts: number; followUps: number; meetings: number; contracts: number; unqualified: number }[] }) {
  const { t } = useLanguage();
  if (!rows.length) return <p className="text-sm text-slate-400">{t("report.noWorkers")}</p>;
  const cols: [TranslationKey, keyof (typeof rows)[number], string?][] = [
    ["report.w.handled", "handled"], ["report.w.firstContacts", "firstContacts"], ["report.w.followUps", "followUps"],
    ["report.w.meetings", "meetings"], ["report.w.contracts", "contracts", "text-emerald-700"], ["report.w.unqualified", "unqualified", "text-rose-600"],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500">
          <th className="py-2 pr-3 font-medium">{t("report.operator")}</th>
          {cols.map(([k]) => <th key={k} className="px-2 py-2 text-right font-medium">{t(k)}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="py-2 pr-3 text-slate-800">{r.key}</td>
              {cols.map(([k, f, cls], i) => <td key={k} className={clsx("px-2 py-2 text-right tabular-nums", i === 0 && "font-semibold", cls)}>{r[f]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-400">{t("report.w.hint")}</p>
    </div>
  );
}

/** Suhbat sifati (Claude AI): xodimlar bo'yicha o'rtacha baho va mezonlar. Tahlil bo'lmasa - ko'rsatilmaydi. */
function AiQualityCard({ from, to }: { from: string; to: string }) {
  const { t } = useLanguage();
  const { data } = useQuery({ queryKey: ["calls", "ai-quality", from, to], queryFn: () => fetchAiQuality(from, to) });
  if (!data?.total) return null;
  return (
    <Card title={`${t("ai.report.title")} · ${t("ai.report.avg")}: ${data.avg ?? "—"}/100 · ${t("ai.report.calls", { n: data.total })}`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="py-2 pr-3 font-medium">{t("report.operator")}</th>
            <th className="px-2 py-2 text-right font-medium">{t("ai.report.n")}</th>
            <th className="px-2 py-2 text-right font-medium">{t("ai.report.score")}</th>
            {CRITERIA.map((c) => <th key={c} className="px-2 py-2 text-right font-medium">{t(`ai.crit.${c}` as TranslationKey)}</th>)}
            <th className="px-2 py-2 text-right font-medium">{t("ai.report.mistakes")}</th>
            <th className="px-2 py-2 text-right font-medium">{t("ai.report.compliance")}</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {data.workers.map((w) => (
              <tr key={w.userId ?? "-"}>
                <td className="py-2 pr-3 text-slate-800">{w.name ?? t("ai.report.unknown")}</td>
                <td className="px-2 py-2 text-right tabular-nums">{w.count}</td>
                <td className="px-2 py-2 text-right"><span className={clsx("rounded-full px-2 py-0.5 text-xs font-semibold", scoreTone(w.avg))}>{w.avg}</span></td>
                {CRITERIA.map((c) => <td key={c} className="px-2 py-2 text-right tabular-nums text-slate-600">{w.criteria[c] ?? "—"}</td>)}
                <td className="px-2 py-2 text-right tabular-nums text-rose-600">{w.mistakes}</td>
                <td className="px-2 py-2 text-right tabular-nums text-amber-700">{w.compliance}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-400">{t("ai.report.hint")}</p>
      </div>
    </Card>
  );
}
