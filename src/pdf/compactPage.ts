import {
  beginText,
  endText,
  grayscale,
  popGraphicsState,
  pushGraphicsState,
  setLineWidth,
  setStrokingColor,
  setTextRenderingMode,
  StandardFonts,
  TextRenderingMode,
} from "pdf-lib";
import type { PDFFont, PDFPage } from "pdf-lib";
import { compact } from "./compactLayout.ts";
import { mm, paper } from "./pageLayout.ts";
import type { TableRow } from "./tableRows.ts";

const black = grayscale(0);
const fromTop = (y: number) => paper.height - mm(y);
const ratings = ["1 忘记", "2 困难", "3 良好", "4 轻松"];

export function drawCompactPage(
  page: PDFPage,
  chinese: PDFFont,
  sheet: { targetDate: string },
  rows: readonly TableRow[],
  copyLeft: number,
  count: number,
  pageNumber: number,
  pageCount: number,
) {
  const digits = page.doc.embedStandardFont(StandardFonts.HelveticaBold);
  const { left, right, titleBaseline, bodyTop, headerTop } = compact;

  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    align: "left" | "center" | "right" = "left",
    font = chinese,
    bold = false,
  ) {
    const width = align === "left" ? 0 : font.widthOfTextAtSize(value, size);
    if (bold) {
      page.pushOperators(
        pushGraphicsState(),
        setLineWidth(0.27),
        setStrokingColor(black),
        beginText(),
        setTextRenderingMode(TextRenderingMode.FillAndOutline),
        endText(),
      );
    }
    page.drawText(value, {
      x: mm(x) - (align === "center" ? width / 2 : width),
      y: fromTop(y),
      size,
      color: black,
      font,
    });
    if (bold) page.pushOperators(popGraphicsState());
  }

  function rule(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    thickness: number,
  ) {
    page.drawLine({
      start: { x: mm(x1), y: fromTop(y1) },
      end: { x: mm(x2), y: fromTop(y2) },
      color: black,
      thickness,
    });
  }

  text("早读复习单", left + 0.15, titleBaseline, 27.5, "left", chinese, true);
  const total = `共 ${count} 项`;
  const countRight = right - 0.15;
  const divider = Math.min(
    right - 21,
    countRight - chinese.widthOfTextAtSize(total, 12) / mm(1) - 3,
  );
  text(
    sheet.targetDate,
    divider - 4,
    titleBaseline - 0.6,
    14.5,
    "right",
    digits,
  );
  rule(divider, titleBaseline - 5.15, divider, titleBaseline + 0.15, 0.7);
  text(total, countRight, titleBaseline - 0.6, 12, "right");

  rule(left, headerTop, right, headerTop, 1.25);
  const headingBaseline = (headerTop + bodyTop) / 2 + 1.5;
  text("序号", left + 1, headingBaseline, 10.8, "left", chinese, true);
  text("回忆内容", copyLeft, headingBaseline, 11.2, "left", chinese, true);
  compact.ratingCenters.forEach((center, i) =>
    text(ratings[i], center, headingBaseline, 10.5, "center", chinese, true),
  );
  rule(left, bodyTop, right, bodyTop, 0.85);

  for (const row of rows) {
    const baseline = row.top + compact.minRow / 2 + 1.65;
    text(
      String(row.position).padStart(2, "0"),
      left + 1,
      baseline,
      compact.numberSize,
      "left",
      digits,
    );
    if (row.continued) text("续", left + 1, baseline + compact.leading, 8.5);
    row.rows.forEach((line, i) => {
      if (line)
        text(line, copyLeft, baseline + i * compact.leading, compact.fontSize);
    });
    if (row.rated) {
      const lastBaseline = baseline + (row.rows.length - 1) * compact.leading;
      for (const center of compact.ratingCenters) {
        page.drawRectangle({
          x: mm(center - compact.box / 2),
          y: fromTop(lastBaseline - 3.75 + compact.box),
          width: mm(compact.box),
          height: mm(compact.box),
          borderWidth: 0.88,
          borderColor: black,
        });
      }
    }
    const bottom = row.top + row.height;
    rule(left, bottom, right, bottom, row.position % 4 === 0 ? 0.88 : 0.56);
  }

  rule(left, compact.footerRule, right, compact.footerRule, 0.78);
  const side = pageNumber % 2 ? "正面" : "背面";
  text(
    `第 ${pageNumber} / ${pageCount} 页 · ${side}`,
    countRight,
    compact.footerBaseline,
    10,
    "right",
  );
}
