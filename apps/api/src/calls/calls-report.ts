import { Workbook } from "exceljs";
import { addCharts, type ChartSeries, type ChartSpec } from "./xlsx-charts";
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

/** Davr kunlarini diagramma uchun guruhlash: 62 kungacha - kunlar, 186 kungacha - haftalar, undan ko'p - oylar (veb-hisobot kabi) */
function periodBuckets(days: ReportSummary["days"]) {
  const mode: "day" | "week" | "month" = days.length <= 62 ? "day" : days.length <= 186 ? "week" : "month";
  const keyOf = (d: string) => {
    if (mode === "day") return d;
    if (mode === "month") return d.slice(0, 7);
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
    return x.toISOString().slice(0, 10);
  };
  const out: { key: string; label: string; n: number; contacted: number }[] = [];
  for (const d of days) {
    const k = keyOf(d.day);
    const last = out[out.length - 1];
    if (last && last.key === k) { last.n += d.n; last.contacted += d.contacted; }
    else out.push({ key: k, label: mode === "month" ? `${k.slice(5, 7)}.${k.slice(0, 4)}` : `${k.slice(8, 10)}.${k.slice(5, 7)}`, n: d.n, contacted: d.contacted });
  }
  return { mode, buckets: out };
}

const BRAND = "1E3A8A";
const DATA_SHEET = "Diagramma jadvali";
const DASH_SHEET = "Hisobot";

/**
 * Excel: birinchi varaq "Hisobot" - veb-hisobotdagi kabi ko'rsatkich kartochkalari va haqiqiy Excel diagrammalari
 * (kelgan lidlar, bosqichlar, rad etish sabablari, manbalar, loyiha turlari, xodimlar); keyin jadvallar: Xulosa, Lidlar,
 * Kunlar, Manbalar, Xodimlar, Rad etish sabablari, Loyiha turlari va diagrammalar ma'lumoti.
 */
