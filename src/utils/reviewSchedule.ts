import { createEmptyCard, default_w, fsrs, Rating } from "ts-fsrs";
import type { Card, FSRSParameters, Grade } from "ts-fsrs";

export interface ReviewEventInput {
  reviewedAt: string;
  rating: Grade;
}

type StoredCard = Omit<Card, "due" | "last_review"> & {
  due: string;
  last_review?: string;
};

export interface ReviewSchedule {
  fsrsState: StoredCard | null;
  fsrsDueAt: string | null;
  dueOn: string;
  reviewCount: number;
}

// default_w 是 package-lock 锁定的 ts-fsrs 5.4.2 所带的 FSRS-6 权重。
const parameters: FSRSParameters = {
  w: default_w,
  request_retention: 0.9,
  maximum_interval: 36500,
  enable_fuzz: false,
  enable_short_term: true,
  learning_steps: ["1m", "10m"],
  relearning_steps: ["10m"],
};

const beijingDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function readInstant(value: string): Date {
  const instant = new Date(value);
  if (
    !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ||
    !Number.isFinite(instant.getTime())
  ) {
    throw new RangeError("请使用带时区的完整日期时间");
  }
  return instant;
}

function followingDay(day: string): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** 以单项真实评分历史重算排程，录回时间和纸单日期均不参与计算。 */
export function calculateReviewSchedule(
  createdAt: string,
  history: readonly ReviewEventInput[],
): ReviewSchedule {
  const created = readInstant(createdAt);
  if (history.length === 0) {
    return {
      fsrsState: null,
      fsrsDueAt: null,
      dueOn: followingDay(beijingDate.format(created)),
      reviewCount: 0,
    };
  }

  const reviews = history.map(({ reviewedAt, rating }) => ({
    time: readInstant(reviewedAt),
    rating,
  }));
  reviews.sort((left, right) => left.time.getTime() - right.time.getTime());

  const scheduler = fsrs(parameters);
  let card = createEmptyCard(created);
  let reviewedOn = "";
  for (const { time, rating } of reviews) {
    const day = beijingDate.format(time);
    if (day === reviewedOn) {
      throw new RangeError("同一记忆项在同一早读日期只能有一个评分");
    }
    if (
      ![Rating.Again, Rating.Hard, Rating.Good, Rating.Easy].includes(rating)
    ) {
      throw new RangeError("评分必须是 1 到 4 的整数");
    }
    card = scheduler.next(card, time, rating).card;
    reviewedOn = day;
  }

  const dueDay = beijingDate.format(card.due);
  const again = reviews[reviews.length - 1].rating === Rating.Again;
  const due = card.due.toISOString();
  return {
    fsrsState: { ...card, due, last_review: card.last_review?.toISOString() },
    fsrsDueAt: due,
    dueOn: again || dueDay <= reviewedOn ? followingDay(reviewedOn) : dueDay,
    reviewCount: card.reps,
  };
}
