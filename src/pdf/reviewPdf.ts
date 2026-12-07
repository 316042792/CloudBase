import fontkit from "@pdf-lib/fontkit";
import { gunzipSync } from "fflate";
import { PDFDocument, rgb } from "pdf-lib";
import type { PDFFont, PDFPage } from "pdf-lib";
import { mm, paginate, paper } from "./pageLayout";
import type { PrintBlock, PrintLine } from "./pageLayout";
import { matrix, paginateMatrix } from "./matrixLayout";
import { drawMatrixPage } from "./matrixPage";
import { compact, paginateCompact } from "./compactLayout";
import { drawCompactPage } from "./compactPage";
import fontUrl from "./fonts/NotoSansSC-Regular-v1.ttf.gz?url";

interface SheetHeading {
  id: string;
  targetDate: string;
}
const ink = rgb(0.09, 0.09, 0.09);
const secondaryInk = rgb(0.25, 0.25, 0.25);
const ratings = ["1 忘记", "2 困难", "3 良好", "4 轻松"];
const contentWidth = paper.width - paper.binding - paper.outside;

async function loadTypeface() {
  const response = await fetch(fontUrl);
  if (!response.ok) throw new Error("打印字体下载失败，请检查网络后重试。");
  const downloaded = new Uint8Array(await response.arrayBuffer());
  // 个别托管网关会根据 .gz 扩展名设置 Content-Encoding，此时浏览器已解压。
  const bytes =
    downloaded[0] === 0x1f && downloaded[1] === 0x8b
      ? gunzipSync(downloaded)
      : downloaded;
  // 使用固定的静态 Noto Sans SC 400（SIL OFL 1.1）。分页和生成 PDF 共用相同字形与字宽。
  const face = fontkit.create(bytes);
  return { bytes, face };
}

let typeface: ReturnType<typeof loadTypeface> | undefined;
function getTypeface() {
  typeface ??= loadTypeface().catch((cause: unknown) => {
    typeface = undefined;
    throw new Error("无法加载打印字体，请检查网络后重试。", { cause });
  });
  return typeface;
}

function drawHeading(
  page: PDFPage,
  font: PDFFont,
  sheet: SheetHeading,
  left: number,
  pageNumber: number,
  total: number,
) {
  const right = left + contentWidth;
  const label = pageNumber % 2 ? "正面" : "背面";
  const date = sheet.targetDate;
  page.drawText("早读复习单", {
    x: left + 1,
    y: paper.height - mm(21),
    size: 20,
    color: ink,
    font,
  });
  page.drawText(date, {
    x: right - 1 - font.widthOfTextAtSize(date, 13),
    y: paper.height - mm(21),
    size: 13,
    color: ink,
    font,
  });
  page.drawText(`单号  ${sheet.id}`, {
    x: left + 1,
    y: paper.height - mm(27.5),
    size: 9,
    color: secondaryInk,
    font,
  });
  const y = paper.height - mm(31);
  page.drawLine({
    start: { x: left + 0.4, y },
    end: { x: right - 0.4, y },
    color: secondaryInk,
    thickness: 0.65,
  });
  const footer = `第 ${pageNumber} / ${total} 页  ·  ${label}`;
  page.drawText(footer, {
    x: right - 1 - font.widthOfTextAtSize(footer, 10),
    y: mm(13),
    size: 10,
    font,
    color: secondaryInk,
  });
}

function drawBlock(
  page: PDFPage,
  font: PDFFont,
  block: PrintBlock,
  left: number,
  gutter: number,
) {
  const x = left + gutter;
  const baseline = block.top - paper.fontSize;
  page.drawText(
    block.continued ? `${block.position}.续` : `${block.position}.`,
    {
      x: left + 1,
      y: baseline,
      font,
      size: 10,
      color: secondaryInk,
    },
  );
  block.rows.forEach((row, index) => {
    if (row)
      page.drawText(row, {
        x,
        y: baseline - index * paper.leading,
        size: paper.fontSize,
        color: ink,
        font,
      });
  });
  if (block.rated) {
    const y = block.top - block.rows.length * paper.leading - mm(4);
    const box = mm(4);
    const step = (contentWidth - gutter) / 4;
    ratings.forEach((label, index) => {
      const boxX = x + step * index;
      page.drawRectangle({
        x: boxX,
        y: y - 1,
        width: box,
        height: box,
        borderWidth: 0.7,
        borderColor: ink,
      });
      page.drawText(label, {
        x: boxX + box + mm(2),
        y,
        size: 10,
        font,
        color: ink,
      });
    });
  }
}

