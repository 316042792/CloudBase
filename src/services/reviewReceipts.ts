import { configuredApp } from "../utils/cloudbase";
import type { ReviewSheet } from "./reviewSheets";

export interface SheetReceipt extends ReviewSheet {
  reviewedOn: string;
  total: number;
  recorded: number;
  firstPending: number | null;
}

export interface JournalData {
  today: SheetReceipt[];
  tomorrow: SheetReceipt[];
  hasItems: boolean;
  recent: SheetReceipt | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseReceipt(value: unknown): SheetReceipt {
  if (!isRecord(value)) throw new Error("无法读取这份原单的早读回执。");
  const {
    id,
    targetDate,
    createdAt,
    reviewedOn,
    total,
    recorded,
    firstPending,
  } = value;
  if (
    typeof id !== "string" ||
    !id ||
    !isDay(targetDate) ||
    !isDay(reviewedOn) ||
    typeof createdAt !== "string" ||
    !Number.isFinite(Date.parse(createdAt)) ||
    !isCount(total) ||
    !isCount(recorded) ||
    recorded > total ||
    (firstPending !== null &&
      (!isCount(firstPending) || firstPending < 1 || firstPending > total)) ||
    (firstPending === null) !== (recorded === total)
  )
    throw new Error("原单回录进度不完整，请重新读取。");
  return {
    id,
    targetDate,
    createdAt,
    reviewedOn,
    total,
    recorded,
    firstPending,
  };
}

function receiptsOn(values: unknown, day: string): SheetReceipt[] {
  if (!Array.isArray(values)) throw new Error("当日复习单列表不完整，请重试。");
  const receipts = values.map(parseReceipt);
  if (
    receipts.some(
      (sheet) => sheet.targetDate !== day || sheet.reviewedOn !== day,
    )
  )
    throw new Error("收到的回执日期与当前页面不符，请重试。");
  return receipts;
}

export async function readSheetReceipt(
  ownerId: string,
  sheetId: string,
  reviewedOn: string,
): Promise<SheetReceipt> {
  if (!isDay(reviewedOn)) throw new Error("请选择实际早读日期。");
  const { data, error } = await configuredApp().rdb().rpc("get_sheet_receipt", {
    p_owner_id: ownerId,
    p_sheet_id: sheetId,
    p_reviewed_on: reviewedOn,
  });
  if (error) throw new Error("读取早读回执失败，请重试。", { cause: error });
  const sheet = parseReceipt(data);
  if (sheet.id !== sheetId || sheet.reviewedOn !== reviewedOn)
    throw new Error("收到的回执与当前原单或复习日期不符，请重试。");
  return sheet;
}

export async function readJournal(
  ownerId: string,
  today: string,
  tomorrow: string,
): Promise<JournalData> {
  const { data, error }: { data: unknown; error: unknown } =
    await configuredApp().rdb().rpc("get_review_journal", {
      p_owner_id: ownerId,
      p_today: today,
      p_tomorrow: tomorrow,
    });
  if (error) throw new Error("读取早读手记失败，请重试。", { cause: error });
  if (!isRecord(data) || typeof data.hasItems !== "boolean")
    throw new Error("早读手记数据不完整，请重新读取。");
  return {
    today: receiptsOn(data.today, today),
    tomorrow: receiptsOn(data.tomorrow, tomorrow),
    hasItems: data.hasItems,
    recent: data.recent === null ? null : parseReceipt(data.recent),
  };
}
