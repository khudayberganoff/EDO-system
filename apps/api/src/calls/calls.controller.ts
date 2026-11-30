import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CallsService } from "./calls.service";
import { CreateCallLogDto, CreateLeadDto, DialSettingsDto, HolidayDto, ReportQueryDto, SetClientPhoneDto, SlaSettingsDto, UpdateLeadDto } from "./dto/calls.dto";
import { Public } from "../common/decorators/public.decorator";
import { CurrentUser, AuthenticatedUser } from "../common/decorators/current-user.decorator";

@ApiTags("calls") @ApiBearerAuth() @Controller("calls")
export class CallsController {
  constructor(private calls: CallsService) {}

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

  @Get("leads") @ApiOperation({ summary: "Lidlar Kanban'i (barcha bosqichlar)" })
  leads(@CurrentUser() user: AuthenticatedUser) { return this.calls.leads(user); }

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
