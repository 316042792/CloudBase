import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { generateReviewSheet } from "../services/reviewSheets";
import type { ReviewSheet } from "../services/reviewSheets";
import { SheetHistory, OriginalSheet } from "./SavedReviewSheets";
import type { JournalSelection } from "./Journal";

import { relativeReviewDate, useReviewDay } from "../utils/reviewDay";

type Choice = "today" | "tomorrow" | "custom";
type Notice = { date: string; error: boolean; message: string };

export default function ReviewSheets({
  ownerId,
  disabled,
  active,
  tomorrowRequest = 0,
  journalOpen,
  onJournalBack,
}: {
  ownerId: string;
  disabled: boolean;
  active: boolean;
  tomorrowRequest?: number;
  journalOpen: JournalSelection | null;
  onJournalBack: () => void;
}) {
  const [choice, setChoice] = useState<Choice>("today");
  const [customDate, setCustomDate] = useState("");
  const today = useReviewDay(active);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<ReviewSheet | null>(null);
  const opened = journalOpen?.sheet ?? selection;
  const [version, setVersion] = useState(0);
  const inFlight = useRef(false);
  const pending = useRef(new Map<string, string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const date =
    choice === "custom"
      ? customDate
      : relativeReviewDate(choice, Date.parse(today + "T00:00:00+08:00"));
  const visibleNotice = notice?.date === date ? notice : null;

  useEffect(() => {
    if (!tomorrowRequest) return;
    setSelection(null);
    setChoice("tomorrow");
    setNotice(null);
    heading.current?.focus();
  }, [tomorrowRequest]);

  function choose(next: Choice, value = "") {
    setChoice(next);
    if (next === "custom") setCustomDate(value);
    setNotice(null);
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || disabled) return;
    const target =
      choice === "custom" ? customDate : relativeReviewDate(choice);
    if (!target) return;
    inFlight.current = true;
    setBusy(true);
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
      <div hidden={Boolean(opened)}>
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
            active={active && !opened}
            disabled={disabled || busy}
            onOpen={setSelection}
          />
        </div>
      </div>
      {opened && (
        <OriginalSheet
          key={
            journalOpen
              ? `journal/${opened.id}/${journalOpen.sheet.reviewedOn}/${journalOpen.mode ?? "sheet"}`
              : opened.id
          }
          ownerId={ownerId}
          summary={opened}
          initialMode={journalOpen?.mode}
          initialReviewedOn={journalOpen?.sheet.reviewedOn}
          backLabel={journalOpen ? "返回手记" : undefined}
          onBack={() => {
            if (journalOpen) {
              onJournalBack();
              return;
            }
            setSelection(null);
            requestAnimationFrame(() => heading.current?.focus());
          }}
        />
      )}
    </>
  );
}
