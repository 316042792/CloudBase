import { useEffect, useId, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { gradeNames } from "../services/reviewRatings";
import {
  readItemHistory,
  readReviewDay,
  readReviewInsights,
} from "../services/reviewInsights";
import type {
  ReviewEventPage,
  ReviewInsights,
} from "../services/reviewInsights";
import "./journal-insights.css";

const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
  day: "numeric",
});

// 输入已经是北京时间的日历日，用 UTC 只做日历运算，避免设备时区或夏令时偏移。
function shiftDay(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function mondayOf(day: string) {
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  return shiftDay(day, -((weekday + 6) % 7));
}

function calendarDate(day: string) {
  return dateFormat.format(new Date(day + "T00:00:00Z"));
}

function weekCaption(monday: string) {
  return dateFormat.formatRange(
    new Date(monday + "T00:00:00Z"),
    new Date(shiftDay(monday, 6) + "T00:00:00Z"),
  );
}

type ReadResult<T> = { key: string; data: T } | { key: string; error: string };

function ReadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="insight-error">
      <p className="error-message" role="alert">
        {message}
      </p>
      <button type="button" className="insight-link" onClick={retry}>
        重新读取
      </button>
    </div>
  );
}

interface EventListProps {
  ownerId: string;
  mode: "item" | "day";
  value: string;
  version: number;
}

function EventList({ ownerId, mode, value, version }: EventListProps) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [retry, setRetry] = useState(0);
  const [read, setRead] = useState<ReadResult<ReviewEventPage> | null>(null);
  const cursor = cursors.at(-1);
  const key = JSON.stringify([ownerId, mode, value, cursor]);
  const current = read?.key === key ? read : null;
  useEffect(() => {
    let live = true;
    const load = mode === "item" ? readItemHistory : readReviewDay;
    load(ownerId, value, cursor).then(
      (data) => {
        if (live) setRead({ key, data });
      },
      (cause: unknown) => {
        if (live)
          setRead({
            key,
            error:
              cause instanceof Error ? cause.message : "读取评分记录失败。",
          });
      },
    );
    return () => {
      live = false;
    };
  }, [ownerId, mode, value, cursor, key, version, retry]);

  if (!current)
    return (
      <p className="insight-note" role="status">
        正在读取评分记录…
      </p>
    );
  if ("error" in current)
    return (
      <ReadError
        message={current.error}
        retry={() => {
          setRead(null);
          setRetry((v) => v + 1);
        }}
      />
    );
  const { entries, nextCursor } = current.data;
  return (
    <>
      {entries.length === 0 && <p className="insight-note">暂无评分记录。</p>}
      <ul className="insight-event-list">
        {entries.map((entry) => (
          <li key={entry.id}>
            {mode === "item" ? (
              <time dateTime={entry.reviewedOn}>
                {calendarDate(entry.reviewedOn)}
              </time>
            ) : (
              <span className="insight-description">{entry.description}</span>
            )}
            <span className="insight-grade">{gradeNames[entry.rating]}</span>
          </li>
        ))}
      </ul>
      {(cursor || nextCursor) && (
        <nav
          className="insight-pages"
          aria-label={mode === "item" ? "单项历史翻页" : "当天明细翻页"}
        >
          <button
            type="button"
            className="insight-link"
            disabled={!cursor}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            上一页
          </button>
          <span>第 {cursors.length + 1} 页</span>
          <button
            type="button"
            className="insight-link"
            disabled={!nextCursor}
            onClick={() => {
              if (nextCursor) setCursors([...cursors, nextCursor]);
            }}
          >
            下一页
          </button>
        </nav>
      )}
    </>
  );
}

type Improvement = NonNullable<ReviewInsights["improvement"]>;

function RecalledItem({
  ownerId,
  improvement,
  version,
}: {
  ownerId: string;
  improvement: Improvement;
  version: number;
}) {
  const [open, setOpen] = useState(false);
  const historyId = useId();
  const headingId = useId();
  const { previous, current } = improvement;
  return (
    <section className="journal-recall" aria-labelledby={headingId}>
      <h2 id={headingId}>这次想起来了</h2>
      <p
        className={
          open
            ? "insight-subject insight-description"
            : "insight-subject insight-description insight-excerpt"
        }
      >
        {improvement.description}
      </p>
      <div className="recall-marks">
        <div>
          <time dateTime={previous.reviewedOn}>
            {calendarDate(previous.reviewedOn)}
          </time>
          <strong>{gradeNames[previous.rating]}</strong>
        </div>
        <ArrowRight size={20} aria-hidden="true" />
        <div>
          <time dateTime={current.reviewedOn}>
            {calendarDate(current.reviewedOn)}
          </time>
          <strong>{gradeNames[current.rating]}</strong>
        </div>
      </div>
      <button
        type="button"
        className="insight-link recall-toggle"
        aria-expanded={open}
        aria-controls={historyId}
        onClick={() => setOpen(!open)}
      >
        {open ? "收起这项的历史" : "查看这项的历史"}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div id={historyId} hidden={!open}>
        {open && (
          <EventList
            mode="item"
            value={improvement.itemId}
            ownerId={ownerId}
            version={version}
          />
        )}
      </div>
    </section>
  );
}

