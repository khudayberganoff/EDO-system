import JSZip = require("jszip");

/**
 * ExcelJS diagramma yoza olmaydi: tayyor .xlsx ichiga haqiqiy Excel diagrammalarini (DrawingML chart) qo'shamiz.
 * Diagrammalar varaqdagi kataklarga havola qiladi (ma'lumot o'zgarsa - diagramma ham), keshdagi qiymatlar esa
 * fayl ochilishi bilanoq ko'rinishi uchun.
 */

export interface ChartSeries {
  name: string;
  /** Qiymatlar diapazoni, masalan `'Diagramma jadvali'!$B$2:$B$10` */
  ref: string;
  nameRef: string;
  values: number[];
  color: string;
  /** Ustun ustida qiymat yozilsinmi */
  labels?: boolean;
  /** Alohida nuqtalar rangi (indeks -> rang) */
  pointColors?: Record<number, string>;
}

export interface ChartSpec {
  title: string;
  /** col - vertikal ustunlar, bar - gorizontal */
  dir: "col" | "bar";
  catRef: string;
  categories: string[];
  series: ChartSeries[];
  /** 100 - seriyalar bir-birining ustiga (veb-hisobotdagi "kelgan / aloqaga chiqilgan" kabi) */
  overlap?: number;
  gapWidth?: number;
  legend?: boolean;
  /** Joylashuv (0 dan boshlanadigan ustun/qator; to - shu katakkacha) */
  from: { col: number; row: number };
  to: { col: number; row: number };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fill = (c: string) => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`;
const TEXT = "475569";
const GRID = "E2E8F0";

function strCache(items: string[]) {
  return `<c:strCache><c:ptCount val="${items.length}"/>${items.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("")}</c:strCache>`;
}
function numCache(items: number[]) {
  return `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${items.length}"/>${items.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("")}</c:numCache>`;
}
const txPr = (sz: number, color = TEXT, bold = false) =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="${bold ? 1 : 0}">${fill(color)}</a:defRPr></a:pPr><a:endParaRPr lang="uz-UZ"/></a:p></c:txPr>`;

export function chartXml(s: ChartSpec): string {
  const horizontal = s.dir === "bar";
  const series = s.series.map((ser, i) => {
    const dpts = Object.entries(ser.pointColors ?? {}).map(([idx, c]) =>
      `<c:dPt><c:idx val="${idx}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr>${fill(c)}</c:spPr></c:dPt>`).join("");
    const dLbls = ser.labels
      ? `<c:dLbls><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txPr(900, "334155")}<c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`
      : `<c:dLbls><c:delete val="1"/></c:dLbls>`;
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>`
      + `<c:tx><c:strRef><c:f>${esc(ser.nameRef)}</c:f>${strCache([ser.name])}</c:strRef></c:tx>`
      + `<c:spPr>${fill(ser.color)}<a:ln><a:noFill/></a:ln></c:spPr><c:invertIfNegative val="0"/>${dpts}${dLbls}`
      + `<c:cat><c:strRef><c:f>${esc(s.catRef)}</c:f>${strCache(s.categories)}</c:strRef></c:cat>`
      + `<c:val><c:numRef><c:f>${esc(ser.ref)}</c:f>${numCache(ser.values)}</c:numRef></c:val></c:ser>`;
  }).join("");
  const noLine = `<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>`;
  // Gorizontal diagrammada birinchi toifa tepada bo'lishi uchun toifalar teskari, qiymat o'qi pastda
  const catAx = `<c:catAx><c:axId val="5001"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/>`
    + `<c:axPos val="${horizontal ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>`
    + `<c:spPr><a:ln w="9525">${fill("CBD5E1")}</a:ln></c:spPr>${txPr(900)}<c:crossAx val="5002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
  const valAx = `<c:valAx><c:axId val="5002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="${horizontal ? 1 : 0}"/>`
    + `<c:axPos val="${horizontal ? "b" : "l"}"/><c:majorGridlines><c:spPr><a:ln w="6350">${fill(GRID)}</a:ln></c:spPr></c:majorGridlines>`
    + `<c:numFmt formatCode="0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${noLine}${txPr(900, "94A3B8")}`
    + `<c:crossAx val="5001"/><c:crosses val="${horizontal ? "max" : "autoZero"}"/><c:crossBetween val="between"/></c:valAx>`;
  const legend = s.legend ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${txPr(900)}</c:legend>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<c:roundedCorners val="0"/><c:chart>`
    + `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1">${fill("0F172A")}</a:defRPr></a:pPr><a:r><a:rPr lang="uz-UZ" sz="1200" b="1">${fill("0F172A")}</a:rPr><a:t>${esc(s.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    + `<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>`
    + `<c:barChart><c:barDir val="${s.dir}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series}`
    + `<c:gapWidth val="${s.gapWidth ?? 60}"/>${s.overlap !== undefined ? `<c:overlap val="${s.overlap}"/>` : ""}<c:axId val="5001"/><c:axId val="5002"/></c:barChart>`
    + `${catAx}${valAx}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr></c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>`
    + `<c:spPr>${fill("FFFFFF")}<a:ln w="9525">${fill(GRID)}</a:ln></c:spPr>`
    + `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr><a:latin typeface="Calibri"/></a:defRPr></a:pPr><a:endParaRPr lang="uz-UZ"/></a:p></c:txPr>`
    + `</c:chartSpace>`;
}

