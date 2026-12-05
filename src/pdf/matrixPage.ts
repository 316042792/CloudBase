import {
  beginText,
  endText,
  LineJoinStyle,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineJoin,
  setLineWidth,
  setStrokingColor,
  setTextRenderingMode,
  StandardFonts,
  TextRenderingMode,
} from "pdf-lib";
import type { PDFFont, PDFPage } from "pdf-lib";
import { matrix } from "./matrixLayout";
import type { MatrixRow } from "./matrixLayout";
import { mm, paper } from "./pageLayout";

const color = (red: number, green: number, blue: number) =>
  rgb(red / 255, green / 255, blue / 255);
const ink = color(25, 47, 58);
const body = color(23, 40, 47);
const muted = color(68, 89, 101);
const white = rgb(1, 1, 1);
const alternate = color(241, 244, 243);
const rowRule = color(163, 178, 181);
const columnRule = color(145, 162, 168);
const headerRule = color(105, 124, 132);
const labels = ["忘记", "困难", "良好", "轻松"];
const columnWidth = (matrix.width - matrix.scoreOffset) / labels.length;

export function drawMatrixPage(
  page: PDFPage,
  chinese: PDFFont,
  sheet: { id: string; targetDate: string },
  rows: readonly MatrixRow[],
  copyOffset: number,
  count: number,
  pageNumber: number,
  pageCount: number,
) {
  const bold = page.doc.embedStandardFont(StandardFonts.HelveticaBold);
  const latin = page.doc.embedStandardFont(StandardFonts.Helvetica);
  const left = pageNumber % 2 ? matrix.frontLeft : matrix.backLeft;
  const right = left + matrix.width;
  const score = left + matrix.scoreOffset;
  const number = left + matrix.numberOffset;
  const copy = left + copyOffset;
  const fromTop = (y: number) => paper.height - mm(y);

  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    fill = body,
    font = chinese,
    align: "left" | "right" | "center" = "left",
    weight = 0,
  ) {
    const width = align === "left" ? 0 : font.widthOfTextAtSize(value, size);
    if (weight) {
      page.pushOperators(
        pushGraphicsState(),
        setLineWidth(weight),
        setLineJoin(LineJoinStyle.Round),
        setStrokingColor(fill),
        beginText(),
        setTextRenderingMode(TextRenderingMode.FillAndOutline),
        endText(),
      );
    }
    page.drawText(value, {
      x: mm(x) - (align === "center" ? width / 2 : width),
      y: fromTop(y),
      size,
      color: fill,
      font,
    });
    if (weight) page.pushOperators(popGraphicsState());
  }
  function rule(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: typeof ink,
    thickness: number,
  ) {
    page.drawLine({
      start: { x: mm(x1), y: fromTop(y1) },
      end: { x: mm(x2), y: fromTop(y2) },
      color: stroke,
      thickness,
    });
  }
  function rect(
    x: number,
    y: number,
    width: number,
    height: number,
    fill: typeof ink,
    borderWidth = 0,
  ) {
    page.drawRectangle({
      x: mm(x),
      y: fromTop(y + height),
      width: mm(width),
      height: mm(height),
      color: fill,
      borderWidth,
      borderColor: borderWidth ? muted : undefined,
    });
  }

  rule(left, 16, right, 16, ink, 1.75);
  text("早读复习单", left, 31.7, 29.5, ink, chinese, "left", 0.53);
  text("复习日期", right, 24, 8.4, muted, chinese, "right");
  text(sheet.targetDate, right, 32.2, 17.5, ink, bold, "right");
  text(`共 ${count} 项`, left, 41.5, 10.1, muted);
  text("每项勾选一档", right, 41.5, 9.1, muted, chinese, "right");

  const top = matrix.headerTop;
  rect(left, top, matrix.width, matrix.bodyTop - top, ink);
  text("题号", number, top + 9.1, 8.9, white);
  text("回忆内容", copy, top + 9.1, 11.4, white, chinese, "left", 0.15);
  labels.forEach((label, index) => {
    const start = score + index * columnWidth;
    const center = start + columnWidth / 2;
    text(String(index + 1), center, top + 6, 11.3, white, bold, "center");
    text(label, center, top + 11.5, 9.2, white, chinese, "center");
    if (index) rule(start, top + 2.7, start, top + 11.8, headerRule, 0.35);
  });

  for (const row of rows) {
    const middle = row.top + row.height / 2;
    if (row.position % 2 === 0)
      rect(left, row.top, matrix.width, row.height, alternate);
    text(
      String(row.position).padStart(2, "0"),
      number,
      middle + 1.35,
      11.3,
      muted,
      bold,
    );
    if (row.continued) text("续", number, middle + 6, 8.4, muted);
    row.rows.forEach((line, index) => {
      const baseline =
        middle + 1.5 + matrix.leading * (index - (row.rows.length - 1) / 2);
      if (line) text(line, copy, baseline, matrix.fontSize);
    });
    if (row.rated) {
      labels.forEach((_, index) => {
        const center = score + (index + 0.5) * columnWidth;
        rect(center - 2.25, middle - 2.25, 4.5, 4.5, white, 0.82);
      });
    }
    rule(left, row.top + row.height, right, row.top + row.height, rowRule, 0.4);
  }
  const last = rows[rows.length - 1];
  const bottom = last.top + last.height;
  rule(score, matrix.bodyTop, score, bottom, columnRule, 0.48);
  rule(left, bottom, right, bottom, ink, 0.88);
  text("单号", left, 277.9, 8, muted);
  text(sheet.id, left + 9.3, 277.9, 8.15, muted, latin);
  const side = pageNumber % 2 ? "正面" : "背面";
  text(
    `第 ${pageNumber} 页 / 共 ${pageCount} 页   ·   ${side}`,
    right,
    277.9,
    8.5,
    muted,
    chinese,
    "right",
  );
}
