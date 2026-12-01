import type { PrismaService } from "../prisma/prisma.service";
/**
 * Yangi lid yaratilganda shu raqam bilan avval bo'lgan, hech bir lidga bog'lanmagan qo'ng'iroqlar unga biriktiriladi
 * (masalan raqam avval qo'ng'iroq qilgan, lid esa keyin qo'lda yoki Facebook'dan ochilgan). Oxirgi 9 raqam bo'yicha.
 */
export async function linkPreviousCalls(prisma: PrismaService, leadId: string, phone: string | null | undefined) {
  const tail = (phone ?? "").replace(/\D/g, "").slice(-9);
  if (tail.length < 7) return 0;
  const r = await prisma.phoneCall.updateMany({ where: { leadId: null, phone: { endsWith: tail } }, data: { leadId } });
  return r.count;
}

