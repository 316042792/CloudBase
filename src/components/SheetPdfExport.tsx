import { useEffect, useState } from "react";
import type { prepareReviewPdf } from "../pdf/reviewPdf";
import type { ReviewSheet, ReviewSheetLine } from "../services/reviewSheets";
import { getSheetLayout, saveSheetLayout } from "../services/sheetLayout";
import type { SheetLayoutVersion } from "../services/sheetLayout";

type PreparedPdf = Awaited<ReturnType<typeof prepareReviewPdf>>;
const layoutNames: Record<SheetLayoutVersion, string> = {
  1: "初版原单",
  2: "速勾版",
  3: "黑白紧凑版",
};
type Result<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; value: T };

function side(page: number) {
  return page % 2 ? "正面" : "背面";
}

function PdfDownloads({
  sheet,
  pdf,
  version,
}: {
  sheet: ReviewSheet;
  pdf: PreparedPdf;
  version: SheetLayoutVersion;
}) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [file, setFile] = useState<Result<string>>({ status: "loading" });
  const prefix = sheet.targetDate.slice(2).replaceAll("-", "");
  const digits = Math.max(2, String(pdf.pageCount).length);
  const filename = `${prefix}-复习单-${String(page).padStart(digits, "0")}${side(page)}-${sheet.id.slice(0, 8)}.pdf`;

  useEffect(() => {
    let current = true;
    let url = "";
    async function render() {
      try {
        const bytes = await pdf.renderPage(page);
        if (!current) return;
        const document = new File([new Uint8Array(bytes)], filename, {
          type: "application/pdf",
        });
        url = URL.createObjectURL(document);
        setFile({ status: "ready", value: url });
      } catch (cause) {
        if (current)
          setFile({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "本页 PDF 生成失败，请重试。",
          });
      }
    }
    void render();
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [pdf, page, filename, retry]);

  return (
    <>
      <p className="list-note">
        {layoutNames[version]} · A4 原尺寸（100%），沿长边手动翻纸。
      </p>
      {version < 3 && (
        <p className="list-note">如需黑白紧凑版，可按同一日期生成一份新单。</p>
      )}
      <div className="pdf-page-controls">
        <label htmlFor="pdf-page-number">PDF 页码</label>
        <select
          id="pdf-page-number"
          value={page}
          disabled={file.status === "loading"}
          onChange={(event) => {
            setFile({ status: "loading" });
            setPage(Number(event.target.value));
          }}
        >
          {Array.from({ length: pdf.pageCount }, (_, index) => (
            <option key={index + 1} value={index + 1}>
              第 {index + 1} 页 · {side(index + 1)}（共 {pdf.pageCount} 页）
            </option>
          ))}
        </select>
      </div>
      {file.status === "loading" && (
        <p className="list-note" role="status">
          正在生成第 {page} 页 PDF…
        </p>
      )}
      {file.status === "error" && (
        <>
          <p className="error-message" role="alert">
            {file.message}
          </p>
          <button
            type="button"
            className="list-button"
            onClick={() => {
              setFile({ status: "loading" });
              setRetry((n) => n + 1);
            }}
          >
            重新生成本页
          </button>
        </>
      )}
      {file.status === "ready" && (
        <div className="pdf-page-controls">
          <a
            className="list-button"
            href={file.value}
            target="_blank"
            rel="noopener noreferrer"
          >
            打开本页 PDF
          </a>
          <a className="list-button" href={file.value} download={filename}>
            下载本页 PDF
          </a>
        </div>
      )}
    </>
  );
}

export default function SheetPdfExport({
  ownerId,
  sheet,
  lines,
}: {
  ownerId: string;
  sheet: ReviewSheet;
  lines: readonly ReviewSheetLine[];
}) {
  const [attempt, setAttempt] = useState(0);
  const [prepared, setPrepared] = useState<Result<{
    pdf: PreparedPdf;
    version: SheetLayoutVersion;
  }> | null>(null);

  useEffect(() => {
    if (!attempt) return;
    let current = true;
    async function prepare() {
      try {
        const [engine, stored] = await Promise.all([
          import("../pdf/reviewPdf"),
          getSheetLayout(ownerId, sheet.id),
        ]);
        if (!current) return;
        const pdf = await engine.prepareReviewPdf(sheet, lines, stored.version);
        if (!current) return;
        if (stored.ranges === null) {
          await saveSheetLayout(ownerId, sheet.id, stored.version, pdf.ranges);
        } else if (
          stored.ranges.length !== pdf.ranges.length ||
          stored.ranges.some((range, i) => {
            const expected = pdf.ranges[i];
            return (
              range.position !== expected.position ||
              range.firstPage !== expected.firstPage ||
              range.lastPage !== expected.lastPage
            );
          })
        ) {
          throw new Error(
            "当前分页与已保存的原单不一致，请重新打开原单后重试。",
          );
        }
        if (current)
          setPrepared({
            status: "ready",
            value: { pdf, version: stored.version },
          });
      } catch (cause) {
        if (current)
          setPrepared({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "准备逐页 PDF 失败，请重试。",
          });
      }
    }
    void prepare();
    return () => {
      current = false;
    };
  }, [ownerId, sheet, lines, attempt]);

  return (
    <section className="sheet-pdf-export" aria-label="逐页 PDF">
      {prepared?.status === "ready" ? (
        <PdfDownloads sheet={sheet} {...prepared.value} />
      ) : (
        <>
          <button
            type="button"
            className="list-button"
            disabled={prepared?.status === "loading"}
            onClick={() => {
              setPrepared({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            {prepared?.status === "error" ? "重试导出" : "导出逐页 PDF"}
          </button>
          {prepared?.status === "loading" && (
            <p className="list-note" role="status">
              正在准备原单分页…
            </p>
          )}
          {prepared?.status === "error" && (
            <p className="error-message" role="alert">
              {prepared.message}
            </p>
          )}
        </>
      )}
    </section>
  );
}
