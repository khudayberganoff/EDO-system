import { apiClient } from "./client";

// ---------- Lidlar (Kanban) ----------

/** Garov to'g'ri kelmadi | Ustama qimmatlik qildi | Islomiy moliya xohlamadi | Muddat */
export type LossReason = "COLLATERAL" | "MARKUP" | "ISLAMIC" | "PHONE_OFF" | "FOLLOWUP" | "TERM" | "OTHER";
/** Lid oynasidagi tartib: "Boshqa" - qo'shimcha izoh oldidan */
export const LOSS_REASONS: LossReason[] = ["COLLATERAL", "MARKUP", "ISLAMIC", "PHONE_OFF", "FOLLOWUP", "TERM", "OTHER"];
/** Loyiha turlari: xom-ashyo, mashina, turar/noturar joy, maxsus texnika */
export type ProjectCategory = "RAW" | "CAR" | "REAL_ESTATE" | "SPECIAL";
export const PROJECT_CATEGORIES: ProjectCategory[] = ["RAW", "CAR", "REAL_ESTATE", "SPECIAL"];

export type LeadStage = "NEW" | "INFO_GIVEN" | "CALLBACK" | "MEETING" | "VISITED" | "REVIEW" | "CONTRACT" | "UNQUALIFIED";

export interface Lead {
  id: string;
  name: string;
  phone: string | null;
  source: string | null;
  note: string | null;
  stage: LeadStage;
  meetingAt: string | null;
  callbackAt: string | null;
  stageChangedAt: string;
  createdAt: string;
  owner: { id: string; fullName: string; position?: string | null } | null;
  /** Rad etish sabablari (tanlansa lid "Sifatsiz lead"ga o'tadi) va mijoz so'ragan muddat */
  lossReasons?: LossReason[];
  lossTerm?: string | null;
  /** Rad etish bo'yicha qo'shimcha izoh */
  lossNote?: string | null;
  /** Loyiha haqida: aktiv, moliyalashtirish summasi (so'm), muddati (oy), oldindan to'lov */
  projectAsset?: string | null;
  /** Loyiha maqsadi (erkin izoh) */
  projectPurpose?: string | null;
  projectAmount?: number | null;
  projectTermMonths?: number | null;
  projectHasDownPayment?: boolean | null;
  projectDownPayment?: number | null;
  projectCategories?: ProjectCategory[];
  /** Xom-ashyo loyihasida garov bormi */
  projectRawCollateral?: boolean | null;
  /** Necha marta qayta aloqa belgilangan */
  callbackCount?: number;
  /** Birinchi javob va natija (uchrashuv / sifatsiz) vaqtlari */
  respondedAt?: string | null;
  resolvedAt?: string | null;
  /** Ish muddatlari: 1 ish kunida (8 soat) javob, 72 ish soatida natija (faqat ish vaqti) */
  sla?: LeadSla;
  /** Facebook / Instagram lid formasidan kelgan bo'lsa */
  metaLeadgenId?: string | null;
  metaFormName?: string | null;
  metaCampaignName?: string | null;
  metaAdsetName?: string | null;
  metaAdName?: string | null;
  metaPlatform?: string | null;
  phoneCalls?: { direction: "IN" | "OUT"; status: "ANSWERED" | "MISSED" | "BUSY" | "FAILED"; startedAt: string }[];
}

export type LeadInput = Partial<Pick<Lead, "name" | "phone" | "source" | "note" | "stage" | "meetingAt" | "callbackAt" | "lossReasons" | "lossTerm" | "lossNote" | "projectAsset" | "projectPurpose" | "projectAmount" | "projectTermMonths" | "projectHasDownPayment" | "projectDownPayment" | "projectCategories" | "projectRawCollateral">>;

export interface LeadSla {
  responseDueAt: string;
  resolveDueAt: string;
  responded: boolean;
  resolved: boolean;
  responseOverdue: boolean;
  resolveOverdue: boolean;
  /** Muddatgacha qolgan ish soatlari (manfiy - kechikkan) */
  responseLeftHours: number | null;
  resolveLeftHours: number | null;
  responseHours: number | null;
  resolveHours: number | null;
}

export interface LeadStageLog {
  id: string;
  fromStage: LeadStage | null;
  toStage: LeadStage;
  /** Shu o'zgarishda belgilangan qayta aloqa vaqti */
  callbackAt?: string | null;
  createdAt: string;
  user: { fullName: string; position: string | null } | null;
  /** Oldingi bosqichda turgan ish soatlari */
  spentHours: number | null;
}

/** Ish vaqti, muddatlar va bayram kunlari */
export interface SlaSettings {
  workStart: string;
  workEnd: string;
  responseHours: number;
  resolveHours: number;
  workingNow: boolean;
  holidays: Holiday[];
}
export interface Holiday { id: string; date: string; name: string; type: "HOLIDAY" | "WORKDAY" }

