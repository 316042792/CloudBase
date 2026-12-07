import { useEffect, useId, useMemo, useRef, useState } from "react";
import { readSheetReceipt } from "../services/reviewReceipts";
import { onRatingConfirmed } from "../services/reviewRatings";
import type { SheetReceipt as Receipt } from "../services/reviewReceipts";
import type { ReviewSheet, ReviewSheetLine } from "../services/reviewSheets";
import SheetRatingEntry from "./SheetRatingEntry";
import "./sheet-receipt.css";

const groupSize = 30;

export type SheetOpenMode = "review" | "resume";

interface Props {
  ownerId: string;
  sheet: ReviewSheet;
  lines: readonly ReviewSheetLine[];
  initialMode?: SheetOpenMode;
  initialReviewedOn?: string;
}

export default function SheetReceipt({
  ownerId,
  sheet,
  lines,
  initialMode,
  initialReviewedOn,
}: Props) {
  const [day, setDay] = useState(initialReviewedOn ?? sheet.targetDate);
  const [recording, setRecording] = useState(Boolean(initialMode));
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [group, setGroup] = useState(0);
  const [focusTarget, setFocusTarget] = useState<{ position: number } | null>(
    null,
  );
  const [animateStamp, setAnimateStamp] = useState(false);
  const resumeWhenReady = useRef(initialMode === "resume");
  const newlyRated = useRef<{ day: string } | null>(null);
  const dateId = useId();
  const controlsId = useId();

  useEffect(
    () =>
      onRatingConfirmed(ownerId, (result) => {
        if (
          recording &&
          result.sheetId === sheet.id &&
          result.reviewedOn === day &&
          result.created
        ) {
          newlyRated.current = { day };
        }
        setRefresh((v) => v + 1);
      }),
    [ownerId, sheet.id, day, recording],
  );

  useEffect(() => {
    const update = () => {
      if (document.visibilityState === "visible") setRefresh((v) => v + 1);
    };
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  useEffect(() => {
    if (!day) return;
    let current = true;
    const fresh = newlyRated.current;
    readSheetReceipt(ownerId, sheet.id, day).then(
      (data) => {
        if (!current) return;
        if (data.total !== lines.length) {
          setError("回执项数与原单不符，请重新打开原单。");
          return;
        }
        setReceipt(data);
        setError("");
        if (
          data.firstPending === null &&
          fresh?.day === day &&
          newlyRated.current === fresh
        ) {
          setAnimateStamp(true);
        }
        if (newlyRated.current === fresh) newlyRated.current = null;
        if (resumeWhenReady.current) {
          if (data.firstPending !== null) {
            setGroup(Math.floor((data.firstPending - 1) / groupSize));
            setFocusTarget({ position: data.firstPending });
          }
          resumeWhenReady.current = false;
        }
      },
      (cause: unknown) => {
        if (current)
          setError(
            cause instanceof Error ? cause.message : "读取回执失败，请重试。",
          );
      },
    );
    return () => {
      current = false;
    };
  }, [ownerId, sheet.id, day, refresh, lines.length]);

  const current = receipt?.reviewedOn === day && !error ? receipt : null;
  const complete = current !== null && current.recorded === current.total;
  const partial = current !== null && current.recorded > 0 && !complete;
  const start = group * groupSize;
  const groupLines = useMemo(
    () => lines.slice(start, start + groupSize),
    [lines, start],
  );
  const end = start + groupLines.length;

  function resume() {
    resumeWhenReady.current = true;
    setRecording(true);
    setRefresh((v) => v + 1);
  }

  function toggle() {
    if (recording) {
      resumeWhenReady.current = false;
      newlyRated.current = null;
      setAnimateStamp(false);
      setFocusTarget(null);
      setRecording(false);
    } else if (partial) {
      resume();
    } else {
      setRecording(true);
    }
    if (recording || !partial) setRefresh((v) => v + 1);
  }

  function changeGroup(next: number) {
    resumeWhenReady.current = false;
    setFocusTarget(null);
    setGroup(next);
  }

  return (
    <>
      <section className="sheet-receipt" aria-label="早读回执">
        <div className="receipt-top">
          <h3>早读回执</h3>
          {complete && (
            <span
              className={`receipt-stamp${animateStamp ? " stamp-in" : ""}`}
              onAnimationEnd={() => setAnimateStamp(false)}
            >
              已录齐{" "}
              <time
                dateTime={current.reviewedOn}
                aria-label={`所选早读日期 ${current.reviewedOn}`}
              >
                {current.reviewedOn}
              </time>
            </span>
          )}
        </div>
        {current ? (
          <>
            <p className="receipt-count" role="status">
              已录 <strong>{current.recorded}</strong>
              <span> / {current.total} 项</span>
            </p>
            <progress
              className="receipt-meter"
              aria-label="全单已录项数"
              value={current.recorded}
              max={current.total}
            />
          </>
        ) : error ? (
          <div className="receipt-error">
            <p role="alert" className="error-message">
              {error}
            </p>
            <button
              type="button"
              className="list-button"
              onClick={() => setRefresh((v) => v + 1)}
            >
              重新读取回执
            </button>
          </div>
        ) : (
          <p className="list-note" role="status">
            {day ? "正在读取全单进度…" : "请选择实际复习日期。"}
          </p>
        )}
        <div className="receipt-actions">
          <button
            type="button"
            className="list-button"
            aria-controls={controlsId}
            aria-expanded={recording}
            onClick={toggle}
          >
            {recording
              ? "收起评分回录"
              : complete
                ? "查看已录评分"
                : partial
                  ? "继续回录"
                  : "回录纸上评分"}
          </button>
          {recording && partial && (
            <button type="button" className="receipt-jump" onClick={resume}>
              跳到首个待录项 · 序号 {current.firstPending}
            </button>
          )}
        </div>
      </section>
      {recording && (
        <div className="field sheet-date receipt-date">
          <label htmlFor={dateId}>实际复习日期（北京时间）</label>
          <input
            id={dateId}
            type="date"
            required
            value={day}
            onChange={(e) => {
              resumeWhenReady.current = false;
              newlyRated.current = null;
              setAnimateStamp(false);
              setReceipt(null);
              setError("");
              changeGroup(0);
              setDay(e.target.value);
            }}
          />
          <p className="list-note">
            按纸面序号和描述核对，点选一档即保存。纸上留白的项可以跳过。
          </p>
        </div>
      )}
      {lines.length > groupSize && (
        <nav className="list-pagination" aria-label="原单序号范围">
          <button
            type="button"
            className="list-button"
            disabled={group === 0}
            onClick={() => changeGroup(group - 1)}
          >
            上一组
          </button>
          <span>
            序号 {start + 1}–{end}，共 {lines.length} 项
          </span>
          <button
            type="button"
            className="list-button"
            disabled={end === lines.length}
            onClick={() => changeGroup(group + 1)}
          >
            下一组
          </button>
        </nav>
      )}
      <div id={controlsId}>
        {recording ? (
          day && (
            <section aria-label="纸单评分">
              <SheetRatingEntry
                key={day + "/" + group}
                ownerId={ownerId}
                sheetId={sheet.id}
                day={day}
                lines={groupLines}
                refresh={refresh}
                focusTarget={focusTarget}
              />
            </section>
          )
        ) : (
          <ol className="item-list sheet-lines" start={start + 1}>
            {groupLines.map((line) => (
              <li key={line.itemId} value={line.position}>
                <p>{line.description}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}
