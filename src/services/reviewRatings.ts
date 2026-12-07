import { configuredApp } from "../utils/cloudbase";
import { calculateReviewSchedule } from "../utils/reviewSchedule.ts";

export type ReviewGrade = 1 | 2 | 3 | 4;
export const gradeNames = {
  1: "忘记",
  2: "困难",
  3: "良好",
  4: "轻松",
} as const;

export interface SavedRating {
  id: string;
  itemId: string;
  sheetId: string;
  rating: ReviewGrade;
  reviewedAt: string;
  reviewedOn: string;
  recordedAt: string;
}

export interface SheetRatingRow {
  position: number;
  itemId: string;
  event: SavedRating | null;
  dueOn: string;
}

interface RatingConfirmation {
  ownerId: string;
  sheetId: string;
  reviewedOn: string;
  created: boolean;
}

const confirmations = new EventTarget();

// 评分的网络回执可能在用户返回首页或打开另一份原单后才到达。
export function onRatingConfirmed(
  ownerId: string,
  notify: (result: RatingConfirmation) => void,
) {
  function receive(event: Event) {
    const { detail } = event as CustomEvent<RatingConfirmation>;
    if (detail.ownerId === ownerId) notify(detail);
  }
  confirmations.addEventListener("confirmed", receive);
  return () => confirmations.removeEventListener("confirmed", receive);
}

const beijingDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
});

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function grade(value: unknown): value is ReviewGrade {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

function day(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function instant(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function parseEvent(value: unknown, itemId: string): SavedRating {
  if (
    !record(value) ||
    typeof value.id !== "string" ||
    value.itemId !== itemId ||
    typeof value.sheetId !== "string" ||
    !grade(value.rating) ||
    !instant(value.reviewedAt) ||
    !day(value.reviewedOn) ||
    !instant(value.recordedAt) ||
    beijingDate.format(Date.parse(value.reviewedAt)) !== value.reviewedOn
  ) {
    throw new Error("评分记录不完整，请重新打开原单。");
  }
  return {
    id: value.id,
    itemId,
    sheetId: value.sheetId,
    rating: value.rating,
    reviewedAt: value.reviewedAt,
    reviewedOn: value.reviewedOn,
    recordedAt: value.recordedAt,
  };
}

async function ratingRpc(
  name: string,
  args: Record<string, unknown>,
  failure: string,
): Promise<unknown> {
  const { data, error } = await Promise.resolve(
    configuredApp().rdb().rpc(name, args),
  ).catch((cause: unknown) => {
    throw new Error(failure, { cause });
  });
  if (error) {
    const code = error.code?.replace(/^DATABASE_/, "");
    if (code === "42501")
      throw new Error("当前账号无权操作这份原单。", { cause: error });
    if (code === "22007" || code === "22008")
      throw new Error("请核对实际复习日期。", { cause: error });
    if (code === "22023" || code === "23514")
      throw new Error("评分或复习日期未通过校验，请核对后重试。", {
        cause: error,
      });
    throw new Error(failure, { cause: error });
  }
  return data;
}

export async function readSheetRatings(
  ownerId: string,
  sheetId: string,
  reviewedOn: string,
  positions: readonly number[],
): Promise<SheetRatingRow[]> {
  if (!day(reviewedOn)) throw new Error("请选择实际早读日期。");
  if (positions.length === 0) return [];
  const data = await ratingRpc(
    "get_sheet_ratings",
    {
      p_owner_id: ownerId,
      p_sheet_id: sheetId,
      p_reviewed_on: reviewedOn,
      p_positions: positions,
    },
    "读取原单评分失败，请检查网络后重试。",
  );
  if (!record(data) || data.sheetId !== sheetId || !Array.isArray(data.entries))
    throw new Error("此复习单不存在、无权查看，或评分数据不完整。");
  const requested = new Set(positions);
  const rows = data.entries.map((row: unknown) => {
    if (
      !record(row) ||
      typeof row.position !== "number" ||
      !requested.delete(row.position) ||
      typeof row.itemId !== "string" ||
      !day(row.dueOn)
    ) {
      throw new Error("收到的评分与原单序号不符，请重新打开原单。");
    }
    return {
      position: row.position,
      itemId: row.itemId,
      dueOn: row.dueOn,
      event: row.event === null ? null : parseEvent(row.event, row.itemId),
    };
  });
  if (requested.size) throw new Error("未收到全部所选序号的评分，请重试。");
  return rows;
}

async function readContext(ownerId: string, sheetId: string, position: number) {
  const data = await ratingRpc(
    "get_rating_context",
    {
      p_owner_id: ownerId,
      p_sheet_id: sheetId,
      p_position: position,
    },
    "未能读取本题评分历史，请重试。",
  );
  if (
    !record(data) ||
    typeof data.itemId !== "string" ||
    !instant(data.createdAt) ||
    typeof data.revision !== "number" ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 0 ||
    !Array.isArray(data.history) ||
    (data.linkedEventId !== null && typeof data.linkedEventId !== "string")
  ) {
    throw new Error("无法读取这道原题的评分历史，请重新打开原单。");
  }
  const itemId = data.itemId;
  const history = data.history.map((event: unknown) =>
    parseEvent(event, itemId),
  );
  const linked = history.find((event) => event.id === data.linkedEventId);
  if (data.linkedEventId !== null && !linked)
    throw new Error("原单关联的评分缺失，请重新读取。");
  return {
    itemId,
    createdAt: data.createdAt,
    revision: data.revision,
    history,
    linked,
  };
}

export async function saveSheetRating(
  ownerId: string,
  sheetId: string,
  position: number,
  rating: ReviewGrade,
  reviewedOn: string,
  previous: SavedRating | null,
): Promise<{
  status: "saved" | "conflict";
  created: boolean;
  row: SheetRatingRow;
}> {
  // 新评分按所选日期的北京时间 07:30 回放，更正保留旧记录的原始时刻。
  const actualDay = previous?.reviewedOn ?? reviewedOn;
  const actual = previous?.reviewedAt ?? `${actualDay}T07:30:00+08:00`;
  if (
    !grade(rating) ||
    !day(actualDay) ||
    !instant(actual) ||
    beijingDate.format(Date.parse(actual)) !== actualDay
  )
    throw new Error("请选择四档评分和有效的复习日期。");
  if (!previous && actualDay > beijingDate.format(Date.now()))
    throw new Error("请选择今天或更早的复习日期。");
  for (let attempt = 0; attempt < 3; attempt++) {
    const context = await readContext(ownerId, sheetId, position);
    const { history, linked, itemId, revision, createdAt } = context;
    if (previous !== null && previous.itemId !== itemId)
      throw new Error("更正的评分与这道原题不符，请重新打开原单。");
    const existing =
      linked ?? history.find((event) => event.reviewedOn === actualDay);
    let schedule = null;
    if (!existing && !previous) {
      schedule = calculateReviewSchedule(createdAt, [
        ...history,
        { reviewedAt: actual, rating },
      ]);
    } else if (
      existing &&
      previous?.id === existing.id &&
      previous.rating === existing.rating &&
      existing.rating !== rating
    ) {
      schedule = calculateReviewSchedule(
        createdAt,
        history.map((event) =>
          event.id === existing.id ? { ...event, rating } : event,
        ),
      );
    }
    // 即便预读到同分，也由事务确认原单关联并返回最新结果。
    const reply = await ratingRpc(
      "save_sheet_rating",
      {
        p_owner_id: ownerId,
        p_sheet_id: sheetId,
        p_position: position,
        p_rating: rating,
        p_reviewed_at: actual,
        p_expected_revision: revision,
        p_expected_event_id: previous?.id ?? null,
        p_expected_rating: previous?.rating ?? null,
        p_schedule: schedule,
      },
      "未能确认本题保存结果，请重试同一次评分。",
    );
    if (!record(reply)) throw new Error("未收到本题保存回执，请重试。");
    if (reply.status === "stale") continue;
    if (
      (reply.status !== "saved" &&
        reply.status !== "unchanged" &&
        reply.status !== "conflict") ||
      !day(reply.dueOn)
    )
      throw new Error("本题评分回执不完整，请重新读取。");
    const event = parseEvent(reply.event, itemId);
    if (
      reply.status !== "conflict" &&
      (event.rating !== rating ||
        (previous ? event.id !== previous.id : event.reviewedOn !== actualDay))
    ) {
      throw new Error("本题的保存结果与提交不符，请重新读取。");
    }
    const created = reply.status === "saved" && previous === null && !existing;
    confirmations.dispatchEvent(
      new CustomEvent<RatingConfirmation>("confirmed", {
        detail: { ownerId, sheetId, reviewedOn: event.reviewedOn, created },
      }),
    );
    return {
      status: reply.status === "conflict" ? "conflict" : "saved",
      created,
      row: { itemId, position, event, dueOn: reply.dueOn },
    };
  }
  throw new Error("本题的历史刚刚更新，请重新读取后重试。");
}
