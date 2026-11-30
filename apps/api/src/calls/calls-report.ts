import * as XLSX from "xlsx";
import { businessHoursBetween, type WorkCalendar } from "./lead-sla";

/**
 * Lidlar hisoboti: Excel (bir nechta varaq) va Power BI uchun CSV. Ikkalasida ham "Lidlar" jadvali bir xil -
 * har bir lid bitta qator (Power BI shu jadvaldan diagrammalar quradi). Vaqtlar Toshkent vaqtida.
 */

export const STAGE_UZ: Record<string, string> = {
  NEW: "Yangi lead", INFO_GIVEN: "Ma'lumot berildi", CALLBACK: "Qayta bog'lanish", MEETING: "Uchrashuv belgilandi",
  VISITED: "Ofisga keldi", REVIEW: "Loyiha o'rganish jarayonida", CONTRACT: "Shartnoma qilindi", UNQUALIFIED: "Sifatsiz lead",
};
export const LOSS_UZ: Record<string, string> = {
  COLLATERAL: "Garov to'g'ri kelmadi", MARKUP: "Ustama qimmatlik qildi", ISLAMIC: "Islomiy moliya xohlamadi",
  PHONE_OFF: "Telefon o'chirilgan", FOLLOWUP: "Qayta aloqaga chiqildi", TERM: "Muddat", OTHER: "Boshqa",
};
export const CATEGORY_UZ: Record<string, string> = { RAW: "Xom-ashyo", CAR: "Mashina", REAL_ESTATE: "Turar / noturar joy", SPECIAL: "Maxsus texnika" };
/** Natijaga yetgan (uchrashuv va undan keyingi) bosqichlar */
const MEETING_PLUS = ["MEETING", "VISITED", "REVIEW", "CONTRACT"];

export interface ReportLead {
  id: string; createdAt: Date; name: string; phone: string | null; source: string | null; stage: string;
  respondedAt: Date | null; resolvedAt: Date | null; meetingAt: Date | null; callbackAt: Date | null; callbackCount: number;
  lossReasons: string[]; lossTerm: string | null; lossNote: string | null;
  projectCategories: string[]; projectRawCollateral: boolean | null; projectAsset: string | null; projectPurpose: string | null;
  projectAmount: number | null; projectTermMonths: number | null; projectHasDownPayment: boolean | null; projectDownPayment: number | null;
  metaPlatform: string | null; metaCampaignName: string | null; metaFormName: string | null;
  owner: { fullName: string } | null;
  /** Xodimlar (operatorlar) bajargan o'zgarishlar (bosqich, qayta aloqa) - kim ishlaganini aniqlash uchun */
  stageLogs: { fromStage: string | null; toStage: string; callbackAt: Date | null; createdAt: Date; user: { id: string; fullName: string; firstName: string | null; lastName: string | null } | null }[];
}

