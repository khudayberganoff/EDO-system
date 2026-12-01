import { BadRequestException, ForbiddenException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import Anthropic from "@anthropic-ai/sdk";
import { Prisma } from "@prisma/client";
import * as fs from "fs";
import * as path from "path";
import { PrismaService } from "../prisma/prisma.service";
import { siteMode } from "../common/site-mode";
import { decryptSecret, encryptSecret } from "../common/secret-box";
import { RECORDINGS_DIR } from "../telephony/telephony.service";
import { ANALYSIS_SCHEMA, ANALYSIS_SYSTEM, normalizeResult, type AnalysisResult } from "./call-ai-prompt";

const CONFIG_KEY = "call_ai";
const KEY_PURPOSE = "call-ai";
/** Lidga qo'lda biriktirilgan yozuvlar papkasi (calls.service bilan bir xil) */
const LEAD_RECORDINGS_DIR = path.resolve(process.cwd(), "uploads", ".private", "lead-recordings");
const MAX_ATTEMPTS = 3;
const TICK_MS = 15_000;

export const AI_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const;
export type SttProvider = "elevenlabs" | "openai";

interface StoredConfig {
  enabled: boolean;
  model: string;
  anthropicKey: string | null;
  sttProvider: SttProvider;
  sttBaseUrl: string;
  sttModel: string;
  sttKey: string | null;
  /** "" - avtomatik aniqlash */
  language: "" | "uz" | "ru";
  minDurationSec: number;
  dailyLimit: number;
  /** Shu vaqtdan keyin kelgan yozuvlar tahlil qilinadi (yoqilgan payt; "oxirgi N kun" bilan orqaga suriladi) */
  since: string | null;
  /** Kompaniya mahsulotlari va qoidalari - Claude xodim aytgan shartlarni shu bilan solishtiradi */
  knowledge: string;
  lastError: { at: string; message: string } | null;
}

const DEFAULTS: StoredConfig = {
  enabled: false, model: "claude-opus-5-5", anthropicKey: null,
  sttProvider: "elevenlabs", sttBaseUrl: "https://api.openai.com/v1", sttModel: "", sttKey: null, language: "",
  minDurationSec: 20, dailyLimit: 300, since: null, knowledge: "", lastError: null,
};
const STT_DEFAULT_MODEL: Record<SttProvider, string> = { elevenlabs: "scribe_v1", openai: "whisper-1" };
/** Speech-to-text'ga yo'naltiruvchi so'zlar (Whisper "prompt") */
const STT_HINT = "WAFA, murobaha, ijara, lizing, ustama, boshlang'ich to'lov, garov, nasiya, islom moliyasi, shartnoma.";

export type ConfigInput = Partial<Pick<StoredConfig, "enabled" | "model" | "sttProvider" | "sttBaseUrl" | "sttModel" | "language" | "minDurationSec" | "dailyLimit" | "knowledge">> & {
  anthropicKey?: string;
  sttKey?: string;
};

/** Tashqi xizmat xatosi: qayta urinish mumkinmi, kalit noto'g'rimi */
class ServiceError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly auth = false) { super(message); }
}

type Actor = { id: string; role: string };

const startOfTodayTashkent = () => {
  const d = new Date(Date.now() + 5 * 3600_000);
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() - 5 * 3600_000);
};

/**
 * Suhbat yozuvlarini Claude orqali tahlil qilish.
 * Navbat: yozuvi bor javob berilgan qo'ng'iroqlar va lidlarga qo'lda biriktirilgan yozuvlar -> speech-to-text (ElevenLabs yoki
 * OpenAI-mos xizmat) -> Claude (structured outputs) -> CallAnalysis. Ketma-ket, bittadan; kunlik cheklov bilan.
 */