export default function JournalInsights({
  ownerId,
  today,
  version,
}: {
  ownerId: string;
  today: string;
  version: number;
}) {
  const thisWeek = mondayOf(today);
  const [browsedWeek, setBrowsedWeek] = useState<string | null>(null);
  const week = browsedWeek ?? thisWeek;
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [read, setRead] = useState<ReadResult<ReviewInsights> | null>(null);
  const [retry, setRetry] = useState(0);
  const headingId = useId();
  const detailId = useId();
  const key = ownerId + "/" + week;

  useEffect(() => {
    let live = true;
    readReviewInsights(ownerId, week).then(
      (data) => {
        if (live) setRead({ key, data });
      },
      (cause: unknown) => {
        if (live)
          setRead({
            key,
            error:
              cause instanceof Error ? cause.message : "暂时无法读取复习记录。",
          });
      },
    );
    return () => {
      live = false;
    };
  }, [ownerId, week, key, version, retry]);

  function showWeek(day: string) {
    setBrowsedWeek(day === thisWeek ? null : day);
    setOpenDay(null);
  }
  const state = read?.key === key ? read : null;
  const summary = state && "data" in state ? state.data : null;
  // 进步卡查询整个档案。翻周时保留同一档案已展示的卡片和展开状态。
  const improvement =
    read && read.key.startsWith(ownerId + "/") && "data" in read
      ? read.data.improvement
      : null;
  const selected = summary?.days.find(
    (d) => d.reviewedOn === openDay && d.count > 0,
  );
  return (
    <div className="journal-insights">
      {improvement && (
        <RecalledItem
          key={improvement.itemId}
          ownerId={ownerId}
          improvement={improvement}
          version={version}
        />
      )}
      <section className="journal-postmarks" aria-labelledby={headingId}>
        <h2 id={headingId}>一周早读邮戳</h2>
        <div className="stamp-week-bar">
          <p aria-live="polite">{weekCaption(week)}</p>
          <nav aria-label="邮戳周次">
            <button
              type="button"
              aria-label="上一周"
              title="上一周"
              onClick={() => showWeek(shiftDay(week, -7))}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            {week !== thisWeek && (
              <button
                type="button"
                className="back-to-week"
                onClick={() => showWeek(thisWeek)}
              >
                回到本周
              </button>
            )}
            <button
              type="button"
              aria-label="下一周"
              title="下一周"
              disabled={week >= thisWeek}
              onClick={() => showWeek(shiftDay(week, 7))}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </nav>
        </div>
        {summary ? (
          <>
            <ol className="stamp-week">
              {summary.days.map(({ reviewedOn, count }, index) => {
                const dayNumber = Number(reviewedOn.slice(-2));
                const label =
                  reviewedOn + " 周" + weekdays[index] + "，" + count + " 项";
                return (
                  <li key={reviewedOn}>
                    <span aria-hidden="true" className="stamp-weekday">
                      {weekdays[index]}
                    </span>
                    {count > 0 ? (
                      <button
                        type="button"
                        className="stamp-cell"
                        aria-label={label}
                        aria-current={today === reviewedOn ? "date" : undefined}
                        aria-expanded={selected?.reviewedOn === reviewedOn}
                        aria-controls={detailId}
                        onClick={() =>
                          setOpenDay(
                            selected?.reviewedOn === reviewedOn
                              ? null
                              : reviewedOn,
                          )
                        }
                      >
                        <span className="stamp-imprint" aria-hidden="true">
                          {dayNumber}
                        </span>
                      </button>
                    ) : (
                      <time
                        className="stamp-cell stamp-empty"
                        dateTime={reviewedOn}
                        aria-label={label}
                        aria-current={today === reviewedOn ? "date" : undefined}
                      >
                        {dayNumber}
                      </time>
                    )}
                  </li>
                );
              })}
            </ol>
            {!selected && (
              <p className="insight-note">
                {summary.days.some((d) => d.count > 0)
                  ? "点日期章查看当天的自评。"
                  : "这一周还没有早读记录。"}
              </p>
            )}
            <div id={detailId} hidden={!selected}>
              {selected && (
                <section
                  className="stamp-details"
                  aria-label={selected.reviewedOn + " 早读明细"}
                >
                  <h3>
                    <time dateTime={selected.reviewedOn}>
                      {calendarDate(selected.reviewedOn)}
                    </time>
                    <span>共 {selected.count} 项</span>
                  </h3>
                  <EventList
                    key={selected.reviewedOn}
                    mode="day"
                    value={selected.reviewedOn}
                    ownerId={ownerId}
                    version={version}
                  />
                </section>
              )}
            </div>
          </>
        ) : state && "error" in state ? (
          <ReadError
            message={state.error}
            retry={() => {
              setRead(null);
              setRetry((v) => v + 1);
            }}
          />
        ) : (
          <p className="insight-note" role="status">
            正在读取复习记录…
          </p>
        )}
      </section>
    </div>
  );
}