export const fetchSlaSettings = async () => (await apiClient.get<SlaSettings>("/calls/sla-settings")).data;
export const saveSlaSettings = async (payload: Partial<Pick<SlaSettings, "workStart" | "workEnd" | "responseHours" | "resolveHours">>) =>
  (await apiClient.put("/calls/sla-settings", payload)).data;
export const addHoliday = async (payload: { date: string; name: string; type: "HOLIDAY" | "WORKDAY" }) => (await apiClient.post<Holiday>("/calls/holidays", payload)).data;
export const addDefaultHolidays = async (year: number) => (await apiClient.post<{ added: number }>(`/calls/holidays/defaults?year=${year}`)).data;
export const removeHoliday = async (id: string) => (await apiClient.delete(`/calls/holidays/${id}`)).data;

export async function fetchLeadHistory(id: string) {
  const { data } = await apiClient.get<LeadStageLog[]>(`/calls/leads/${id}/history`);
  return data;
}

export async function fetchLeads() {
  const { data } = await apiClient.get<Lead[]>("/calls/leads");
  return data;
}
export async function createLead(payload: LeadInput & { name: string }) {
  const { data } = await apiClient.post<Lead>("/calls/leads", payload);
  return data;
}
export async function updateLead(id: string, payload: LeadInput) {
  const { data } = await apiClient.patch<Lead>(`/calls/leads/${id}`, payload);
  return data;
}
export async function deleteLead(id: string) {
  const { data } = await apiClient.delete(`/calls/leads/${id}`);
  return data;
}

// ---------- Kalendar ----------

export type CalendarEventType = "MEETING" | "LEAD_CALLBACK";

export interface CalendarEvent {
  id: string;
  type: CalendarEventType;
  at: string;
  allDay: boolean;
  title: string;
  subtitle: string | null;
  phone: string | null;
  leadId?: string;
}

export async function fetchCalendar(from: Date, to: Date) {
  const { data } = await apiClient.get<CalendarEvent[]>("/calls/calendar", { params: { from: from.toISOString(), to: to.toISOString() } });
  return data;
}

// ---------- IP-telefoniya qo'ng'iroqlari ----------

export interface PhoneCall {
  id: string;
  direction: "IN" | "OUT";
  status: "ANSWERED" | "MISSED" | "BUSY" | "FAILED";
  phone: string;
  ourNumber: string | null;
  extension: string | null;
  startedAt: string;
  durationSec: number;
  recordingUrl: string | null;
  hasRecording: boolean;
  lead: { id: string; name: string } | null;
  /** Ichki raqam bo'yicha aniqlangan xodim (javob bergan / qo'ng'iroq qilgan operator) */
  operator?: { id: string; fullName: string; position: string | null } | null;
}

export async function fetchPhoneCalls(params: { direction?: string; status?: string; q?: string; leadId?: string }) {
  const { data } = await apiClient.get<{ items: PhoneCall[]; today: { in: number; out: number; missed: number } }>("/calls/phone-calls", { params });
  return data;
}

// ---------- IP-telefoniya sozlamasi (administrator) ----------

export interface TelephonySettings {
  token: string;
  organizationId: string | null;
  autoLead: boolean;
  retentionDays: number;
  recordingBytes: number;
  recordingCount: number;
  organizations: { id: string; name: string }[];
  last: { at: string; ok: boolean; error: string | null; raw: unknown } | null;
  total: number;
  last24h: number;
}
export async function fetchTelephonySettings() {
  const { data } = await apiClient.get<TelephonySettings>("/telephony/settings");
  return data;
}
export async function saveTelephonySettings(payload: { organizationId?: string; autoLead?: boolean; retentionDays?: number }) {
  const { data } = await apiClient.put("/telephony/settings", payload);
  return data;
}
export async function regenerateTelephonyToken() {
  const { data } = await apiClient.post<{ token: string }>("/telephony/settings/regenerate-token");
  return data;
}

/** Yozuv uchun havola: EDO'da saqlangan bo'lsa qisqa muddatli imzolangan yo'l (API'ga nisbatan), aks holda tashqi havola. */
export async function fetchRecordingLink(callId: string) {
  const { data } = await apiClient.get<{ url: string; external: boolean }>(`/calls/phone-calls/${callId}/recording-link`);
  return { url: data.external ? data.url : `${apiClient.defaults.baseURL ?? ""}${data.url}`, external: data.external };
}

// ---------- CRM mijozlari (majburiyati bor shartnomalar) ----------

