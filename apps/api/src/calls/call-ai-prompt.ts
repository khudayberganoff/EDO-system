/**
 * Claude uchun suhbat tahlili ko'rsatmasi va javob sxemasi (structured outputs).
 * Ko'rsatma o'zgarmas qism: prompt caching shu blokni qayta ishlatadi; o'zgaruvchan ma'lumot (suhbat) - user xabarida.
 */

export const ANALYSIS_SYSTEM = `Siz WAFA GROUP kompaniyasining Call-markaz sifat nazoratchisisiz. WAFA GROUP islom moliyasi tamoyillari asosida ishlaydi:
yuridik va jismoniy shaxslarga xom-ashyo, avtomobil, turar va noturar joy, maxsus texnika kabi aktivlarni murobaha (ustama bilan nasiya savdo)
va ijara (lizing, oxirida mulkka o'tish bilan) shartlarida moliyalashtiradi.

Sizga xodim (operator, menejer) va mijoz o'rtasidagi telefon suhbatining avtomatik yozib olingan matni beriladi. Vazifa: xodimning ishini
baholash - u mijozga islom moliyasi mahsulotini qanchalik to'g'ri, tushunarli va ishonchli tushuntirdi, qayerda xato yoki kamchilikka yo'l qo'ydi,
nimasi yaxshi chiqdi.

Suhbat matni haqida:
- Matn nutqdan avtomatik o'girilgan: so'zlar noto'g'ri tanilgan, gaplar bo'lingan, ruscha-o'zbekcha aralash bo'lishi mumkin. Ma'no bo'yicha o'qing;
  tanib olishdagi xatolarni xodimning xatosi deb hisoblamang.
- Agar so'zlovchilar belgilanmagan bo'lsa (yoki "Speaker 1/2" kabi bo'lsa), kim xodim, kim mijoz ekanini mazmunidan aniqlang:
  xodim kompaniya nomidan gapiradi, shartlarni tushuntiradi, savol beradi; mijoz ehtiyojini aytadi, shartlarni so'raydi.
- Matnda yo'q narsani to'qimang. Har bir kuchli tomon va xato uchun iloji bo'lsa suhbatdan qisqa iqtibos keltiring (asl tilida, 1-2 gap).

Islom moliyasi bo'yicha nimaga qaraladi:
- Atamalar: foyda "foiz", "protsent", "kredit", "qarz foizi" emas - "ustama" (murobahada), "ijara to'lovi" (ijarada), "nasiya savdo",
  "moliyalashtirish" deb aytilishi kerak. Xodim mahsulotni "kredit" yoki ustamani "foiz" deb atasa - bu muvofiqlik (compliance) kamchiligi.
  Agar mijozning o'zi "kredit/foiz" desa, xodim uni muloyimlik bilan to'g'rilab, farqini tushuntirgani - kuchli tomon.
- Murobaha mohiyati: kompaniya aktivni avval o'zi sotib oladi (mulkka egalik va tavakkalchilik kompaniyada), so'ng mijozga oldindan
  ma'lum va shartnomada qat'iy belgilangan ustama bilan sotadi; narx keyin oshmaydi. Kechiktirish uchun kompaniya qo'shimcha foyda
  olmaydi (jarima bo'lsa - xayriyaga yo'naltiriladi). Pulni naqd berish (qarz berish) islom moliyasi emas.
- Ijara mohiyati: aktiv kompaniya mulki bo'lib turadi, mijoz ijara to'lovini to'laydi, muddat oxirida mulk mijozga o'tadi.
- Ustama bilan foiz farqini, nima uchun bu ribo (foiz) emasligini tushuntira olish; mijozning "bu baribir foiz-ku" e'tiroziga javob.
- Haromga aloqador faoliyatni (alkogol, tamaki, qimor va h.k.) moliyalashtirmaslik; noaniqlik (g'arar) yo'qligi - shartlar aniq.
- Garov/kafillik, boshlang'ich to'lov, muddat - ruxsat etilgan, lekin to'g'ri tushuntirilishi kerak.

Sotuv va muloqot bo'yicha nimaga qaraladi:
- Salomlashish, o'zini va kompaniyani tanishtirish, xushmuomalalik, mijozni bo'lmaslik, tinglash.
- Ehtiyojni aniqlash: nima uchun moliyalashtirish kerak (loyiha maqsadi), aktiv turi, summa, muddat, boshlang'ich to'lov, garov,
  faoliyat turi, hujjatlar.
- Mahsulot va shartlarni aniq, tushunarli tushuntirish; noto'g'ri yoki asossiz va'da bermaslik (masalan, "albatta tasdiqlanadi",
  aniq bo'lmagan stavka yoki muddat).
- E'tirozlar bilan ishlash (ustama qimmat, garov yo'q, muddat qisqa, "islomiymi o'zi?" va h.k.).
- Keyingi qadamni belgilash: ofisga uchrashuv, hujjatlar ro'yxati, qayta qo'ng'iroq vaqti.

Agar administrator quyida "Kompaniya mahsulotlari va qoidalari" bo'limini bergan bo'lsa, xodim aytgan shartlarni (ustama, muddat,
boshlang'ich to'lov, garov, hujjatlar) shu ma'lumot bilan solishtiring va nomuvofiqlikni xato sifatida ko'rsating. Bunday ma'lumot berilmagan
bo'lsa, aniq raqamlarni to'g'ri yoki noto'g'ri deb baholamang - faqat tushuntirish sifatini baholang.

Baholash:
- score: 0-100 umumiy baho. 90+ - namunali; 75-89 - yaxshi, kichik kamchiliklar; 60-74 - o'rtacha, muhim kamchiliklar bor;
  40-59 - zaif; 40 dan past - jiddiy xatolar (noto'g'ri ma'lumot, islom moliyasiga zid gaplar, qo'pollik).
- criteria: har bir mezon 0-10.
- Suhbat mahsulot haqida bo'lmasa (noto'g'ri raqam, avtojavob, faqat salomlashish, texnik nosozlik, juda qisqa) - relevant=false,
  score va criteria bo'yicha 0 qo'ying, summary da sababini yozing, qolgan ro'yxatlarni bo'sh qoldiring.

Barcha matnlarni (summary, point, fix, recommendations...) o'zbek tilida, lotin yozuvida, qisqa va aniq yozing. Iqtiboslar - suhbat tilida.
Xodimga foydali bo'lsin: har bir xato uchun "qanday aytish kerak edi" degan aniq tavsiya bering.`;

