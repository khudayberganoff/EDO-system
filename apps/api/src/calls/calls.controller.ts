import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { diskStorage } from "multer";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { AUDIO_TYPES } from "../telephony/telephony.service";
import { LEAD_RECORDINGS_DIR } from "./calls.service";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CallsService } from "./calls.service";
import { CallAiService } from "./call-ai.service";
import { CallAiBackfillDto, CallAiConfigDto, CreateCallLogDto, CreateLeadDto, DialSettingsDto, HolidayDto, ReportQueryDto, SetClientPhoneDto, SlaSettingsDto, UpdateLeadDto } from "./dto/calls.dto";
import { Public } from "../common/decorators/public.decorator";
import { CurrentUser, AuthenticatedUser } from "../common/decorators/current-user.decorator";

@ApiTags("calls") @ApiBearerAuth() @Controller("calls")
export class CallsController {
  constructor(private calls: CallsService, private callAi: CallAiService) {}

  // ---------- Suhbat tahlili (Claude AI) ----------

  @Get("ai/config") @ApiOperation({ summary: "Suhbat tahlili sozlamalari (administrator; kalitlar qaytarilmaydi)" })
  aiConfig(@CurrentUser() user: AuthenticatedUser) { return this.callAi.getConfig(user); }

  @Put("ai/config") @ApiOperation({ summary: "Suhbat tahlili sozlamalarini saqlash (administrator)" })
  aiSaveConfig(@Body() dto: CallAiConfigDto, @CurrentUser() user: AuthenticatedUser) { return this.callAi.updateConfig(user, dto); }

  @Post("ai/test") @ApiOperation({ summary: "Claude va speech-to-text kalitlarini tekshirish (administrator)" })
  aiTest(@CurrentUser() user: AuthenticatedUser) { return this.callAi.test(user); }

  @Post("ai/backfill") @ApiOperation({ summary: "Oxirgi N kun yozuvlarini ham tahlil navbatiga qo'shish (administrator)" })
  aiBackfill(@Body() dto: CallAiBackfillDto, @CurrentUser() user: AuthenticatedUser) { return this.callAi.backfill(user, dto.days); }

  @Get("ai/quality") @ApiOperation({ summary: "Davr bo'yicha xodimlarning suhbat sifati (o'rtacha AI baho)" })
  aiQuality(@Query() q: ReportQueryDto, @CurrentUser() user: AuthenticatedUser) { return this.calls.aiQuality(user, q.from, q.to); }

  @Get("phone-calls/:id/analysis") @ApiOperation({ summary: "Qo'ng'iroq suhbatining AI tahlili" })
  callAnalysis(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.analysis(user, { callId: id }); }

  @Post("phone-calls/:id/analysis") @ApiOperation({ summary: "Qo'ng'iroqni qayta tahlil qilish" })
  callReanalyze(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.reanalyze(user, { callId: id }); }

  @Get("leads/:id/recordings/:rid/analysis") @ApiOperation({ summary: "Qo'lda biriktirilgan yozuvning AI tahlili" })
  recAnalysis(@Param("id") id: string, @Param("rid") rid: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.analysis(user, { leadId: id, recordingId: rid }); }

  @Post("leads/:id/recordings/:rid/analysis") @ApiOperation({ summary: "Qo'lda biriktirilgan yozuvni qayta tahlil qilish" })
  recReanalyze(@Param("id") id: string, @Param("rid") rid: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.reanalyze(user, { leadId: id, recordingId: rid }); }

  // ---------- Lidga qo'lda biriktirilgan suhbat yozuvlari ----------

  @Get("leads/:id/recordings") @ApiOperation({ summary: "Lidga biriktirilgan suhbat yozuvlari" })
  leadRecordings(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.leadRecordings(user, id); }