/** Xodim ismi: ism-familiya (bo'lsa), aks holda to'liq ism */
const personName = (u: { fullName: string; firstName: string | null; lastName: string | null }) => [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.fullName;
/** Lid bilan oxirgi ishlagan xodim */
export const lastWorker = (l: ReportLead) => { const u = [...l.stageLogs].reverse().find((x) => x.user)?.user; return u ? personName(u) : ""; };

/**
 * Xodimlar bo'yicha: kimlar lidlar bilan ishlagani (bosqichlar tarixi bo'yicha): ishlagan lidlar, birinchi aloqa
 * ("Yangi lead"dan o'tkazgan), qayta aloqalar, uchrashuv belgilagan, shartnomaga va "Sifatsiz"ga o'tkazgan.
 */
export function workerStats(leads: ReportLead[]) {
  const m = new Map<string, { key: string; handled: Set<string>; firstContacts: number; followUps: number; meetings: number; contracts: number; unqualified: number }>();
  for (const l of leads) {
    for (const g of l.stageLogs) {
      if (!g.user || !g.fromStage) continue; // lid yaratilishi (administrator qo'shgan) ishlash hisoblanmaydi
      const r = m.get(g.user.id) ?? { key: personName(g.user), handled: new Set<string>(), firstContacts: 0, followUps: 0, meetings: 0, contracts: 0, unqualified: 0 };
      r.handled.add(l.id);
      if (g.fromStage === "NEW" && g.toStage !== "NEW") r.firstContacts++;
      if (g.callbackAt) r.followUps++;
      if (g.toStage !== g.fromStage) {
        if (g.toStage === "MEETING") r.meetings++;
        if (g.toStage === "CONTRACT") r.contracts++;
        if (g.toStage === "UNQUALIFIED") r.unqualified++;
      }
      m.set(g.user.id, r);
    }
  }
  return [...m.values()].map((r) => ({ ...r, handled: r.handled.size })).sort((a, b) => b.handled - a.handled);
}

const TZ = 5 * 3600_000;
/** "2026-11-24 14:05" (Toshkent) */
export const fmt = (d: Date | null | undefined) => (d ? new Date(d.getTime() + TZ).toISOString().slice(0, 16).replace("T", " ") : "");
const day = (d: Date) => new Date(d.getTime() + TZ).toISOString().slice(0, 10);

/** Toshkent kunlari bo'yicha [from 00:00, to 24:00) */
export function periodRange(from: string, to: string) {
  const start = new Date(`${from}T00:00:00+05:00`);
  const end = new Date(new Date(`${to}T00:00:00+05:00`).getTime() + 86_400_000);
  return { start, end };
}

/** Qayta aloqalar soni (eski lidlarda hisoblagich bo'lmagan - vaqti bor bo'lsa kamida 1) */
export const followUps = (l: { callbackCount: number; callbackAt: Date | null }) => Math.max(l.callbackCount, l.callbackAt ? 1 : 0);

export function sourceOf(l: ReportLead) {
  if (l.metaPlatform === "ig") return "Instagram";
  if (l.metaPlatform === "fb" || l.metaPlatform) return "Facebook";
  if (l.source === "IP-telefoniya") return "IP-telefoniya";
  return l.source?.trim() || "Boshqa";
}

export function leadRows(leads: ReportLead[], cal: WorkCalendar) {
  return leads.map((l) => ({
    "ID": l.id,
    "Kelgan vaqt": fmt(l.createdAt),
    "Kelgan kun": day(l.createdAt),
    "Ism": l.name,
    "Telefon": l.phone ?? "",
    "Manba": sourceOf(l),
    "Kampaniya": l.metaCampaignName ?? "",
    "Forma": l.metaFormName ?? "",
    "Bosqich": STAGE_UZ[l.stage] ?? l.stage,
    "Xodim": lastWorker(l),
    "Birinchi aloqa": fmt(l.respondedAt),
    "Qayta aloqalar soni": followUps(l),
    "Qayta aloqa vaqti": fmt(l.callbackAt),
    "Uchrashuv vaqti": fmt(l.meetingAt),
    "Natija vaqti": fmt(l.resolvedAt),
    "Uchrashuv belgilangan": MEETING_PLUS.includes(l.stage) ? 1 : 0,
    "Shartnoma": l.stage === "CONTRACT" ? 1 : 0,
    "Sifatsiz": l.stage === "UNQUALIFIED" ? 1 : 0,
    "Rad etish sabablari": l.lossReasons.map((r) => (r === "TERM" && l.lossTerm ? `Muddat: ${l.lossTerm}` : LOSS_UZ[r] ?? r)).join("; "),
    "Rad etish izohi": l.lossNote ?? "",
    "Loyiha turi": l.projectCategories.map((c) => CATEGORY_UZ[c] ?? c).join("; "),
    "Garov (xom-ashyo)": l.projectRawCollateral === null ? "" : l.projectRawCollateral ? "Bor" : "Yo'q",
    "Aktiv": l.projectAsset ?? "",
    "Loyiha maqsadi": l.projectPurpose ?? "",
    "Summa (so'm)": l.projectAmount ?? "",
    "Muddat (oy)": l.projectTermMonths ?? "",
    "Oldindan to'lov (so'm)": l.projectHasDownPayment ? l.projectDownPayment ?? "" : l.projectHasDownPayment === false ? 0 : "",
  }));
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "—");

/** Davr xulosasi (kalitlar bilan - interfeys o'zi tarjima qiladi; Excel ham shundan quriladi) */
export function buildSummary(leads: ReportLead[], cal: WorkCalendar, from: string, to: string) {
  const resp = (ls: ReportLead[]) => ls.filter((l) => l.respondedAt).map((l) => businessHoursBetween(l.createdAt, l.respondedAt!, cal));
  const avgNum = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  const count = (ls: ReportLead[]) => ({
    n: ls.length,
    contacted: ls.filter((l) => l.respondedAt).length,
    avgResponse: avgNum(resp(ls)),
    meetings: ls.filter((l) => MEETING_PLUS.includes(l.stage)).length,
    contracts: ls.filter((l) => l.stage === "CONTRACT").length,
    unqualified: ls.filter((l) => l.stage === "UNQUALIFIED").length,
  });
  const group = (key: (l: ReportLead) => string) => {
    const m = new Map<string, ReportLead[]>();
    for (const l of leads) m.set(key(l), [...(m.get(key(l)) ?? []), l]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, ls]) => ({ key: k, ...count(ls) }));
  };
  const { start, end } = periodRange(from, to);
  const days: ({ day: string } & ReturnType<typeof count>)[] = [];
  for (let t = start.getTime(); t < end.getTime(); t += 86_400_000) {
    const d = day(new Date(t));
    days.push({ day: d, ...count(leads.filter((l) => day(l.createdAt) === d)) });
  }
  const unq = leads.filter((l) => l.stage === "UNQUALIFIED");
  return {
    from, to,
    totals: { ...count(leads), followLeads: leads.filter((l) => followUps(l) > 0).length, followTotal: leads.reduce((a, l) => a + followUps(l), 0) },
    stages: Object.keys(STAGE_UZ).map((s) => ({ stage: s, n: leads.filter((l) => l.stage === s).length })),
    sources: group(sourceOf),
    operators: workerStats(leads),
    loss: [...Object.keys(LOSS_UZ).map((r) => ({ reason: r, n: unq.filter((l) => l.lossReasons.includes(r)).length })), { reason: "NONE", n: unq.filter((l) => !l.lossReasons.length).length }],
    categories: Object.keys(CATEGORY_UZ).map((c) => {
      const ls = leads.filter((l) => l.projectCategories.includes(c));
      const sums = ls.map((l) => l.projectAmount).filter((x): x is number => typeof x === "number");
      return { category: c, n: ls.length, contracts: ls.filter((l) => l.stage === "CONTRACT").length, avgAmount: sums.length ? Math.round(sums.reduce((a, b) => a + b, 0) / sums.length) : null };
    }),
    days,
  };
}
export type ReportSummary = ReturnType<typeof buildSummary>;

