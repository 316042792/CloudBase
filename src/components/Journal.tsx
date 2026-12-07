import { useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  Files,
  Plus,
  ReceiptText,
} from "lucide-react";
import type { ReactNode } from "react";
import { readJournal } from "../services/reviewReceipts";
import { onRatingConfirmed } from "../services/reviewRatings";
import type { JournalData, SheetReceipt } from "../services/reviewReceipts";
import { relativeReviewDate, useReviewDay } from "../utils/reviewDay";
import JournalInsights from "./JournalInsights";

export interface JournalSelection {
  sheet: SheetReceipt;
  mode?: "resume" | "review";
}

interface JournalProps {
  ownerId: string;
  onOpen: (selection: JournalSelection) => void;
  onPrepare: () => void;
  onAdd: () => void;
}

const weekday = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  weekday: "long",
});

function DateLeaf({ day }: { day: string }) {
  const [year, month, date] = day.split("-");
  return (
    <time className="journal-date" dateTime={day} aria-label={"今天 " + day}>
      <span className="journal-date-month">
        <span>{year}</span>
        <span>{Number(month)}月</span>
      </span>
      <strong>{date}</strong>
      <span>{weekday.format(Date.parse(day + "T12:00:00+08:00"))}</span>
    </time>
  );
}

function Action({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="journal-action" onClick={onClick}>
      {children}
      <ArrowRight size={18} aria-hidden="true" />
    </button>
  );
}

function SheetPicker({
  day,
  sheets,
  selected,
  onSelect,
}: {
  day: string;
  sheets: SheetReceipt[];
  selected: SheetReceipt;
  onSelect: (id: string) => void;
}) {
  if (sheets.length < 2) return null;
  return (
    <label className="journal-picker">
      <span>
        {day}有 {sheets.length} 份原单
      </span>
      <select
        aria-label={day + "原单"}
        value={selected.id}
        onChange={(event) => onSelect(event.target.value)}
      >
        {sheets.map((sheet) => (
          <option key={sheet.id} value={sheet.id}>
            {sheet.targetDate} · {sheet.total} 项 · {sheet.id.slice(0, 8)}
          </option>
        ))}
      </select>
    </label>
  );
}

function TodayReceipt({
  sheets,
  onOpen,
}: {
  sheets: SheetReceipt[];
  onOpen: JournalProps["onOpen"];
}) {
  const [selected, setSelected] = useState("");
  const sheet =
    sheets.find((s) => s.id === selected) ??
    sheets.find((s) => s.recorded > 0 && s.recorded < s.total) ??
    sheets.find((s) => s.recorded < s.total) ??
    sheets[0];
  const complete = sheet.recorded === sheet.total;
  return (
    <>
      <div className="journal-kicker">
        <ReceiptText size={16} aria-hidden="true" />
        今日复习单
      </div>
      <h2>
        {complete
          ? "今日回录已齐"
          : sheet.recorded
            ? "接着录回纸上的评分"
            : "回录今天的早读"}
      </h2>
      <div className="journal-progress">
        <span>
          已回录{" "}
          <b>
            {sheet.recorded} / {sheet.total}
          </b>{" "}
          项
        </span>
        <progress
          aria-label="全单回录进度"
          value={sheet.recorded}
          max={sheet.total}
        />
      </div>
      <SheetPicker
        day="今天"
        sheets={sheets}
        selected={sheet}
        onSelect={setSelected}
      />
      <Action
        onClick={() => onOpen({ sheet, mode: complete ? "review" : "resume" })}
      >
        {complete
          ? "查看早读回执"
          : sheet.recorded
            ? "继续回录"
            : "打开今日复习单"}
      </Action>
    </>
  );
}

function TomorrowSheet({
  sheets,
  day,
  onPrepare,
  onOpen,
}: {
  sheets: SheetReceipt[];
  day: string;
  onPrepare: JournalProps["onPrepare"];
  onOpen: JournalProps["onOpen"];
}) {
  const [selected, setSelected] = useState("");
  const sheet = sheets.find((s) => s.id === selected) ?? sheets[0];
  return (
    <>
      <div className="journal-kicker">
        <CalendarDays size={16} aria-hidden="true" />
        明早备单
      </div>
      <h2>{sheet ? "明早的复习单已备好" : "准备明早的复习单"}</h2>
      <p>
        <time dateTime={day}>{day}</time>
        {sheet ? ` · 共 ${sheet.total} 项` : " · 收入截至明早到期的记忆项"}
      </p>
      {sheet && (
        <SheetPicker
          day="明天"
          sheets={sheets}
          selected={sheet}
          onSelect={setSelected}
        />
      )}
      <Action onClick={() => (sheet ? onOpen({ sheet }) : onPrepare())}>
        {sheet ? "打开明早复习单" : "准备明早复习单"}
      </Action>
    </>
  );
}

