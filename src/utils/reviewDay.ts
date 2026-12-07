import { useEffect, useState } from "react";

const dayMs = 86_400_000;
const beijingDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
});

export function relativeReviewDate(
  choice: "today" | "tomorrow",
  now = Date.now(),
) {
  return beijingDate.format(now + (choice === "tomorrow" ? dayMs : 0));
}

export function useReviewDay(active: boolean) {
  const [today, setToday] = useState(() => relativeReviewDate("today"));
  useEffect(() => {
    if (!active) return;
    const update = () => setToday(relativeReviewDate("today"));
    update();
    const midnight = Date.parse(today + "T00:00:00+08:00") + dayMs;
    const timer = window.setTimeout(
      update,
      Math.max(0, midnight - Date.now()) + 25,
    );
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [active, today]);
  return today;
}