@Injectable()
export class CallAiService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CallAiService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  /** Kalit noto'g'ri bo'lsa navbat to'xtaydi (sozlama saqlanguncha) - har bir yozuvni "xato" qilib yubormaslik uchun */
  private paused = false;

  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    if (siteMode() === "edo") return;
    // Server qayta ishga tushganda yarim qolgan tahlillar navbatga qaytadi
    await this.prisma.callAnalysis.updateMany({ where: { status: "PROCESSING" }, data: { status: "PENDING" } }).catch(() => undefined);
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  // ---------- Sozlamalar ----------

  private async load(): Promise<StoredConfig> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: CONFIG_KEY } });
    if (!row) return { ...DEFAULTS };
    try { return { ...DEFAULTS, ...JSON.parse(row.value) }; } catch { return { ...DEFAULTS }; }
  }
  private async store(cfg: StoredConfig) {
    const value = JSON.stringify(cfg);
    await this.prisma.appSetting.upsert({ where: { key: CONFIG_KEY }, create: { key: CONFIG_KEY, value }, update: { value } });
  }
  private assertAdmin(actor: Actor) {
    if (actor.role !== "ADMIN") throw new ForbiddenException("Faqat administrator.");
  }

  /** Administrator uchun: kalitlar qaytarilmaydi, faqat bor-yo'qligi */
  async getConfig(actor: Actor) {
    this.assertAdmin(actor);
    const cfg = await this.load();
    const today = startOfTodayTashkent();
    const [byStatus, doneToday] = await Promise.all([
      this.prisma.callAnalysis.groupBy({ by: ["status"], _count: true }),
      this.prisma.callAnalysis.count({ where: { analyzedAt: { gte: today } } }),
    ]);
    const { anthropicKey, sttKey, ...rest } = cfg;
    return {
      ...rest,
      sttModel: cfg.sttModel || STT_DEFAULT_MODEL[cfg.sttProvider],
      hasAnthropicKey: !!anthropicKey || !!process.env.ANTHROPIC_API_KEY,
      hasSttKey: !!sttKey,
      models: AI_MODELS,
      paused: this.paused,
      counts: Object.fromEntries(byStatus.map((g) => [g.status, g._count])) as Record<string, number>,
      doneToday,
    };
  }

  async updateConfig(actor: Actor, input: ConfigInput) {
    this.assertAdmin(actor);
    const cfg = await this.load();
    if (input.model !== undefined) {
      if (!(AI_MODELS as readonly string[]).includes(input.model)) throw new BadRequestException("Model noto'g'ri.");
      cfg.model = input.model;
    }
    if (input.sttProvider !== undefined) {
      if (input.sttProvider !== cfg.sttProvider) cfg.sttModel = "";
      cfg.sttProvider = input.sttProvider;
    }
    if (input.sttBaseUrl !== undefined) {
      const u = input.sttBaseUrl.trim().replace(/\/+$/, "");
      if (u && !/^https?:\/\/[^\s]+$/.test(u)) throw new BadRequestException("Speech-to-text manzili noto'g'ri.");
      cfg.sttBaseUrl = u || DEFAULTS.sttBaseUrl;
    }
    if (input.sttModel !== undefined) cfg.sttModel = input.sttModel.trim();
    if (input.language !== undefined) cfg.language = input.language;
    if (input.minDurationSec !== undefined) cfg.minDurationSec = input.minDurationSec;
    if (input.dailyLimit !== undefined) cfg.dailyLimit = input.dailyLimit;
    if (input.knowledge !== undefined) cfg.knowledge = input.knowledge.trim();
    if (input.anthropicKey !== undefined) cfg.anthropicKey = input.anthropicKey.trim() ? encryptSecret(input.anthropicKey.trim(), KEY_PURPOSE) : null;
    if (input.sttKey !== undefined) cfg.sttKey = input.sttKey.trim() ? encryptSecret(input.sttKey.trim(), KEY_PURPOSE) : null;
    if (input.enabled !== undefined) {
      if (input.enabled && !cfg.enabled && !cfg.since) cfg.since = new Date().toISOString();
      cfg.enabled = input.enabled;
    }
    cfg.lastError = null;
    this.paused = false;
    await this.store(cfg);
    return this.getConfig(actor);
  }

  /** Oxirgi N kun yozuvlarini ham navbatga qo'shish (yoqilgandan oldingilar) */
  async backfill(actor: Actor, days: number) {
    this.assertAdmin(actor);
    const cfg = await this.load();
    const from = new Date(Date.now() - days * 86_400_000);
    if (!cfg.since || new Date(cfg.since) > from) cfg.since = from.toISOString();
    await this.store(cfg);
    void this.tick();
    return this.getConfig(actor);
  }

  /** Kalitlarni tekshirish: Claude modeliga kirish bor-yo'qligi (pullik so'rov yuborilmaydi) */
  async test(actor: Actor) {
    this.assertAdmin(actor);
    const cfg = await this.load();
    const out: { claude: string | null; stt: string | null } = { claude: null, stt: null };
    try {
      await this.client(cfg).models.retrieve(cfg.model);
      out.claude = "ok";
    } catch (e) { out.claude = this.describe(e); }
    try {
      await this.checkStt(cfg);
      out.stt = "ok";
    } catch (e) { out.stt = this.describe(e); }
    return out;
  }

  // ---------- Ko'rish ----------

  async get(where: { callId: string } | { recordingId: string }) {
    return this.prisma.callAnalysis.findUnique({
      where: where as any,
      select: { id: true, status: true, error: true, score: true, result: true, transcript: true, model: true, analyzedAt: true, createdAt: true, user: { select: { id: true, fullName: true } } },
    });
  }

  /** Qayta tahlil: mavjud natija o'chirilib navbatga qo'yiladi */
  async requeue(target: { callId: string } | { recordingId: string }) {
    const cfg = await this.load();
    if (!cfg.enabled) throw new BadRequestException("Suhbat tahlili yoqilmagan (Sozlamalar → Integratsiyalar).");
    const userId = await this.userFor(target);
    const row = await this.prisma.callAnalysis.upsert({
      where: target as any,
      create: { ...target, status: "PENDING", userId },
      update: { status: "PENDING", error: null, attempts: 0, score: null, result: Prisma.DbNull, transcript: null, analyzedAt: null, userId, model: null, inputTokens: null, outputTokens: null },
      select: { id: true, status: true },
    });
    void this.tick();
    return row;
  }

  /** Xodimlar bo'yicha o'rtacha baho (hisobot uchun) */
  async quality(orgIds: string[], from: Date, to: Date) {
    const rows = await this.prisma.callAnalysis.findMany({
      where: {
        status: "DONE", score: { not: null }, analyzedAt: { gte: from, lt: to },
        OR: [{ call: { organizationId: { in: orgIds } } }, { recording: { lead: { organizationId: { in: orgIds } } } }],
      },
      select: { score: true, result: true, userId: true, user: { select: { fullName: true } } },
    });
    const by = new Map<string, { userId: string | null; name: string | null; count: number; sum: number; crit: Record<string, number>; mistakes: number; compliance: number }>();
    for (const r of rows) {
      const k = r.userId ?? "-";
      const g = by.get(k) ?? { userId: r.userId, name: r.user?.fullName ?? null, count: 0, sum: 0, crit: {}, mistakes: 0, compliance: 0 };
      g.count++; g.sum += r.score ?? 0;
      const res = r.result as unknown as AnalysisResult | null;
      for (const [c, v] of Object.entries(res?.criteria ?? {})) g.crit[c] = (g.crit[c] ?? 0) + (Number(v) || 0);
      g.mistakes += res?.mistakes?.length ?? 0;
      g.compliance += res?.compliance?.length ?? 0;
      by.set(k, g);
    }
    const workers = [...by.values()].map((g) => ({
      userId: g.userId, name: g.name, count: g.count, avg: Math.round(g.sum / g.count),
      criteria: Object.fromEntries(Object.entries(g.crit).map(([c, v]) => [c, Math.round((v / g.count) * 10) / 10])),
      mistakes: g.mistakes, compliance: g.compliance,
    })).sort((a, b) => b.avg - a.avg);
    const total = rows.length;
    return { total, avg: total ? Math.round(rows.reduce((s, r) => s + (r.score ?? 0), 0) / total) : null, workers };
  }

  // ---------- Navbat ----------

  async tick() {
    if (this.running || this.paused) return;
    this.running = true;
    try {
      const cfg = await this.load();
      if (!cfg.enabled || !this.anthropicKey(cfg) || !decryptSecret(cfg.sttKey, KEY_PURPOSE)) return;
      await this.enqueue(cfg);
      const done = await this.prisma.callAnalysis.count({ where: { analyzedAt: { gte: startOfTodayTashkent() } } });
      if (done >= cfg.dailyLimit) return;
      const next = await this.prisma.callAnalysis.findFirst({ where: { status: "PENDING", attempts: { lt: MAX_ATTEMPTS } }, orderBy: { createdAt: "asc" } });
      if (next) await this.process(cfg, next.id);
    } catch (e) {
      this.logger.error(`Suhbat tahlili navbati: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** Yangi yozuvlarni navbatga qo'shadi */
  private async enqueue(cfg: StoredConfig) {
    const since = cfg.since ? new Date(cfg.since) : new Date();
    const calls = await this.prisma.phoneCall.findMany({
      where: { recordingFile: { not: null }, status: "ANSWERED", durationSec: { gte: cfg.minDurationSec }, startedAt: { gte: since }, analysis: { is: null } },
      orderBy: { startedAt: "asc" }, take: 50, select: { id: true, extension: true },
    });
    for (const c of calls) {
      const userId = await this.userFor({ callId: c.id }, c.extension);
      await this.prisma.callAnalysis.create({ data: { callId: c.id, userId } }).catch(() => undefined);
    }
    const recs = await this.prisma.callLeadRecording.findMany({
      where: { createdAt: { gte: since }, analysis: { is: null } }, orderBy: { createdAt: "asc" }, take: 50, select: { id: true, userId: true },
    });
    for (const r of recs) await this.prisma.callAnalysis.create({ data: { recordingId: r.id, userId: r.userId } }).catch(() => undefined);
  }

  /** Baholanadigan xodim: qo'ng'iroqda - ichki raqam egasi, qo'lda yozuvda - yuklagan xodim */
  private async userFor(target: { callId: string } | { recordingId: string }, ext?: string | null): Promise<string | null> {
    if ("recordingId" in target) {
      const r = await this.prisma.callLeadRecording.findUnique({ where: { id: target.recordingId }, select: { userId: true } });
      return r?.userId ?? null;
    }
    if (ext === undefined) ext = (await this.prisma.phoneCall.findUnique({ where: { id: target.callId }, select: { extension: true } }))?.extension;
    if (!ext) return null;
    const u = await this.prisma.user.findFirst({ where: { extension: ext }, select: { id: true } });
    return u?.id ?? null;
  }

  private async process(cfg: StoredConfig, id: string) {
    const row = await this.prisma.callAnalysis.update({
      where: { id }, data: { status: "PROCESSING", attempts: { increment: 1 } },
      include: {
        call: { select: { direction: true, durationSec: true, recordingFile: true, recordingMime: true, lead: { select: { stage: true, projectCategories: true, projectPurpose: true } } } },
        recording: { select: { file: true, mime: true, lead: { select: { stage: true, projectCategories: true, projectPurpose: true } } } },
      },
    });
    try {
      const file = row.call?.recordingFile ? path.join(RECORDINGS_DIR, path.basename(row.call.recordingFile))
        : row.recording?.file ? path.join(LEAD_RECORDINGS_DIR, path.basename(row.recording.file)) : null;
      if (!file || !fs.existsSync(file)) {
        await this.finish(id, { status: "SKIPPED", error: "Yozuv fayli topilmadi (o'chirilgan bo'lishi mumkin)." });
        return;
      }
      const mime = row.call?.recordingMime ?? row.recording?.mime ?? "audio/mpeg";
      const transcript = row.transcript || (await this.transcribe(cfg, file, mime));
      if (transcript.replace(/\s|So'zlovchi \d+:/g, "").length < 40) {
        await this.finish(id, { status: "SKIPPED", transcript, error: "Suhbat matni juda qisqa yoki bo'sh." });
        return;
      }
      // Transkript saqlanadi: Claude bosqichida xato bo'lsa, qayta urinishda speech-to-text yana pul olmaydi
      await this.prisma.callAnalysis.update({ where: { id }, data: { transcript } });
      const lead = row.call?.lead ?? row.recording?.lead ?? null;
      const context = [
        row.call ? `Yo'nalish: ${row.call.direction === "OUT" ? "chiquvchi (xodim mijozga qo'ng'iroq qildi)" : "kiruvchi (mijoz kompaniyaga qo'ng'iroq qildi)"}` : "Yozuv: xodim lidga qo'lda biriktirgan",
        row.call ? `Davomiyligi: ${Math.floor(row.call.durationSec / 60)}:${String(row.call.durationSec % 60).padStart(2, "0")}` : null,
        lead ? `Lid bosqichi (hozirgi): ${lead.stage}` : null,
        lead?.projectCategories?.length ? `Loyiha turi (CRM'da): ${lead.projectCategories.join(", ")}` : null,
        lead?.projectPurpose ? `Loyiha maqsadi (CRM'da): ${lead.projectPurpose}` : null,
      ].filter(Boolean).join("\n");
      const { result, model, usage } = await this.analyze(cfg, context, transcript);
      await this.finish(id, {
        status: result.relevant ? "DONE" : "SKIPPED", score: result.relevant ? result.score : null, result: result as any,
        transcript, model, inputTokens: usage.input, outputTokens: usage.output, error: result.relevant ? null : "Suhbat mahsulot haqida emas.",
      });
    } catch (e) {
      const err = e instanceof ServiceError ? e : this.wrap(e);
      this.logger.warn(`Suhbat tahlili (${id}): ${err.message}`);
      if (err.auth) {
        // Kalit noto'g'ri: navbat to'xtaydi, yozuv qaytadi (urinish hisoblanmaydi)
        this.paused = true;
        await this.prisma.callAnalysis.update({ where: { id }, data: { status: "PENDING", attempts: { decrement: 1 } } });
      } else if (err.retryable && row.attempts < MAX_ATTEMPTS) {
        await this.prisma.callAnalysis.update({ where: { id }, data: { status: "PENDING", error: err.message.slice(0, 500) } });
      } else {
        await this.finish(id, { status: "FAILED", error: err.message.slice(0, 500) });
      }
      const c = await this.load();
      c.lastError = { at: new Date().toISOString(), message: err.message.slice(0, 300) };
      await this.store(c);
    }
  }

  private finish(id: string, data: Record<string, unknown>) {
    return this.prisma.callAnalysis.update({ where: { id }, data: { ...data, analyzedAt: new Date() } as any });
  }

  // ---------- Claude ----------

  private anthropicKey(cfg: StoredConfig) {
    return decryptSecret(cfg.anthropicKey, KEY_PURPOSE) ?? process.env.ANTHROPIC_API_KEY ?? null;
  }
  private client(cfg: StoredConfig) {
    const apiKey = this.anthropicKey(cfg);
    if (!apiKey) throw new ServiceError("Anthropic API kaliti kiritilmagan.", false, true);
    return new Anthropic({ apiKey, timeout: 5 * 60_000, maxRetries: 2 });
  }

  private async analyze(cfg: StoredConfig, context: string, transcript: string) {
    const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: ANALYSIS_SYSTEM }];
    if (cfg.knowledge) system.push({ type: "text", text: `Kompaniya mahsulotlari va qoidalari (administrator kiritgan):\n${cfg.knowledge}` });
    system[system.length - 1].cache_control = { type: "ephemeral" };
    // Rad etilsa (refusal) server o'zi boshqa modelda qayta urinadi; Haiku uchun bu imkoniyat yo'q
    const fallback = cfg.model !== "claude-haiku-5-5";
    const msg = await this.client(cfg).beta.messages.create({
      model: cfg.model,
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      output_config: { effort: "high", format: { type: "json_schema", schema: ANALYSIS_SCHEMA as unknown as Record<string, unknown> } },
      system,
      messages: [{ role: "user", content: `Qo'ng'iroq ma'lumotlari:\n${context}\n\n<transcript>\n${transcript}\n</transcript>\n\nShu suhbatni ko'rsatmaga ko'ra baholang.` }],
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    if (msg.stop_reason === "refusal") throw new ServiceError(`Claude tahlil qilishdan bosh tortdi${msg.stop_details?.category ? ` (${msg.stop_details.category})` : ""}.`, false);
    if (msg.stop_reason === "max_tokens") throw new ServiceError("Claude javobi juda uzun chiqdi (max_tokens).", true);
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    let parsed: AnalysisResult;
    try { parsed = JSON.parse(text); } catch { throw new ServiceError("Claude javobini o'qib bo'lmadi.", true); }
    return { result: normalizeResult(parsed), model: msg.model, usage: { input: msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0), output: msg.usage.output_tokens } };
  }

  // ---------- Speech-to-text ----------

  private sttKey(cfg: StoredConfig) {
    const k = decryptSecret(cfg.sttKey, KEY_PURPOSE);
    if (!k) throw new ServiceError("Speech-to-text API kaliti kiritilmagan.", false, true);
    return k;
  }

  private async transcribe(cfg: StoredConfig, file: string, mime: string): Promise<string> {
    const key = this.sttKey(cfg);
    const model = cfg.sttModel || STT_DEFAULT_MODEL[cfg.sttProvider];
    const form = new FormData();
    form.append("file", new Blob([fs.readFileSync(file)], { type: mime }), path.basename(file));
    if (cfg.sttProvider === "elevenlabs") {
      form.append("model_id", model);
      form.append("diarize", "true");
      form.append("tag_audio_events", "false");
      if (cfg.language) form.append("language_code", cfg.language === "uz" ? "uzb" : "rus");
      const data = await this.post("https://api.elevenlabs.io/v1/speech-to-text", { "xi-api-key": key }, form);
      return elevenText(data);
    }
    form.append("model", model);
    form.append("response_format", "json");
    form.append("prompt", STT_HINT);
    if (cfg.language) form.append("language", cfg.language);
    const data = await this.post(`${cfg.sttBaseUrl}/audio/transcriptions`, { Authorization: `Bearer ${key}` }, form);
    return String(data?.text ?? "").trim();
  }

  /** Kalitni tekshirish (pullik transkripsiyasiz) */
  private async checkStt(cfg: StoredConfig) {
    const key = this.sttKey(cfg);
    const [url, headers] = cfg.sttProvider === "elevenlabs"
      ? ["https://api.elevenlabs.io/v1/models", { "xi-api-key": key }]
      : [`${cfg.sttBaseUrl}/models`, { Authorization: `Bearer ${key}` }];
    await this.request(url, { headers: headers as Record<string, string> });
  }

  private post(url: string, headers: Record<string, string>, body: FormData) {
    return this.request(url, { method: "POST", headers, body });
  }

  private async request(url: string, init: RequestInit): Promise<any> {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(5 * 60_000) });
    } catch (e) {
      throw new ServiceError(`Speech-to-text xizmatiga ulanib bo'lmadi: ${(e as Error).message}`, true);
    }
    const text = await res.text();
    if (!res.ok) {
      let msg = text.slice(0, 300);
      try { const j = JSON.parse(text); msg = j?.detail?.message ?? j?.detail ?? j?.error?.message ?? j?.message ?? msg; } catch { /* matn */ }
      throw new ServiceError(`Speech-to-text xatosi (${res.status}): ${typeof msg === "string" ? msg : JSON.stringify(msg).slice(0, 300)}`, res.status === 429 || res.status >= 500, res.status === 401 || res.status === 403);
    }
    try { return JSON.parse(text); } catch { return { text }; }
  }

  private wrap(e: unknown): ServiceError {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ServiceError(`Claude: API kaliti noto'g'ri yoki ruxsat yo'q (${e.status}).`, false, true);
    if (e instanceof Anthropic.NotFoundError) return new ServiceError("Claude: model topilmadi yoki bu kalitga ochiq emas.", false, true);
    if (e instanceof Anthropic.RateLimitError) return new ServiceError("Claude: so'rovlar chegarasi (429), keyinroq qayta uriniladi.", true);
    if (e instanceof Anthropic.BadRequestError) return new ServiceError(`Claude: so'rov rad etildi - ${e.message}`.slice(0, 400), false);
    if (e instanceof Anthropic.APIConnectionError) return new ServiceError("Claude'ga ulanib bo'lmadi.", true);
    if (e instanceof Anthropic.APIError) return new ServiceError(`Claude xatosi (${e.status ?? "?"}): ${e.message}`.slice(0, 400), (e.status ?? 500) >= 500);
    return new ServiceError((e as Error)?.message ?? String(e), false);
  }

  private describe(e: unknown) {
    return (e instanceof ServiceError ? e : this.wrap(e)).message;
  }
}

/** ElevenLabs Scribe javobi: so'zlar so'zlovchi bo'yicha guruhlanadi ("So'zlovchi 1: ...") */
function elevenText(data: any): string {
  const words: { text?: string; type?: string; speaker_id?: string | null }[] = Array.isArray(data?.words) ? data.words : [];
  if (!words.some((w) => w.speaker_id)) return String(data?.text ?? "").trim();
  const ids = new Map<string, number>();
  const lines: string[] = [];
  let cur: string | null = null;
  let buf = "";
  for (const w of words) {
    if (w.type === "audio_event") continue;
    const sp: string = w.speaker_id ?? cur ?? "?";
    if (w.type === "word" && sp !== cur) {
      if (buf.trim() && cur) lines.push(`So'zlovchi ${ids.get(cur)}: ${buf.trim()}`);
      if (!ids.has(sp)) ids.set(sp, ids.size + 1);
      cur = sp; buf = "";
    }
    buf += w.text ?? "";
  }
  if (buf.trim() && cur) lines.push(`So'zlovchi ${ids.get(cur)}: ${buf.trim()}`);
  return lines.join("\n");
}

