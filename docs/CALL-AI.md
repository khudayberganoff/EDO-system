# Suhbatlarni Claude AI orqali tahlil qilish

Har bir yozib olingan suhbat (FreePBX'dan kelgan kiruvchi/chiquvchi qo'ng'iroqlar va lidga qo'lda biriktirilgan yozuvlar)
avtomatik tahlil qilinadi: xodim mijozga islom moliyasi mahsulotini qanday tushuntirgani baholanadi.

```
Yozuv (mp3) ──► Speech-to-text (ElevenLabs Scribe yoki OpenAI Whisper) ──► matn
matn ──► Claude (Anthropic) ──► baho 0-100, mezonlar, yutuqlar, xatolar, islom moliyasi eslatmalari, tavsiyalar
```

Natija:
- **Qo'ng'iroqlar** ro'yxatida "AI baho" ustuni (bosilsa — batafsil tahlil va suhbat matni);
- lid oynasida — qo'ng'iroqlar va "Suhbat yozuvlari" yonida;
- **Hisobotlar** → "Suhbat sifati (Claude AI)": xodimlar bo'yicha o'rtacha baho va mezonlar.

## Sozlash (administrator)

1. **Anthropic API kaliti**: https://console.anthropic.com → API Keys → Create Key. To'lov (Billing) ulanadi.
2. **Speech-to-text kaliti** (bittasi):
   - **ElevenLabs** (tavsiya: o'zbek tilini yaxshi taniydi va xodim/mijoz ovozini ajratadi): https://elevenlabs.io → Profile → API Keys.
   - **OpenAI Whisper**: https://platform.openai.com → API keys. Yoki o'zingizning Whisper serveringiz (OpenAI'ga mos API manzili).
3. Call-markaz: **Sozlamalar → Integratsiyalar → "Suhbat tahlili (Claude AI)"**:
   kalitlarni kiriting, "Suhbatlarni avtomatik tahlil qilish" ni belgilang → **Saqlash** → **Kalitlarni tekshirish**.
4. (Ixtiyoriy) **Kompaniya mahsulotlari va qoidalari** maydoniga mahsulot shartlarini yozing (ustama, muddat, boshlang'ich to'lov,
   garov, hujjatlar). Claude xodim aytgan shartlarni shu bilan solishtiradi.

Kalitlar faqat shu sahifada kiritiladi, bazada shifrlangan holda saqlanadi va qayta ko'rsatilmaydi. Ularni chatga,
skrinshotga yoki xatga yubormang. Sizib chiqsa — Anthropic/ElevenLabs kabinetida o'chirib, yangisini kiriting.

## Qanday ishlaydi

- Yoqilgan paytdan keyingi yozuvlar tahlil qilinadi. Avvalgilari uchun — "Oxirgi 7 kunni ham tahlil qilish".
- Faqat **javob berilgan** va **"Eng qisqa suhbat"** (standart 20 soniya) dan uzun qo'ng'iroqlar; yozuv qo'ng'iroqqa biriktirilgach.
- Navbat ketma-ket ishlaydi (taxminan har 15 soniyada bittadan), **kunlik cheklov** (standart 300 ta) dan oshmaydi.
- Juda qisqa yoki mahsulotga oid bo'lmagan suhbatlar (noto'g'ri raqam, avtojavob) "AI —" bo'lib, o'rtacha bahoga kirmaydi.
- Tarmoq xatosi yoki Claude band bo'lsa — 3 martagacha qayta uriniladi. Kalit noto'g'ri bo'lsa navbat to'xtaydi
  (kartada ogohlantirish chiqadi) va kalit qayta saqlangach davom etadi; yozuvlar yo'qolmaydi.
- Har bir suhbatni "Qayta tahlil" tugmasi bilan qayta baholash mumkin (OBSERVER'dan tashqari).

## Model va narx

Standart model — `claude-opus-5-5` (eng aniq). Arzonroq variantlar: `claude-sonnet-5-5`, `claude-haiku-5-5`.
Bitta 3-5 daqiqalik suhbat tahlili Opus bilan taxminan bir necha sent turadi; speech-to-text — xizmat tarifiga ko'ra
(daqiqa bo'yicha). Aniq sarfni Anthropic Console → Usage bo'limida kuzating.

## Maxfiylik

- Yozuv tanlangan speech-to-text xizmatiga, matni Anthropic'ga yuboriladi. Mijozning ismi va telefon raqami **yuborilmaydi**
  (faqat qo'ng'iroq yo'nalishi, davomiyligi, lid bosqichi va loyiha turi).
- Mijozni suhbat yozib olinishi haqida ogohlantiring (FreePBX kirish xabari).
- AI bahosi — yordamchi vosita; xodim haqidagi yakuniy xulosani rahbar chiqaradi.