  @Post("leads/:id/recordings") @ApiOperation({ summary: "Suhbat yozuvini biriktirish (multipart, maydon: file; mp3, m4a, wav, ogg...; 50 MB gacha)" })
  @UseInterceptors(FileInterceptor("file", {
    limits: { fileSize: 50 * 1024 * 1024 },
    storage: diskStorage({
      destination: (_req, _file, cb) => { fs.mkdirSync(LEAD_RECORDINGS_DIR, { recursive: true }); cb(null, LEAD_RECORDINGS_DIR); },
      filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${path.extname(file.originalname).toLowerCase()}`),
    }),
    fileFilter: (_req, file, cb) => {
      if (AUDIO_TYPES[path.extname(file.originalname).toLowerCase()]) return cb(null, true);
      cb(new BadRequestException("Audio formati qo'llab-quvvatlanmaydi (mp3, m4a, wav, ogg, opus, aac, flac, webm)."), false);
    },
  }))
  addLeadRecording(@Param("id") id: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() user: AuthenticatedUser) {
    if (!file) throw new BadRequestException("Fayl tanlanmadi.");
    return this.calls.addLeadRecording(user, id, file);
  }

  @Get("leads/:id/recordings/:rid/link") @ApiOperation({ summary: "Yozuvni tinglash uchun qisqa muddatli havola" })
  leadRecordingLink(@Param("id") id: string, @Param("rid") rid: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.leadRecordingLink(user, id, rid); }

  @Delete("leads/:id/recordings/:rid") @ApiOperation({ summary: "Yozuvni o'chirish (qo'shgan xodim yoki administrator)" })
  removeLeadRecording(@Param("id") id: string, @Param("rid") rid: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.removeLeadRecording(user, id, rid); }

  /** Imzolangan havola bo'yicha yozuv (Range qo'llab-quvvatlanadi - tinglashda oldinga o'tkazish ishlaydi) */
  @Public() @Get("lead-recordings/:rid")
  async playLeadRecording(@Param("rid") rid: string, @Query("exp") exp: string, @Query("sig") sig: string, @Query("download") download: string | undefined, @Res() res: any) {
    const f = await this.calls.openLeadRecording(rid, exp, sig);
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.sendFile(f.full);
  }

  @Get("report.xlsx") @ApiOperation({ summary: "Lidlar hisoboti (Excel) davr bo'yicha" })
  async report(@Query() q: ReportQueryDto, @CurrentUser() user: AuthenticatedUser, @Res() res: any) {
    const buf = await this.calls.report(user, q.from, q.to);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="lidlar-${q.from}_${q.to}.xlsx"`);
    res.send(buf);
  }

  @Get("report/summary") @ApiOperation({ summary: "Davr xulosasi: ko'rsatkichlar, manbalar, operatorlar, rad etish sabablari, kunlar" })
  reportSummary(@Query() q: ReportQueryDto, @CurrentUser() user: AuthenticatedUser) { return this.calls.reportSummary(user, q.from, q.to); }

  @Get("report/feed-token") @ApiOperation({ summary: "Power BI havolasi tokeni (administrator)" })
  feedToken(@CurrentUser() user: AuthenticatedUser) { return this.calls.reportFeedToken(user); }

  @Post("report/feed-token") @ApiOperation({ summary: "Power BI tokenini yangilash (administrator)" })
  regenerateFeedToken(@CurrentUser() user: AuthenticatedUser) { return this.calls.reportFeedToken(user, true); }

  /** Power BI: Ma'lumot olish -> Veb -> shu manzil. Token so'rov parametrida (Power BI Service avtomatik yangilashi uchun). */
  @Public() @Get("report/feed.csv")
  async feed(@Query("token") token: string | undefined, @Query("days") days: string | undefined, @Res() res: any) {
    const csv = await this.calls.reportFeed(token, days);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(csv);
  }

  @Get("queue") @ApiOperation({ summary: "Qo'ng'iroq navbati: CRM'dagi muddati o'tgan mijozlar + qo'ng'iroq tarixi" })
  queue(@Query("q") q: string | undefined, @Query("filter") filter: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.calls.queue(user, { q, filter });
  }

  @Get("history/:clientId") @ApiOperation({ summary: "Mijoz bo'yicha qo'ng'iroqlar tarixi" })
  history(@Param("clientId") clientId: string, @Query("org") org: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.calls.history(user, clientId, org);
  }

  @Post("log") @ApiOperation({ summary: "Qo'ng'iroq natijasini saqlash" })
  log(@Body() dto: CreateCallLogDto, @CurrentUser() user: AuthenticatedUser) {
    return this.calls.log(user, dto);
  }

  @Get("stats") @ApiOperation({ summary: "Davr bo'yicha statistika" })
  stats(@Query("days") days: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.calls.stats(user, Number(days) || 1);
  }

  @Get("leads") @ApiOperation({ summary: "Lidlar Kanban'i (barcha bosqichlar); ?archived=1 - arxivdagi lidlar" })
  leads(@Query("archived") archived: string | undefined, @CurrentUser() user: AuthenticatedUser) { return this.calls.leads(user, archived === "1" || archived === "true"); }

  @Post("leads/:id/archive") @HttpCode(200) @ApiOperation({ summary: "Sifatsiz lidni arxivlash" })
  archiveLead(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.setArchived(user, id, true); }

  @Post("leads/:id/unarchive") @HttpCode(200) @ApiOperation({ summary: "Lidni arxivdan chiqarish" })
  unarchiveLead(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.setArchived(user, id, false); }

  @Post("leads") @ApiOperation({ summary: "Yangi lid qo'shish" })
  createLead(@Body() dto: CreateLeadDto, @CurrentUser() user: AuthenticatedUser) { return this.calls.createLead(user, dto); }

  @Get("sla-settings") @ApiOperation({ summary: "Ish vaqti, javob/natija muddatlari va bayram kunlari" })
  slaSettings(@CurrentUser() user: AuthenticatedUser) { return this.calls.slaSettings(user); }

  @Put("sla-settings") @ApiOperation({ summary: "Ish vaqti va muddatlarni o'zgartirish (administrator)" })
  saveSla(@Body() dto: SlaSettingsDto, @CurrentUser() user: AuthenticatedUser) { return this.calls.saveSlaSettings(user, dto); }

  @Get("dial-settings") @ApiOperation({ summary: "Qo'ng'iroq havolasidagi raqam formati (MicroSIP)" })
  dialSettings(@CurrentUser() user: AuthenticatedUser) { return this.calls.dialSettings(user); }

  @Put("dial-settings") @ApiOperation({ summary: "Raqam terish formatini o'zgartirish (administrator)" })
  saveDial(@Body() dto: DialSettingsDto, @CurrentUser() user: AuthenticatedUser) { return this.calls.saveDialSettings(user, dto); }

  @Post("holidays") @ApiOperation({ summary: "Bayram yoki ko'chirilgan ish kunini qo'shish (administrator)" })
  addHoliday(@Body() dto: HolidayDto, @CurrentUser() user: AuthenticatedUser) { return this.calls.addHoliday(user, dto); }

  @Post("holidays/defaults") @ApiOperation({ summary: "O'zbekiston bayramlarini (sanasi o'zgarmas) yil uchun qo'shish" })
  addDefaultHolidays(@Query("year") year: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.addDefaultHolidays(user, Number(year)); }

  @Delete("holidays/:id") @ApiOperation({ summary: "Bayram kunini o'chirish (administrator)" })
  removeHoliday(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.removeHoliday(user, id); }

  @Get("leads/:id/history") @ApiOperation({ summary: "Lid bosqichlari tarixi (vaqt va kim o'tkazgani)" })
  leadHistory(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.leadHistory(user, id); }

  @Patch("leads/:id") @ApiOperation({ summary: "Lidni o'zgartirish yoki bosqichga ko'chirish" })
  updateLead(@Param("id") id: string, @Body() dto: UpdateLeadDto, @CurrentUser() user: AuthenticatedUser) { return this.calls.updateLead(user, id, dto); }

  @Delete("leads/:id") @ApiOperation({ summary: "Lidni o'chirish" })
  removeLead(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.removeLead(user, id); }

  @Get("calendar") @ApiOperation({ summary: "Kalendar: uchrashuvlar, qayta bog'lanishlar, qarzdor va'dalari" })
  calendar(@Query("from") from: string, @Query("to") to: string, @CurrentUser() user: AuthenticatedUser) {
    const f = new Date(from), t = new Date(to);
    if (isNaN(f.getTime()) || isNaN(t.getTime()) || t <= f || t.getTime() - f.getTime() > 100 * 86_400_000) {
      throw new BadRequestException("Kalendar oralig'i noto'g'ri (from, to; eng ko'pi 100 kun).");
    }
    return this.calls.calendar(user, f, t);
  }

  @Get("phone-calls") @ApiOperation({ summary: "IP-telefoniya qo'ng'iroqlari (ATS dan kelgan)" })
  phoneCalls(
    @Query("direction") direction: string | undefined, @Query("status") status: string | undefined, @Query("q") q: string | undefined,
    @Query("leadId") leadId: string | undefined, @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.calls.phoneCalls(user, { direction, status, q, leadId });
  }

  @Get("phone-calls/:id/recording-link") @ApiOperation({ summary: "Qo'ng'iroq yozuvi uchun qisqa muddatli havola" })
  recordingLink(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) { return this.calls.recordingLink(user, id); }

  @Get("clients") @ApiOperation({ summary: "CRM mijozlari (majburiyati bor shartnomalar): to'lov sanalari, qarz, telefon" })
  clients(@Query("q") q: string | undefined, @Query("filter") filter: string | undefined, @Query("sort") sort: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.calls.clients(user, { q, filter, sort });
  }

  @Put("clients/phone") @ApiOperation({ summary: "Mijozga telefon raqamini qo'lda qo'shish yoki o'zgartirish" })
  setClientPhone(@Body() dto: SetClientPhoneDto, @CurrentUser() user: AuthenticatedUser) { return this.calls.setClientPhone(user, dto); }
}
