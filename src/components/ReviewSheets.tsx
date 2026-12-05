import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { generateReviewSheet } from "../services/reviewSheets";
import type { ReviewSheet } from "../services/reviewSheets";
import { SheetHistory, OriginalSheet } from "./SavedReviewSheets";

const dayMs = 86400000;
const beijingDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
});
type Choice = "today" | "tomorrow" | "custom";
type Notice = { date: string; error: boolean; message: string };

function relativeDate(choice: "today" | "tomorrow", now = Date.now()) {
  return beijingDate.format(now + (choice === "tomorrow" ? dayMs : 0));
}

export default function ReviewSheets({
  ownerId,
  disabled,
  active,
}: {
  ownerId: string;
  disabled: boolean;
  active: boolean;
}) {
  const [choice, setChoice] = useState<Choice>("today");
  const [customDate, setCustomDate] = useState("");
  const [today, setToday] = useState(() => relativeDate("today"));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<ReviewSheet | null>(null);
  const [version, setVersion] = useState(0);
  const inFlight = useRef(false);
  const pending = useRef(new Map<string, string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const date =
    choice === "custom"
      ? customDate
      : relativeDate(choice, Date.parse(today + "T00:00:00+08:00"));
  const visibleNotice = notice?.date === date ? notice : null;

  useEffect(() => {
    if (!active) return;
    const updateDay = () => setToday(relativeDate("today"));
    updateDay();
    const untilMidnight =
      Date.parse(today + "T00:00:00+08:00") + dayMs - Date.now();
    const timer = window.setTimeout(updateDay, Math.max(0, untilMidnight) + 25);
    document.addEventListener("visibilitychange", updateDay);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", updateDay);
    };
  }, [active, today]);

  function choose(next: Choice, value = "") {
    setChoice(next);
    if (next === "custom") setCustomDate(value);
    setToday(relativeDate("today"));
    setNotice(null);
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || disabled) return;
    const target = choice === "custom" ? customDate : relativeDate(choice);
    if (!target) return;
    inFlight.current = true;
    setBusy(true);
    setToday(relativeDate("today"));
    setNotice(null);
    try {
      const id = pending.current.get(target) ?? crypto.randomUUID();
      // 回执不明时沿用同一单号，确认成功后再次生成才会分配新单号。
      pending.current.set(target, id);
      const sheet = await generateReviewSheet(ownerId, id, target);
      pending.current.delete(target);
      if (sheet) {
        setVersion((n) => n + 1);
        setSelection(sheet);
      } else {
        setNotice({
          date: target,
          error: false,
          message: "截至 " + target + " 没有待复习内容。",
        });
      }
    } catch (cause) {
      setNotice({
        date: target,
        error: true,
        message:
          cause instanceof Error
            ? cause.message
            : "暂时无法确认生成结果，请重试。",
      });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <div hidden={Boolean(selection)}>
        <div className="archive-content">
          <section aria-labelledby="generate-heading">
            <h2
              id="generate-heading"
              ref={heading}
              tabIndex={-1}
              className="section-title"
            >
              生成复习单
            </h2>
            <form onSubmit={generate} aria-busy={busy}>
              <fieldset disabled={disabled || busy}>
                <div className="field sheet-date">
                  <label htmlFor="sheet-target">复习日期</label>
                  <div className="sheet-shortcuts">
                    <button
                      type="button"
                      className="list-button"
                      aria-pressed={choice === "today"}
                      onClick={() => choose("today")}
                    >
                      今天
                    </button>
                    <button
                      type="button"
                      className="list-button"
                      aria-pressed={choice === "tomorrow"}
                      onClick={() => choose("tomorrow")}
                    >
                      明天
                    </button>
                  </div>
                  <input
                    type="date"
                    id="sheet-target"
                    required
                    value={date}
                    onChange={(event) => choose("custom", event.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="primary-button save-button"
                  disabled={!date}
                >
                  {busy
                    ? "正在生成…"
                    : visibleNotice?.error
                      ? "重试生成"
                      : "生成复习单"}
                </button>
              </fieldset>
              {visibleNotice && (
                <p
                  className={
                    "entry-feedback" +
                    (visibleNotice.error ? " error-message" : "")
                  }
                  role={visibleNotice.error ? "alert" : "status"}
                >
                  {visibleNotice.message}
                </p>
              )}
            </form>
          </section>
          <SheetHistory
            key={version}
            ownerId={ownerId}
            active={active && !selection}
            disabled={disabled || busy}
            onOpen={setSelection}
          />
        </div>
      </div>
      {selection && (
        <OriginalSheet
          key={selection.id}
          ownerId={ownerId}
          summary={selection}
          onBack={() => {
            setSelection(null);
            requestAnimationFrame(() => heading.current?.focus());
          }}
        />
      )}
    </>
  );
}