function prepareLegacyLayout(
  sheet: SheetHeading,
  lines: readonly PrintLine[],
  measure: (text: string) => number,
) {
  const gutter = Math.max(mm(12), measure(`${lines.length}.续`) + mm(2));
  const { pages, ranges } = paginate(
    lines,
    contentWidth - gutter - mm(2),
    measure,
  );
  return {
    pageCount: pages.length,
    ranges,
    drawPage(page: PDFPage, font: PDFFont, pageNumber: number) {
      const left = pageNumber % 2 ? paper.binding : paper.outside;
      drawHeading(page, font, sheet, left, pageNumber, pages.length);
      for (const block of pages[pageNumber - 1])
        drawBlock(page, font, block, left, gutter);
    },
  };
}

function prepareMatrixLayout(
  sheet: SheetHeading,
  lines: readonly PrintLine[],
  measure: (text: string) => number,
) {
  const { pages, ranges, copyOffset } = paginateMatrix(lines, measure);
  return {
    pageCount: pages.length,
    ranges,
    drawPage(page: PDFPage, font: PDFFont, pageNumber: number) {
      drawMatrixPage(
        page,
        font,
        sheet,
        pages[pageNumber - 1],
        copyOffset,
        lines.length,
        pageNumber,
        pages.length,
      );
    },
  };
}

function prepareCompactLayout(
  sheet: SheetHeading,
  lines: readonly PrintLine[],
  measure: (text: string) => number,
) {
  const { pages, ranges, copyLeft } = paginateCompact(lines, measure);
  return {
    pageCount: pages.length,
    ranges,
    drawPage(page: PDFPage, font: PDFFont, pageNumber: number) {
      drawCompactPage(
        page,
        font,
        sheet,
        pages[pageNumber - 1],
        copyLeft,
        lines.length,
        pageNumber,
        pages.length,
      );
    },
  };
}

export async function prepareReviewPdf(
  sheet: SheetHeading,
  lines: readonly PrintLine[],
  layoutVersion: number,
) {
  if (layoutVersion !== 1 && layoutVersion !== 2 && layoutVersion !== 3)
    throw new Error("当前网站不支持这份原单的打印版式。");
  if (lines.length === 0) throw new Error("原单没有可导出的记忆项。");
  const { bytes, face } = await getTypeface();
  const advances = new Map<number, number>();
  const fontSize = {
    1: paper.fontSize,
    2: matrix.fontSize,
    3: compact.fontSize,
  }[layoutVersion];
  function measure(text: string) {
    let total = 0;
    for (const char of text) {
      const code = char.codePointAt(0)!;
      let advance = advances.get(code);
      if (advance === undefined) {
        if (!face.hasGlyphForCodePoint(code)) {
          throw new Error(
            `打印字体缺少字符「${char}」(U+${code.toString(16).toUpperCase()})。`,
          );
        }
        advance =
          (face.glyphForCodePoint(code).advanceWidth * fontSize) /
          face.unitsPerEm;
        advances.set(code, advance);
      }
      total += advance;
    }
    return total;
  }
  const prepare = {
    1: prepareLegacyLayout,
    2: prepareMatrixLayout,
    3: prepareCompactLayout,
  }[layoutVersion];
  const layout = prepare(sheet, lines, measure);
  return {
    pageCount: layout.pageCount,
    ranges: layout.ranges,
    async renderPage(pageNumber: number): Promise<Uint8Array> {
      if (
        !Number.isSafeInteger(pageNumber) ||
        pageNumber < 1 ||
        pageNumber > layout.pageCount
      ) {
        throw new Error("复习单页码超出范围。");
      }
      const doc = await PDFDocument.create({ updateMetadata: false });
      doc.registerFontkit({ create: () => face });
      const font = await doc.embedFont(bytes, {
        subset: true,
        customName: "NotoSansSC-Regular",
      });
      doc.setTitle(`${sheet.targetDate} 早读复习单 · 第 ${pageNumber} 页`);
      if (layoutVersion < 3) doc.setSubject(`单号 ${sheet.id}`);
      doc.setLanguage("zh-CN");
      const page = doc.addPage([paper.width, paper.height]);
      layout.drawPage(page, font, pageNumber);
      return doc.save();
    },
  };
}