export interface CrmClient {
  organization: "wafa_leasing" | "vafo_moliya";
  clientId: string;
  clientName: string;
  clientType: "CITIZEN" | "ORGANIZATION";
  contractNumber: string | null;
  contractDate: string | null;
  contractKind: "MURABAHA" | "LEASING";
  endDate: string | null;
  principalBalance: number | null;
  overdueAmount: number | null;
  dpd: number | null;
  monthlyPayment: number | null;
  paymentDay: number | null;
  nextPaymentDate: string | null;
  firstOverdueDate: string | null;
  daysToPayment: number | null;
  phone: string | null;
  phoneSource: "crm" | "manual" | null;
  crmPhone: string | null;
  manualPhone: string | null;
}

export interface ClientsResponse {
  enabled: boolean;
  items: CrmClient[];
  counts: Partial<Record<"all" | "overdue" | "soon" | "nophone", number>>;
}

export async function fetchCrmClients(params: { q?: string; filter?: string; sort?: string }) {
  const { data } = await apiClient.get<ClientsResponse>("/calls/clients", { params });
  return data;
}
export async function setClientPhone(payload: { crmOrg: string; clientId: string; phone: string }) {
  const { data } = await apiClient.put<{ phone: string | null }>("/calls/clients/phone", payload);
  return data;
}

/** Qo'ng'iroq havolasidagi raqam formati (MicroSIP / ATS qaysi ko'rinishni qabul qilsa) */
export type DialFormat = "plus" | "intl" | "local";
export interface DialSettings { format: DialFormat; prefix: string }
export const fetchDialSettings = async () => (await apiClient.get<DialSettings>("/calls/dial-settings")).data;
export const saveDialSettings = async (payload: Partial<DialSettings>) => (await apiClient.put<DialSettings>("/calls/dial-settings", payload)).data;

/** Qayta aloqalar soni (eski lidlarda hisoblagich yo'q - vaqti bor bo'lsa kamida 1) */
export const followUps = (l: Pick<Lead, "callbackCount" | "callbackAt">) => Math.max(l.callbackCount ?? 0, l.callbackAt ? 1 : 0);

/** Davr bo'yicha Excel hisoboti (fayl sifatida yuklab olinadi) */
export async function downloadLeadsReport(from: string, to: string) {
  const { data } = await apiClient.get<Blob>("/calls/report.xlsx", { params: { from, to }, responseType: "blob" });
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url; a.download = `lidlar-${from}_${to}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export const fetchReportFeedToken = async () => (await apiClient.get<{ token: string }>("/calls/report/feed-token")).data;
export const regenerateReportFeedToken = async () => (await apiClient.post<{ token: string }>("/calls/report/feed-token")).data;

/** Davr xulosasi (Call-markaz -> Hisobotlar) */
export interface ReportCounts { n: number; contacted: number; avgResponse: number | null; meetings: number; contracts: number; unqualified: number }
export interface ReportSummary {
  from: string; to: string;
  totals: ReportCounts & { followLeads: number; followTotal: number };
  stages: { stage: LeadStage; n: number }[];
  sources: ({ key: string } & ReportCounts)[];
  /** Xodimlar - bosqichlar tarixi bo'yicha kim lidlar bilan ishlagani */
  operators: { key: string; handled: number; firstContacts: number; followUps: number; meetings: number; contracts: number; unqualified: number }[];
  loss: { reason: LossReason | "NONE"; n: number }[];
  categories: { category: ProjectCategory; n: number; contracts: number; avgAmount: number | null }[];
  days: ({ day: string } & ReportCounts)[];
}
export const fetchReportSummary = async (from: string, to: string) => (await apiClient.get<ReportSummary>("/calls/report/summary", { params: { from, to } })).data;

/** Lidga qo'lda biriktirilgan suhbat yozuvi (masalan mobil telefonda yozib olingan) */
export interface LeadRecording { id: string; originalName: string; mime: string; size: number; createdAt: string; userId: string | null; user: { fullName: string } | null }
export const fetchLeadRecordings = async (leadId: string) => (await apiClient.get<LeadRecording[]>(`/calls/leads/${leadId}/recordings`)).data;
export async function uploadLeadRecording(leadId: string, file: File) {
  const fd = new FormData();
  fd.append("file", file);
  return (await apiClient.post<LeadRecording>(`/calls/leads/${leadId}/recordings`, fd, { headers: { "Content-Type": "multipart/form-data" } })).data;
}
export const deleteLeadRecording = async (leadId: string, id: string) => (await apiClient.delete(`/calls/leads/${leadId}/recordings/${id}`)).data;
export async function fetchLeadRecordingLink(leadId: string, id: string) {
  const { data } = await apiClient.get<{ url: string }>(`/calls/leads/${leadId}/recordings/${id}/link`);
  return `${apiClient.defaults.baseURL ?? ""}${data.url}`;
}