export async function buildWorkbook(leads: ReportLead[], cal: WorkCalendar, from: string, to: string): Promise<Buffer> {
  const rows = leadRows(leads, cal);
  const s = buildSummary(leads, cal, from, to);
  const T = s.totals;
  const dash = (v: number | null) => (v === null ? "—" : v);
  const wb = new Workbook();
  wb.creator = "WAFA Call-markaz";
  wb.created = new Date();

  // ---------- Hisobot (dashboard) ----------
  const d = wb.addWorksheet(DASH_SHEET, {
    views: [{ showGridLines: false }], properties: { tabColor: { argb: "FF" + BRAND } },
    // Chop etilganda A4 eniga sig'adi
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
  });
  d.columns = Array.from({ length: 12 }, () => ({ width: 12.5 }));
  d.mergeCells("A1:L1");
  d.getCell("A1").value = "Lidlar hisoboti";
  d.getCell("A1").font = { size: 20, bold: true, color: { argb: "FF0F172A" } };
  d.getRow(1).height = 30;
  d.mergeCells("A2:L2");
  d.getCell("A2").value = `Davr: ${from} — ${to}   ·   Tuzilgan: ${fmt(new Date())}`;
  d.getCell("A2").font = { size: 10, color: { argb: "FF64748B" } };
  const kpis: [string, number, string][] = [
    ["KELGAN LIDLAR", T.n, ""],
    ["ALOQAGA CHIQILGAN", T.contacted, pct(T.contacted, T.n)],
    ["QAYTA ALOQA", T.followLeads, `jami ${T.followTotal} ta`],
    ["UCHRASHUV+", T.meetings, pct(T.meetings, T.n)],
    ["SHARTNOMA", T.contracts, pct(T.contracts, T.n)],
    ["SIFATSIZ", T.unqualified, pct(T.unqualified, T.n)],
  ];
  const border = { style: "thin" as const, color: { argb: "FFE2E8F0" } };
  kpis.forEach(([label, value, sub], i) => {
    const c1 = String.fromCharCode(65 + i * 2), c2 = String.fromCharCode(66 + i * 2);
    const tone = i === 4 ? "FF047857" : i === 5 ? "FFBE123C" : "FF0F172A";
    for (const [r, v, font] of [
      [4, label, { size: 9, bold: true, color: { argb: "FF94A3B8" } }],
      [5, value, { size: 22, bold: true, color: { argb: tone } }],
      [6, sub, { size: 9, color: { argb: "FF64748B" } }],
    ] as const) {
      d.mergeCells(`${c1}${r}:${c2}${r}`);
      const cell = d.getCell(`${c1}${r}`);
      cell.value = v as string | number;
      cell.font = font;
      cell.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
      for (const c of [c1, c2]) {
        const x = d.getCell(`${c}${r}`);
        x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
        x.border = { left: c === c1 ? border : undefined, right: c === c2 ? border : undefined, top: r === 4 ? border : undefined, bottom: r === 6 ? border : undefined };
      }
    }
  });
  d.getRow(5).height = 32;

  // ---------- Diagrammalar uchun ma'lumot ----------
  const { mode, buckets } = periodBuckets(s.days);
  const workers = [...s.operators].sort((a, b) => b.handled - a.handled).slice(0, 15);
  const tables: { col: number; head: string[]; rows: (string | number)[][] }[] = [
    { col: 1, head: [mode === "day" ? "Kun" : mode === "week" ? "Hafta (dushanbadan)" : "Oy", "Kelgan lidlar", "Aloqaga chiqilgan"], rows: buckets.map((b) => [b.label, b.n, b.contacted]) },
    { col: 5, head: ["Bosqich", "Lidlar"], rows: s.stages.map((x) => [STAGE_UZ[x.stage] ?? x.stage, x.n]) },
    { col: 8, head: ["Rad etish sababi", "Lidlar"], rows: s.loss.map((x) => [x.reason === "NONE" ? "Sabab ko'rsatilmagan" : LOSS_UZ[x.reason] ?? x.reason, x.n]) },
    { col: 11, head: ["Manba", "Kelgan lidlar", "Aloqaga chiqilgan", "Uchrashuv+", "Shartnoma", "Sifatsiz"], rows: s.sources.map((x) => [x.key, x.n, x.contacted, x.meetings, x.contracts, x.unqualified]) },
    { col: 18, head: ["Loyiha turi", "Lidlar"], rows: s.categories.map((x) => [CATEGORY_UZ[x.category] ?? x.category, x.n]) },
    { col: 21, head: ["Xodim", "Ishlagan lidlar", "Uchrashuv belgilagan", "Shartnoma", "Sifatsizga o'tkazgan"], rows: workers.map((x) => [x.key, x.handled, x.meetings, x.contracts, x.unqualified]) },
  ];
  const colL = (n: number) => { let x = "", k = n; while (k > 0) { const m = (k - 1) % 26; x = String.fromCharCode(65 + m) + x; k = Math.floor((k - 1) / 26); } return x; };
  const ref = (col: number, n: number) => `'${DATA_SHEET}'!$${colL(col)}$2:$${colL(col)}$${n + 1}`;
  const head = (col: number) => `'${DATA_SHEET}'!$${colL(col)}$1`;
  const ser = (t: (typeof tables)[number], j: number, color: string, extra: Partial<ChartSeries> = {}): ChartSeries => ({
    name: t.head[j], nameRef: head(t.col + j), ref: ref(t.col + j, t.rows.length), values: t.rows.map((r) => Number(r[j]) || 0), color, ...extra,
  });
  const cats = (t: (typeof tables)[number]) => ({ catRef: ref(t.col, t.rows.length), categories: t.rows.map((r) => String(r[0])) });
  const [tPeriod, tStage, tLoss, tSrc, tCat, tWork] = tables;

  const charts: ChartSpec[] = [];
  let row = 7;
  charts.push({
    title: `Kelgan lidlar (${mode === "day" ? "kunlar" : mode === "week" ? "haftalar" : "oylar"} bo'yicha)`, dir: "col", ...cats(tPeriod),
    series: [ser(tPeriod, 1, "BAE6FD", { labels: buckets.length <= 40 }), ser(tPeriod, 2, "0284C7")],
    overlap: 100, gapWidth: 40, legend: true, from: { col: 0, row }, to: { col: 12, row: row + 18 },
  });
  row += 19;
  const stageColors: Record<number, string> = {};
  s.stages.forEach((x, i) => { if (x.stage === "CONTRACT") stageColors[i] = "10B981"; if (x.stage === "UNQUALIFIED") stageColors[i] = "FB7185"; });
  charts.push({ title: "Hozirgi bosqichlar", dir: "bar", ...cats(tStage), series: [ser(tStage, 1, "0EA5E9", { labels: true, pointColors: stageColors })], gapWidth: 50, from: { col: 0, row }, to: { col: 6, row: row + 18 } });
  charts.push({ title: "Rad etish sabablari", dir: "bar", ...cats(tLoss), series: [ser(tLoss, 1, "FB7185", { labels: true })], gapWidth: 50, from: { col: 6, row }, to: { col: 12, row: row + 18 } });
  row += 19;
  if (tSrc.rows.length) {
    charts.push({
      title: "Manbalar", dir: "col", ...cats(tSrc), legend: true, gapWidth: 80,
      series: [ser(tSrc, 1, "BAE6FD", { labels: true }), ser(tSrc, 2, "0284C7", { labels: true }), ser(tSrc, 3, "6366F1", { labels: true }), ser(tSrc, 4, "10B981", { labels: true }), ser(tSrc, 5, "FB7185", { labels: true })],
      from: { col: 0, row }, to: { col: 6, row: row + 18 },
    });
  }
  charts.push({ title: "Loyiha turlari", dir: "bar", ...cats(tCat), series: [ser(tCat, 1, BRAND, { labels: true })], gapWidth: 60, from: { col: tSrc.rows.length ? 6 : 0, row }, to: { col: 12, row: row + 18 } });
  row += 19;
  if (tWork.rows.length) {
    charts.push({
      title: "Xodimlar", dir: "col", ...cats(tWork), legend: true, gapWidth: 80,
      series: [ser(tWork, 1, "0284C7", { labels: true }), ser(tWork, 2, "6366F1", { labels: true }), ser(tWork, 3, "10B981", { labels: true }), ser(tWork, 4, "FB7185", { labels: true })],
      from: { col: 0, row }, to: { col: 12, row: row + 18 },
    });
    row += 19;
  }
  d.mergeCells(`A${row + 1}:L${row + 1}`);
  d.getCell(`A${row + 1}`).value = "Batafsil jadvallar keyingi varaqlarda: Xulosa, Lidlar (har bir lid), Kunlar, Manbalar, Xodimlar, Rad etish sabablari, Loyiha turlari.";
  d.getCell(`A${row + 1}`).font = { size: 9, italic: true, color: { argb: "FF94A3B8" } };

  // ---------- Jadvallar ----------
  const table = (name: string, data: (string | number)[][], widths: number[], opts: { filter?: boolean } = {}) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    data.forEach((r) => ws.addRow(r));
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + BRAND } };
    h.alignment = { vertical: "middle", wrapText: true };
    h.height = 30;
    if (opts.filter && data.length > 1) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: data[0].length } };
    return ws;
  };
  const summary: (string | number)[][] = [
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
  const sx = table("Xulosa", summary, [44, 14, 10]);
  const stHead = sx.getRow(11);
  stHead.font = { bold: true };
  const lead = rows.length ? [Object.keys(rows[0]), ...rows.map((r) => Object.values(r) as (string | number)[])] : [["Bu davrda lid yo'q"]];
  table("Lidlar", lead, rows.length ? Object.keys(rows[0]).map((k) => Math.min(40, Math.max(k.length + 2, 12))) : [20], { filter: true });
  table("Kunlar", [["Kun", "Lidlar", "Aloqaga chiqilgan", "Uchrashuv+", "Shartnoma", "Sifatsiz"], ...s.days.map((x) => [x.day, x.n, x.contacted, x.meetings, x.contracts, x.unqualified])], [12, 10, 18, 12, 12, 10]);
  table("Manbalar", [["Manba", "Lidlar", "Aloqaga chiqilgan", "Uchrashuv+", "Shartnoma", "Sifatsiz", "Konversiya (shartnoma)"],
    ...s.sources.map((x) => [x.key, x.n, x.contacted, x.meetings, x.contracts, x.unqualified, pct(x.contracts, x.n)])], [20, 10, 18, 12, 12, 10, 22]);
  table("Xodimlar", [["Xodim", "Ishlagan lidlar", "Birinchi aloqa", "Qayta aloqalar", "Uchrashuv belgilagan", "Shartnoma", "Sifatsizga o'tkazgan"],
    ...s.operators.map((x) => [x.key, x.handled, x.firstContacts, x.followUps, x.meetings, x.contracts, x.unqualified])], [28, 16, 15, 15, 20, 12, 20]);
  table("Rad etish sabablari", [["Rad etish sababi", "Lidlar", "Sifatsizlar ichida ulush"], ...s.loss.map((x) => [x.reason === "NONE" ? "Sabab ko'rsatilmagan" : LOSS_UZ[x.reason], x.n, pct(x.n, T.unqualified)])], [30, 10, 24]);
  table("Loyiha turlari", [["Loyiha turi", "Lidlar", "Shartnoma", "O'rtacha summa (so'm)"], ...s.categories.map((x) => [CATEGORY_UZ[x.category], x.n, x.contracts, dash(x.avgAmount)])], [24, 10, 12, 22]);
  // Diagrammalar ma'lumoti - oxirgi varaq (diagrammalar shu kataklarga havola qiladi)
  const ds = wb.addWorksheet(DATA_SHEET);
  for (const t of tables) {
    t.head.forEach((h, j) => { const c = ds.getCell(1, t.col + j); c.value = h; c.font = { bold: true }; });
    t.rows.forEach((r, i) => r.forEach((v, j) => { ds.getCell(i + 2, t.col + j).value = v; }));
    t.head.forEach((h, j) => { ds.getColumn(t.col + j).width = j === 0 ? 24 : Math.max(10, h.length + 2); });
  }

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return addCharts(buf, DASH_SHEET, charts);
}

/** Power BI uchun CSV (UTF-8 BOM - Excel/Power BI kirill va o'zbek harflarini to'g'ri o'qiydi) */
export function buildCsv(leads: ReportLead[], cal: WorkCalendar): string {
  const rows = leadRows(leads, cal);
  const head = rows.length ? Object.keys(rows[0]) : Object.keys(leadRows([{ id: "", createdAt: new Date(), name: "", phone: null, source: null, stage: "NEW", respondedAt: null, resolvedAt: null, meetingAt: null, callbackAt: null, callbackCount: 0, lossReasons: [], lossTerm: null, lossNote: null, projectCategories: [], projectRawCollateral: null, projectAsset: null, projectPurpose: null, projectAmount: null, projectTermMonths: null, projectHasDownPayment: null, projectDownPayment: null, metaPlatform: null, metaCampaignName: null, metaFormName: null, owner: null, stageLogs: [] }], cal)[0]);
  const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + [head.join(","), ...rows.map((r) => head.map((h) => esc((r as Record<string, unknown>)[h])).join(","))].join("\r\n") + "\r\n";
}