/** Excel: Xulosa, Lidlar, Kunlar, Manbalar, Rad etish sabablari, Loyiha turlari */
export function buildWorkbook(leads: ReportLead[], cal: WorkCalendar, from: string, to: string): Buffer {
  const rows = leadRows(leads, cal);
  const s = buildSummary(leads, cal, from, to);
  const T = s.totals;
  const dash = (v: number | null) => (v === null ? "—" : v);
  const summary: (string | number)[][] = [
    ["Lidlar hisoboti", `${from} — ${to}`],
    ["Tuzilgan", fmt(new Date())],
    [],
    ["Ko'rsatkich", "Qiymat", "Ulush"],
    ["Kelgan lidlar", T.n, ""],
    ["Aloqaga chiqilgan", T.contacted, pct(T.contacted, T.n)],
    ["Javob berilmagan", T.n - T.contacted, pct(T.n - T.contacted, T.n)],
    ["Qayta aloqa belgilangan lidlar", T.followLeads, pct(T.followLeads, T.n)],
    ["Jami qayta aloqalar", T.followTotal, ""],
    ["Uchrashuv belgilangan (va keyingi bosqichlar)", T.meetings, pct(T.meetings, T.n)],
    ["Shartnoma qilingan", T.contracts, pct(T.contracts, T.n)],
    ["Sifatsiz (rad etilgan)", T.unqualified, pct(T.unqualified, T.n)],
    [],
    ["Hozirgi bosqich", "Lidlar", "Ulush"],
    ...s.stages.map((x) => [STAGE_UZ[x.stage], x.n, pct(x.n, T.n)]),
  ];
  const days: (string | number)[][] = [["Kun", "Lidlar", "Aloqaga chiqilgan", "Uchrashuv+", "Shartnoma", "Sifatsiz"], ...s.days.map((d) => [d.day, d.n, d.contacted, d.meetings, d.contracts, d.unqualified])];
  const sources: (string | number)[][] = [["Manba", "Lidlar", "Aloqaga chiqilgan", "Uchrashuv+", "Shartnoma", "Sifatsiz", "Konversiya (shartnoma)"],
    ...s.sources.map((x) => [x.key, x.n, x.contacted, x.meetings, x.contracts, x.unqualified, pct(x.contracts, x.n)])];
  const operators: (string | number)[][] = [["Xodim", "Ishlagan lidlar", "Birinchi aloqa", "Qayta aloqalar", "Uchrashuv belgilagan", "Shartnoma", "Sifatsizga o'tkazgan"],
    ...s.operators.map((x) => [x.key, x.handled, x.firstContacts, x.followUps, x.meetings, x.contracts, x.unqualified])];
  const loss: (string | number)[][] = [["Rad etish sababi", "Lidlar", "Sifatsizlar ichida ulush"], ...s.loss.map((x) => [x.reason === "NONE" ? "Sabab ko'rsatilmagan" : LOSS_UZ[x.reason], x.n, pct(x.n, T.unqualified)])];
  const cats: (string | number)[][] = [["Loyiha turi", "Lidlar", "Shartnoma", "O'rtacha summa (so'm)"], ...s.categories.map((x) => [CATEGORY_UZ[x.category], x.n, x.contracts, dash(x.avgAmount)])];

  const wb = XLSX.utils.book_new();
  const add = (name: string, ws: XLSX.WorkSheet, widths: number[]) => { ws["!cols"] = widths.map((w) => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, name); };
  add("Xulosa", XLSX.utils.aoa_to_sheet(summary), [44, 14, 10]);
  const lw = rows.length ? Object.keys(rows[0]).map((k) => Math.min(40, Math.max(k.length + 2, 12))) : [20];
  add("Lidlar", rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([["Bu davrda lid yo'q"]]), lw);
  add("Kunlar", XLSX.utils.aoa_to_sheet(days), [12, 10, 18, 12, 12, 10]);
  add("Manbalar", XLSX.utils.aoa_to_sheet(sources), [20, 10, 18, 12, 12, 10, 22]);
  add("Xodimlar", XLSX.utils.aoa_to_sheet(operators), [28, 16, 15, 15, 20, 12, 20]);
  add("Rad etish sabablari", XLSX.utils.aoa_to_sheet(loss), [30, 10, 24]);
  add("Loyiha turlari", XLSX.utils.aoa_to_sheet(cats), [24, 10, 12, 22]);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/** Power BI uchun CSV (UTF-8 BOM - Excel/Power BI kirill va o'zbek harflarini to'g'ri o'qiydi) */
export function buildCsv(leads: ReportLead[], cal: WorkCalendar): string {
  const rows = leadRows(leads, cal);
  const head = rows.length ? Object.keys(rows[0]) : Object.keys(leadRows([{ id: "", createdAt: new Date(), name: "", phone: null, source: null, stage: "NEW", respondedAt: null, resolvedAt: null, meetingAt: null, callbackAt: null, callbackCount: 0, lossReasons: [], lossTerm: null, lossNote: null, projectCategories: [], projectRawCollateral: null, projectAsset: null, projectPurpose: null, projectAmount: null, projectTermMonths: null, projectHasDownPayment: null, projectDownPayment: null, metaPlatform: null, metaCampaignName: null, metaFormName: null, owner: null, stageLogs: [] }], cal)[0]);
  const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + [head.join(","), ...rows.map((r) => head.map((h) => esc((r as Record<string, unknown>)[h])).join(","))].join("\r\n") + "\r\n";
}
