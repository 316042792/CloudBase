import { useEffect, useMemo, useRef, useState } from "react";
import { listReviewSheets, readReviewSheet } from "../services/reviewSheets";
import type { ReviewSheet, ReviewSheetLine } from "../services/reviewSheets";
import SheetPdfExport from "./SheetPdfExport";
import SheetRatingEntry from "./SheetRatingEntry";

const beijingTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const linesPerGroup = 30;
type ReadState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

export function SheetHistory({
  ownerId,
  active,
  disabled,
  onOpen,
}: {
  ownerId: string;
  active: boolean;
  disabled: boolean;
  onOpen: (sheet: ReviewSheet) => void;
}) {
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [list, setList] = useState<
    ReadState<{ items: ReviewSheet[]; hasMore: boolean }>
  >({ status: "loading" });

  useEffect(() => {
    if (!active) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") setRefresh((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [active]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setList({ status: "loading" });
    listReviewSheets(ownerId, page).then(
      (data) => {
        if (current) setList({ status: "ready", data });
      },
      (cause: unknown) => {
        if (current)
          setList({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "暂时无法读取历史复习单，请重试。",
          });
      },
    );
    return () => {
      current = false;
    };
  }, [ownerId, active, page, refresh]);

  return (
    <section className="archive-list" aria-labelledby="history-heading">
      <h2 id="history-heading" className="section-title">
        历史复习单
      </h2>
      {list.status === "loading" && (
        <p className="list-note" role="status">
          正在读取历史复习单…
        </p>
      )}
      {list.status === "error" && (
        <>
          <p className="error-message" role="alert">
            {list.message}
          </p>
          <button
            type="button"
            className="list-button"
            onClick={() => setRefresh((n) => n + 1)}
          >
            重新读取历史
          </button>
        </>
      )}
      {list.status === "ready" && (
        <>
          {list.data.items.length ? (
            <ul className="item-list sheet-history">
              {list.data.items.map((sheet) => (
                <li key={sheet.id}>
                  <div className="sheet-history-row">
                    <strong>
                      <time dateTime={sheet.targetDate}>
                        {sheet.targetDate}
                      </time>{" "}
                      复习单
                    </strong>
                    <button
                      type="button"
                      className="list-button"
                      disabled={disabled}
                      onClick={() => onOpen(sheet)}
                    >
                      打开原单
                    </button>
                  </div>
                  <p className="list-note">
                    生成于{" "}
                    <time dateTime={sheet.createdAt}>
                      {beijingTime.format(new Date(sheet.createdAt))}
                    </time>
                  </p>
                  <p className="list-note">
                    单号 <span className="sheet-id">{sheet.id}</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="list-note">
              {page === 0 ? "还没有已生成的复习单。" : "本页没有复习单。"}
            </p>
          )}
          {(page > 0 || list.data.hasMore) && (
            <nav className="list-pagination" aria-label="历史复习单翻页">
              <button
                type="button"
                className="list-button"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                上一页
              </button>
              <span>第 {page + 1} 页</span>
              <button
                type="button"
                className="list-button"
                disabled={!list.data.hasMore}
                onClick={() => setPage(page + 1)}
              >
                下一页
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

export function OriginalSheet({
  ownerId,
  summary,
  onBack,
}: {
  ownerId: string;
  summary: ReviewSheet;
  onBack: () => void;
}) {
  const [lines, setLines] = useState<ReadState<ReviewSheetLine[]>>({
    status: "loading",
  });
  const [refresh, setRefresh] = useState(0);
  const [group, setGroup] = useState(0);
  const [recording, setRecording] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    let current = true;
    setLines({ status: "loading" });
    readReviewSheet(ownerId, summary.id).then(
      (data) => {
        if (current) setLines({ status: "ready", data: data.lines });
      },
      (cause: unknown) => {
        if (current)
          setLines({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "暂时无法读取原单明细，请重试。",
          });
      },
    );
    return () => {
      current = false;
    };
  }, [ownerId, summary.id, refresh]);

  const start = group * linesPerGroup;
  const total = lines.status === "ready" ? lines.data.length : 0;
  const end = Math.min(start + linesPerGroup, total);
  const groupLines = useMemo(
    () => (lines.status === "ready" ? lines.data.slice(start, end) : []),
    [lines, start, end],
  );
  return (
    <section className="sheet-original" aria-labelledby="original-heading">
      <div className="sheet-history-row">
        <h2
          id="original-heading"
          className="section-title"
          ref={heading}
          tabIndex={-1}
        >
          复习单原单
        </h2>
        <button type="button" className="list-button" onClick={onBack}>
          返回复习单
        </button>
      </div>
      <dl className="sheet-summary">
        <dt>复习日期</dt>
        <dd>
          <time dateTime={summary.targetDate}>{summary.targetDate}</time>
        </dd>
        <dt>生成时间</dt>
        <dd>
          <time dateTime={summary.createdAt}>
            {beijingTime.format(new Date(summary.createdAt))}
          </time>
        </dd>
        <dt>单号</dt>
        <dd className="sheet-id">{summary.id}</dd>
      </dl>
      {lines.status === "loading" && (
        <p className="list-note" role="status">
          正在读取原单明细…
        </p>
      )}
      {lines.status === "error" && (
        <>
          <p className="error-message" role="alert">
            {lines.message}
          </p>
          <button
            className="list-button"
            type="button"
            onClick={() => setRefresh((n) => n + 1)}
          >
            重新读取原单
          </button>
        </>
      )}
      {lines.status === "ready" && (
        <>
          {total > 0 && (
            <>
              <SheetPdfExport
                ownerId={ownerId}
                sheet={summary}
                lines={lines.data}
              />
              <button
                type="button"
                className="list-button rating-toggle"
                aria-expanded={recording}
                onClick={() => setRecording(!recording)}
              >
                {recording ? "收起评分回录" : "回录纸上评分"}
              </button>
            </>
          )}
          {total > linesPerGroup ? (
            <nav className="list-pagination" aria-label="原单题号范围">
              <button
                type="button"
                className="list-button"
                disabled={group === 0}
                onClick={() => setGroup(group - 1)}
              >
                上一组
              </button>
              <span>
                第 {start + 1}–{end} 题，共 {total} 项
              </span>
              <button
                type="button"
                className="list-button"
                disabled={end === total}
                onClick={() => setGroup(group + 1)}
              >
                下一组
              </button>
            </nav>
          ) : (
            <p className="list-note">共 {total} 项</p>
          )}
          {recording ? (
            <SheetRatingEntry
              ownerId={ownerId}
              sheet={summary}
              lines={groupLines}
            />
          ) : (
            <ol className="item-list sheet-lines" start={start + 1}>
              {groupLines.map((line) => (
                <li key={line.itemId} value={line.position}>
                  <p>{line.description}</p>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
