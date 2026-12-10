import { PrismaService } from "../prisma/prisma.service";
import { loadPhonesAuto } from "../crm/crm-phones";

const tail = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-9);

/**
 * CRM mijozlari raqamlari: CRM telefonlar ro'yxati (crm.html / CRM_PHONES_FILE) va operator qo'lda qo'shgan raqamlar
 * (ClientPhone). Oxirgi 9 raqam -> mijoz nomi (noma'lum bo'lsa - bo'sh satr). Qo'lda qo'shilgani ustun.
 */
export async function crmPhoneBook(prisma: PrismaService): Promise<Map<string, string>> {
  const book = new Map<string, string>();
  for (const e of await loadPhonesAuto().catch(() => [])) {
    for (const p of [e.p, e.p2]) {
      const t = tail(p);
      if (t.length >= 7) book.set(t, e.n ?? "");
    }
  }
  const manual = await prisma.clientPhone.findMany({ select: { phone: true, clientName: true } });
  for (const m of manual) {
    const t = tail(m.phone);
    if (t.length >= 7) book.set(t, m.clientName ?? book.get(t) ?? "");
  }
  return book;
}

/** Raqam CRM mijoziga tegishlimi: nomi (noma'lum bo'lsa "") yoki null */
export const crmClientName = (book: Map<string, string>, phone: string | null | undefined): string | null => {
  const t = tail(phone);
  return t.length >= 7 && book.has(t) ? book.get(t)! : null;
};
