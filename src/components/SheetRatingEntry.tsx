import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { readSheetRatings, saveSheetRating } from "../services/reviewRatings";
import type {
  ReviewGrade,
  SavedRating,
  SheetRatingRow,
} from "../services/reviewRatings";
import type { ReviewSheetLine } from "../services/reviewSheets";

const grades = [1, 2, 3, 4] as const;
const gradeNames = { 1: "忘记", 2: "困难", 3: "良好", 4: "轻松" } as const;
const beijingTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  dateStyle: "short",
  timeStyle: "medium",
  hourCycle: "h23",
});

type Choice = {
  rating: ReviewGrade;
  previous: SavedRating | null;
};
type WriteState =
  | { status: "idle" | "saving" | "conflict" }
  | { status: "error"; message: string; choice: Choice };
type ReadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: SheetRatingRow[]; warning?: string };

function RatingItem({
  ownerId,
  sheetId,
  line,
  row,
  day,
  focusTarget,
  onConfirmed,
}: {
  ownerId: string;
  sheetId: string;
  line: ReviewSheetLine;
  row: SheetRatingRow;
  day: string;
  focusTarget: { position: number } | null;
  onConfirmed: (row: SheetRatingRow) => void;
}) {
  const [editing, setEditing] = useState<SavedRating | null>(null);
  const [write, setWrite] = useState<WriteState>({ status: "idle" });
  const inFlight = useRef(false);
  const item = useRef<HTMLLIElement>(null);
  const event = row.event;
  const busy = write.status === "saving";

  useEffect(() => {
    if (focusTarget?.position === line.position) item.current?.focus();
  }, [focusTarget, line.position]);

  async function submit(choice: Choice) {
    if (inFlight.current) return;
    inFlight.current = true;
    setWrite({ status: "saving" });
    try {
      const result = await saveSheetRating(
        ownerId,
        sheetId,
        line.position,
        choice.rating,
        day,
        choice.previous,
      );
      onConfirmed(result.row);
      setEditing(null);
      setWrite({ status: result.status === "conflict" ? "conflict" : "idle" });
    } catch (cause) {
      setWrite({
        status: "error",
        choice,
        message:
          cause instanceof Error
            ? cause.message
            : "暂时无法确认保存结果，请重试。",
      });
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <li value={line.position} ref={item} tabIndex={-1}>
      <fieldset aria-label={`序号 ${line.position}`} aria-busy={busy}>
        <p>{line.description}</p>
        <p className="list-note rating-status" role="status">
          {event && !busy && write.status !== "error" && (
            <Check aria-hidden="true" size={16} strokeWidth={3} />
          )}
          {busy
            ? "正在保存…"
            : write.status === "error"
              ? "本次保存待确认"
              : event
                ? `已录 · ${event.rating} ${gradeNames[event.rating]}`
                : "待录"}
        </p>
        {event && (
          <div className="rating-record">
            {event.sheetId !== sheetId && <p>同一项已由另一份复习单录入。</p>}
            <p>
              复习日期{" "}
              <time dateTime={event.reviewedOn}>{event.reviewedOn}</time>
            </p>
            <p>
              首次录入{" "}
              <time dateTime={event.recordedAt}>
                {beijingTime.format(new Date(event.recordedAt))}
              </time>
            </p>
            <p>
              下次复习 <time dateTime={row.dueOn}>{row.dueOn}</time>
            </p>
          </div>
        )}
        {write.status === "conflict" && (
          <p role="alert" className="entry-feedback">
            另一端已保存评分，当前显示最新记录。如需修改，请点「更正评分」。
          </p>
        )}
        {write.status === "error" && (
          <div className="entry-feedback">
            <p className="error-message" role="alert">
              {write.choice.rating} {gradeNames[write.choice.rating]} ·{" "}
              {write.message}
            </p>
            <button
              type="button"
              className="list-button"
              onClick={() => void submit(write.choice)}
            >
              重试保存
            </button>
          </div>
        )}
        {!event || editing ? (
          <>
            <div className="rating-options">
              {grades.map((grade) => (
                <button
                  key={grade}
                  type="button"
                  className="list-button"
                  disabled={
                    busy || write.status === "error" || event?.rating === grade
                  }
                  onClick={() =>
                    void submit({ rating: grade, previous: editing })
                  }
                >
                  {grade} {gradeNames[grade]}
                </button>
              ))}
            </div>
            {editing && (
              <button
                type="button"
                className="list-button rating-edit"
                disabled={busy}
                onClick={() => {
                  setEditing(null);
                  setWrite({ status: "idle" });
                }}
              >
                取消更正
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            className="list-button rating-edit"
            onClick={() => {
              setEditing(event);
              setWrite({ status: "idle" });
            }}
          >
            更正评分
          </button>
        )}
      </fieldset>
    </li>
  );
}

export default function SheetRatingEntry({
  ownerId,
  sheetId,
  day,
  lines,
  focusTarget,
  refresh,
}: {
  ownerId: string;
  sheetId: string;
  day: string;
  lines: readonly ReviewSheetLine[];
  focusTarget: { position: number } | null;
  refresh: number;
}) {
  const [read, setRead] = useState<ReadState>({ status: "loading" });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const rows = await readSheetRatings(
          ownerId,
          sheetId,
          day,
          lines.map((line) => line.position),
        );
        if (
          rows.length !== lines.length ||
          rows.some(
            (row, i) =>
              row.position !== lines[i].position ||
              row.itemId !== lines[i].itemId,
          )
        ) {
          throw new Error("评分与原单序号不符，请重新读取。");
        }
        if (current) setRead({ status: "ready", rows });
      } catch (cause) {
        const message =
          cause instanceof Error ? cause.message : "读取评分失败，请重试。";
        if (current)
          setRead((previous) =>
            previous.status === "ready"
              ? { ...previous, warning: message }
              : { status: "error", message },
          );
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [ownerId, sheetId, day, lines, retry, refresh]);

  if (read.status === "loading")
    return (
      <p className="list-note" role="status">
        正在读取评分…
      </p>
    );
  const warning = read.status === "error" ? read.message : read.warning;
  return (
    <>
      {warning && (
        <>
          <p className="error-message" role="alert">
            {warning}
          </p>
          <button
            type="button"
            className="list-button"
            onClick={() => setRetry((n) => n + 1)}
          >
            重新读取评分
          </button>
        </>
      )}
      {read.status === "ready" && (
        <ol className="item-list sheet-lines" start={lines[0]?.position}>
          {lines.map((line, i) => (
            <RatingItem
              key={line.position}
              ownerId={ownerId}
              sheetId={sheetId}
              line={line}
              row={read.rows[i]}
              day={day}
              focusTarget={focusTarget}
              onConfirmed={(row) => {
                setRead((previous) =>
                  previous.status === "ready"
                    ? {
                        status: "ready",
                        rows: previous.rows.map((old) =>
                          old.position === row.position ? row : old,
                        ),
                      }
                    : previous,
                );
              }}
            />
          ))}
        </ol>
      )}
    </>
  );
}
