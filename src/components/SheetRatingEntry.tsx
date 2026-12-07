import { useEffect, useRef, useState } from "react";
import { readSheetRatings, saveSheetRating } from "../services/reviewRatings";
import type {
  ReviewGrade,
  SavedRating,
  SheetRatingRow,
} from "../services/reviewRatings";
import type { ReviewSheet, ReviewSheetLine } from "../services/reviewSheets";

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
  | { status: "ready"; rows: SheetRatingRow[] };

function RatingItem({
  ownerId,
  sheetId,
  line,
  initial,
  day,
}: {
  ownerId: string;
  sheetId: string;
  line: ReviewSheetLine;
  initial: SheetRatingRow;
  day: string;
}) {
  const [row, setRow] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [write, setWrite] = useState<WriteState>({ status: "idle" });
  const inFlight = useRef(false);
  const event = row.event;
  const busy = write.status === "saving";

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
      setRow(result.row);
      setEditing(false);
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
    <li value={line.position}>
      <fieldset aria-label={`序号 ${line.position}`} aria-busy={busy}>
        <p>{line.description}</p>
        <p className="list-note" role="status">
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
                  disabled={busy || event?.rating === grade}
                  onClick={() =>
                    void submit({ rating: grade, previous: event })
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
                  setEditing(false);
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
              setEditing(true);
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

function RatingGroup({
  ownerId,
  sheetId,
  day,
  lines,
}: {
  ownerId: string;
  sheetId: string;
  day: string;
  lines: readonly ReviewSheetLine[];
}) {
  const [read, setRead] = useState<ReadState>({ status: "loading" });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    setRead({ status: "loading" });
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
        if (current)
          setRead({
            status: "error",
            message:
              cause instanceof Error ? cause.message : "读取评分失败，请重试。",
          });
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [ownerId, sheetId, day, lines, retry]);

  if (read.status === "loading")
    return (
      <p className="list-note" role="status">
        正在读取评分…
      </p>
    );
  if (read.status === "error")
    return (
      <>
        <p className="error-message" role="alert">
          {read.message}
        </p>
        <button
          type="button"
          className="list-button"
          onClick={() => setRetry((n) => n + 1)}
        >
          重新读取评分
        </button>
      </>
    );
  return (
    <ol className="item-list sheet-lines" start={lines[0]?.position}>
      {lines.map((line, i) => (
        <RatingItem
          key={line.position}
          ownerId={ownerId}
          sheetId={sheetId}
          line={line}
          initial={read.rows[i]}
          day={day}
        />
      ))}
    </ol>
  );
}

export default function SheetRatingEntry({
  ownerId,
  sheet,
  lines,
}: {
  ownerId: string;
  sheet: ReviewSheet;
  lines: readonly ReviewSheetLine[];
}) {
  const [day, setDay] = useState(sheet.targetDate);

  return (
    <section aria-label="纸单评分">
      <div className="field sheet-date">
        <label htmlFor="rating-date">实际复习日期（北京时间）</label>
        <input
          id="rating-date"
          type="date"
          value={day}
          required
          onChange={(e) => setDay(e.target.value)}
        />
      </div>
      <p className="list-note">
        按纸面日期、序号和描述核对原单。新版纸面省去单号，同日有多份时，可用 PDF
        文件名末尾的 8 位字符核对网页单号的前 8 位。
        点选一档即保存，纸上留白的项可以跳过。
      </p>
      {day ? (
        <RatingGroup
          key={`${day}/${lines[0]?.position}`}
          ownerId={ownerId}
          sheetId={sheet.id}
          day={day}
          lines={lines}
        />
      ) : (
        <p className="list-note">请选择实际复习日期。</p>
      )}
    </section>
  );
}