function drawingXml(charts: ChartSpec[]): string {
  const anchors = charts.map((c, i) =>
    `<xdr:twoCellAnchor editAs="oneCell">`
    + `<xdr:from><xdr:col>${c.from.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.from.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>`
    + `<xdr:to><xdr:col>${c.to.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.to.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`
    + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="${esc(c.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>`
    + `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdC${i + 1}"/></a:graphicData></a:graphic>`
    + `</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors}</xdr:wsDr>`;
}

const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const REL_DRAWING = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing";
const REL_CHART = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";

/** `sheetName` varag'iga diagrammalarni qo'shadi (varaqda boshqa rasm/diagramma bo'lmasligi kerak). */
export async function addCharts(xlsx: Buffer, sheetName: string, charts: ChartSpec[]): Promise<Buffer> {
  if (!charts.length) return xlsx;
  const zip = await JSZip.loadAsync(xlsx);
  const read = async (p: string) => { const f = zip.file(p); if (!f) throw new Error(`xlsx ichida ${p} yo'q`); return f.async("string"); };

  // Varaq nomi -> fayl (workbook.xml va uning bog'lanishlari orqali; tartibga tayanmaymiz)
  const wb = await read("xl/workbook.xml");
  const sheetTag = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`name="${esc(sheetName)}"`));
  const rid = sheetTag?.match(/r:id="([^"]+)"/)?.[1];
  if (!rid) throw new Error(`Varaq topilmadi: ${sheetName}`);
  const wbRels = await read("xl/_rels/workbook.xml.rels");
  const target = [...wbRels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`Id="${rid}"`))?.match(/Target="([^"]+)"/)?.[1];
  if (!target) throw new Error(`Varaq fayli topilmadi: ${sheetName}`);
  const sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  const sheetFile = sheetPath.split("/").pop()!;
  const relsPath = `xl/worksheets/_rels/${sheetFile}.rels`;

  let n = 1;
  while (zip.file(`xl/drawings/drawing${n}.xml`)) n++;
  const firstChart = (() => { let k = 1; while (zip.file(`xl/charts/chart${k}.xml`)) k++; return k; })();

  // Varaq -> rasm qatlami
  let sheetXml = await read(sheetPath);
  if (sheetXml.includes("<drawing ")) throw new Error("Varaqda allaqachon rasm qatlami bor");
  const drawRid = "rIdEdoDrawing1";
  const drawTag = `<drawing r:id="${drawRid}"/>`;
  if (!/xmlns:r="/.test(sheetXml.slice(0, 600))) sheetXml = sheetXml.replace("<worksheet ", `<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" `);
  // CT_Worksheet tartibi: ... headerFooter, rowBreaks, colBreaks, ..., drawing, legacyDrawing, ..., tableParts, extLst
  const before = ["<legacyDrawing", "<legacyDrawingHF", "<picture", "<oleObjects", "<controls", "<webPublishItems", "<tableParts", "<extLst", "</worksheet>"];
  const pos = Math.min(...before.map((t) => sheetXml.indexOf(t)).filter((i) => i >= 0));
  sheetXml = sheetXml.slice(0, pos) + drawTag + sheetXml.slice(pos);
  zip.file(sheetPath, sheetXml);

  const rel = `<Relationship Id="${drawRid}" Type="${REL_DRAWING}" Target="../drawings/drawing${n}.xml"/>`;
  const existingRels = zip.file(relsPath) ? await read(relsPath) : null;
  zip.file(relsPath, existingRels
    ? existingRels.replace("</Relationships>", `${rel}</Relationships>`)
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}">${rel}</Relationships>`);

  zip.file(`xl/drawings/drawing${n}.xml`, drawingXml(charts));
  zip.file(`xl/drawings/_rels/drawing${n}.xml.rels`,
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}">`
    + charts.map((_, i) => `<Relationship Id="rIdC${i + 1}" Type="${REL_CHART}" Target="../charts/chart${firstChart + i}.xml"/>`).join("")
    + `</Relationships>`);
  charts.forEach((c, i) => zip.file(`xl/charts/chart${firstChart + i}.xml`, chartXml(c)));

  let ct = await read("[Content_Types].xml");
  const overrides = [`<Override PartName="/xl/drawings/drawing${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`,
    ...charts.map((_, i) => `<Override PartName="/xl/charts/chart${firstChart + i}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`)];
  ct = ct.replace("</Types>", `${overrides.join("")}</Types>`);
  zip.file("[Content_Types].xml", ct);

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
