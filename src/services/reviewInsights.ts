import { configuredApp } from "../utils/cloudbase";
import type { ReviewGrade } from "./reviewRatings";

export interface ReviewMark {
  reviewedOn: string;
  rating: ReviewGrade;
}

export interface ReviewInsightEvent extends ReviewMark {
  id: string;
  itemId: string;
  description: string;
}

export interface ReviewInsights {
  weekStart: string;
  days: { reviewedOn: string; count: number }[];
  improvement: {
    itemId: string;
    description: string;
    previous: ReviewMark;
    current: ReviewMark;
  } | null;
}

export interface ReviewEventPage {
  entries: ReviewInsightEvent[];
  nextCursor: string | null;
}

const dayMs = 86_400_000;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const time = Date.parse(value + "T00:00:00Z");
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}

function mark(value: unknown): ReviewMark {
  if (!record(value) || !isDay(value.reviewedOn))
    throw new Error("实际复习日期无效，请重新读取。");
  const { rating, reviewedOn } = value;
  if (rating !== 1 && rating !== 2 && rating !== 3 && rating !== 4) {
    throw new Error("评分记录不完整，请重新读取。");
  }
  return { reviewedOn, rating };
}

function parseImprovement(value: unknown): ReviewInsights["improvement"] {
  if (value === null) return null;
  if (
    !record(value) ||
    typeof value.itemId !== "string" ||
    !uuid.test(value.itemId) ||
    typeof value.description !== "string" ||
    !value.description.trim()
  ) {
    throw new Error("进步记录不完整，请重新读取。");
  }
  const previous = mark(value.previous);
  const current = mark(value.current);
  if (
    previous.reviewedOn >= current.reviewedOn ||
    previous.rating !== 1 ||
    current.rating === 1
  )
    throw new Error("两次自评不符合进步记录，请重新读取。");
  return {
    itemId: value.itemId,
    description: value.description,
    previous,
    current,
  };
}

/** 邮戳覆盖指定周一至周日。进步卡取整个档案中最近一次符合条件的相邻自评。 */
export async function readReviewInsights(
  ownerId: string,
  weekStart: string,
): Promise<ReviewInsights> {
  if (!isDay(weekStart) || new Date(weekStart).getUTCDay() !== 1)
    throw new Error("请选择有效的周一日期。");
  const { data, error } = await configuredApp()
    .rdb()
    .rpc("get_review_insights", {
      p_owner_id: ownerId,
      p_week_start: weekStart,
    });
  if (error) throw new Error("未能读取早读记录，请重试。", { cause: error });
  if (
    !record(data) ||
    data.weekStart !== weekStart ||
    !Array.isArray(data.days) ||
    data.days.length !== 7
  )
    throw new Error("早读周历不完整，请重新读取。");
  const days = data.days.map((value: unknown, index: number) => {
    const reviewedOn = new Date(Date.parse(weekStart) + index * dayMs)
      .toISOString()
      .slice(0, 10);
    if (
      !record(value) ||
      value.reviewedOn !== reviewedOn ||
      typeof value.count !== "number" ||
      !Number.isSafeInteger(value.count) ||
      value.count < 0
    ) {
      throw new Error("早读周历与所选日期不符，请重新读取。");
    }
    return { reviewedOn, count: value.count };
  });
  return { weekStart, days, improvement: parseImprovement(data.improvement) };
}

function parsePage(data: unknown): ReviewEventPage {
  if (
    !record(data) ||
    !Array.isArray(data.entries) ||
    data.entries.length > 30 ||
    (data.nextCursor !== null &&
      (typeof data.nextCursor !== "string" || data.entries.length !== 30))
  )
    throw new Error("评分明细不完整，请重新读取。");
  const entries = data.entries.map((value: unknown) => {
    if (
      !record(value) ||
      typeof value.id !== "string" ||
      !uuid.test(value.id) ||
      typeof value.itemId !== "string" ||
      !uuid.test(value.itemId) ||
      typeof value.description !== "string" ||
      !value.description.trim()
    )
      throw new Error("评分条目不完整，请重新读取。");
    return {
      id: value.id,
      itemId: value.itemId,
      description: value.description,
      ...mark(value),
    };
  });
  return { entries, nextCursor: data.nextCursor };
}

/** 日明细按事件编号倒序翻页，同一评分在两张纸单中出现时只返回一次。 */
export async function readReviewDay(
  ownerId: string,
  reviewedOn: string,
  cursor?: string,
): Promise<ReviewEventPage> {
  if (!isDay(reviewedOn) || (cursor !== undefined && !uuid.test(cursor)))
    throw new Error("早读日期或分页位置无效。");
  const { data, error } = await configuredApp()
    .rdb()
    .rpc("get_review_day_entries", {
      p_owner_id: ownerId,
      p_reviewed_on: reviewedOn,
      p_before_id: cursor ?? null,
    });
  if (error) throw new Error("未能读取当天明细，请重试。", { cause: error });
  const page = parsePage(data);
  if (
    page.entries.some(
      (e, i, entries) =>
        e.reviewedOn !== reviewedOn ||
        (i === 0
          ? cursor !== undefined && e.id >= cursor
          : e.id >= entries[i - 1].id),
    ) ||
    (page.nextCursor !== null && page.nextCursor !== page.entries.at(-1)?.id)
  )
    throw new Error("当天明细与所选日期或分页位置不符，请重新读取。");
  return page;
}

/** 单项历史按实际复习日期倒序，每一天至多一条。 */
export async function readItemHistory(
  ownerId: string,
  itemId: string,
  cursor?: string,
): Promise<ReviewEventPage> {
  if (!uuid.test(itemId) || (cursor !== undefined && !isDay(cursor)))
    throw new Error("记忆项或分页位置无效。");
  const { data, error } = await configuredApp()
    .rdb()
    .rpc("get_review_item_history", {
      p_owner_id: ownerId,
      p_item_id: itemId,
      p_before_day: cursor ?? null,
    });
  if (error) throw new Error("未能读取单项历史，请重试。", { cause: error });
  const page = parsePage(data);
  if (
    page.entries.some(
      (e, i, entries) =>
        e.itemId !== itemId ||
        (i === 0
          ? cursor !== undefined && e.reviewedOn >= cursor
          : e.reviewedOn >= entries[i - 1].reviewedOn),
    ) ||
    (page.nextCursor !== null &&
      page.nextCursor !== page.entries.at(-1)?.reviewedOn)
  )
    throw new Error("单项历史与所选记忆项或分页位置不符，请重新读取。");
  return page;
}