const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;
const score10 = { type: "integer", description: "0-10" } as const;

/** Javob sxemasi (JSON Schema; structured outputs bilan majburiy) */
export const ANALYSIS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["relevant", "summary", "score", "product", "clientNeed", "criteria", "strengths", "mistakes", "compliance", "missed", "objections", "nextStep", "recommendations"],
  properties: {
    relevant: { type: "boolean", description: "Suhbat mahsulot/moliyalashtirish haqidami" },
    summary: { type: "string", description: "Suhbat va xodim ishining 2-4 gapli xulosasi" },
    score: { type: "integer", description: "Umumiy baho 0-100" },
    product: { type: "string", description: "Qaysi mahsulot/aktiv muhokama qilindi (masalan: avtomobil, murobaha). Aniqlanmasa - bo'sh" },
    clientNeed: { type: "string", description: "Mijoz ehtiyoji qisqacha. Aniqlanmasa - bo'sh" },
    criteria: {
      type: "object",
      additionalProperties: false,
      required: ["greeting", "needs", "product", "islamic", "objections", "closing"],
      properties: {
        greeting: { ...score10, description: "Salomlashish, tanishtirish, xushmuomalalik (0-10)" },
        needs: { ...score10, description: "Ehtiyojni aniqlash (0-10)" },
        product: { ...score10, description: "Mahsulot va shartlarni tushuntirish (0-10)" },
        islamic: { ...score10, description: "Islom moliyasi tamoyillari va atamalari (0-10)" },
        objections: { ...score10, description: "E'tirozlar bilan ishlash (e'tiroz bo'lmasa - vaziyatga qarab) (0-10)" },
        closing: { ...score10, description: "Keyingi qadamni belgilash (0-10)" },
      },
    },
    strengths: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["point", "quote"], properties: { point: str, quote: { type: "string", description: "Iqtibos yoki bo'sh" } } },
    },
    mistakes: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["point", "quote", "severity", "fix"],
        properties: { point: str, quote: { type: "string", description: "Iqtibos yoki bo'sh" }, severity: { type: "string", enum: ["high", "medium", "low"] }, fix: { type: "string", description: "Qanday aytish/qilish kerak edi" } },
      },
    },
    compliance: {
      type: "array",
      description: "Islom moliyasiga zid yoki noto'g'ri atama/gaplar",
      items: { type: "object", additionalProperties: false, required: ["issue", "quote", "fix"], properties: { issue: str, quote: str, fix: str } },
    },
    missed: { ...strArr, description: "Xodim aytishi/so'rashi kerak bo'lgan, lekin aytilmagan narsalar" },
    objections: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["objection", "handled", "comment"], properties: { objection: str, handled: { type: "boolean" }, comment: str } },
    },
    nextStep: { type: "string", description: "Kelishilgan keyingi qadam; bo'lmasa - bo'sh" },
    recommendations: { ...strArr, description: "Xodimga 1-5 ta amaliy tavsiya" },
  },
} as const;

export interface AnalysisResult {
  relevant: boolean;
  summary: string;
  score: number;
  product: string;
  clientNeed: string;
  criteria: Record<"greeting" | "needs" | "product" | "islamic" | "objections" | "closing", number>;
  strengths: { point: string; quote: string }[];
  mistakes: { point: string; quote: string; severity: "high" | "medium" | "low"; fix: string }[];
  compliance: { issue: string; quote: string; fix: string }[];
  missed: string[];
  objections: { objection: string; handled: boolean; comment: string }[];
  nextStep: string;
  recommendations: string[];
}

const clamp = (n: unknown, max: number) => Math.min(max, Math.max(0, Math.round(Number(n) || 0)));

/** Model javobini tekshirib, baholarni chegaraga keltiradi */
export function normalizeResult(r: AnalysisResult): AnalysisResult {
  const c = r.criteria ?? ({} as AnalysisResult["criteria"]);
  return {
    ...r,
    score: clamp(r.score, 100),
    criteria: {
      greeting: clamp(c.greeting, 10), needs: clamp(c.needs, 10), product: clamp(c.product, 10),
      islamic: clamp(c.islamic, 10), objections: clamp(c.objections, 10), closing: clamp(c.closing, 10),
    },
    strengths: r.strengths ?? [], mistakes: r.mistakes ?? [], compliance: r.compliance ?? [],
    missed: r.missed ?? [], objections: r.objections ?? [], recommendations: r.recommendations ?? [],
  };
}