function JournalEntries({
  data,
  today,
  tomorrow,
  onOpen,
  onAdd,
  onPrepare,
}: JournalProps & { data: JournalData; today: string; tomorrow: string }) {
  const hasTodayWork = data.today.some((sheet) => sheet.recorded < sheet.total);
  const starting =
    !data.hasItems && data.today.length === 0 && data.tomorrow.length === 0;
  const todayCard = data.today.length > 0 && (
    <TodayReceipt sheets={data.today} onOpen={onOpen} />
  );
  const tomorrowCard = (
    <TomorrowSheet
      sheets={data.tomorrow}
      day={tomorrow}
      onOpen={onOpen}
      onPrepare={onPrepare}
    />
  );
  const latest = data.recent;
  const showLatest =
    latest &&
    ![...data.today, ...data.tomorrow].some(
      (s) => s.id === latest.id && s.reviewedOn === latest.reviewedOn,
    );
  const secondary = hasTodayWork || starting ? tomorrowCard : todayCard;
  return (
    <>
      <section className="journal-cover" aria-label="手记摘要">
        <DateLeaf day={today} />
        <div className="journal-cover-content">
          {starting ? (
            <>
              <h2>从第一条记忆项开始</h2>
              <p>记下要回忆的内容，明天就能带去早读。</p>
              <Action onClick={onAdd}>录入第一条记忆项</Action>
            </>
          ) : hasTodayWork ? (
            todayCard
          ) : (
            tomorrowCard
          )}
        </div>
      </section>
      {(secondary || showLatest) && (
        <div className="journal-followups">
          {secondary && (
            <section className="journal-brief">{secondary}</section>
          )}
          {showLatest && (
            <section className="journal-brief">
              <div className="journal-kicker">
                <Check size={16} aria-hidden="true" />
                最近的回执
              </div>
              <h2>{latest.reviewedOn.slice(5).replace("-", " / ")} 早读</h2>
              <p>
                已回录 {latest.recorded} / {latest.total} 项
              </p>
              <Action
                onClick={() =>
                  onOpen({
                    sheet: latest,
                    mode: latest.firstPending === null ? "review" : "resume",
                  })
                }
              >
                {latest.firstPending === null ? "查看这份回执" : "继续这份回录"}
              </Action>
            </section>
          )}
        </div>
      )}
    </>
  );
}

type ReadState =
  | { day: string; data: JournalData }
  | { day: string; error: string };

export default function Journal(props: JournalProps) {
  const today = useReviewDay(true);
  const tomorrow = relativeReviewDate(
    "tomorrow",
    Date.parse(today + "T00:00:00+08:00"),
  );
  const [read, setRead] = useState<ReadState | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(
    () => onRatingConfirmed(props.ownerId, () => setVersion((v) => v + 1)),
    [props.ownerId],
  );
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "visible") setVersion((v) => v + 1);
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", visible);
    window.addEventListener("focus", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", visible);
      window.removeEventListener("focus", visible);
    };
  }, []);
  useEffect(() => {
    let current = true;
    readJournal(props.ownerId, today, tomorrow).then(
      (data) => {
        if (current) setRead({ day: today, data });
      },
      (cause: unknown) => {
        if (current)
          setRead({
            day: today,
            error:
              cause instanceof Error ? cause.message : "暂时无法读取早读手记。",
          });
      },
    );
    return () => {
      current = false;
    };
  }, [props.ownerId, today, tomorrow, version]);
  const state = read?.day === today ? read : null;
  return (
    <>
      <div className="journal-title">
        <h1 id="page-title">早读手记</h1>
        <button type="button" className="journal-entry" onClick={props.onAdd}>
          <Plus size={17} aria-hidden="true" />
          录入新内容
        </button>
      </div>
      {state && "data" in state ? (
        <JournalEntries
          {...props}
          data={state.data}
          today={today}
          tomorrow={tomorrow}
        />
      ) : (
        <section className="journal-cover">
          <DateLeaf day={today} />
          <div className="journal-cover-content">
            <div className="journal-kicker">
              <Files size={16} aria-hidden="true" />
              复习单
            </div>
            {state && "error" in state ? (
              <>
                <h2>暂时无法读取手记</h2>
                <p className="error-message" role="alert">
                  {state.error}
                </p>
                <Action
                  onClick={() => {
                    setRead(null);
                    setVersion((v) => v + 1);
                  }}
                >
                  重新读取
                </Action>
              </>
            ) : (
              <p role="status">正在读取复习单与回执…</p>
            )}
          </div>
        </section>
      )}
      <JournalInsights ownerId={props.ownerId} today={today} version={version} />
    </>
  );
}
