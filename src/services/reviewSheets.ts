import { configuredApp } from "../utils/cloudbase";

export interface ReviewSheet {
  id: string;
  targetDate: string;
  createdAt: string;
}

export interface ReviewSheetLine {
  itemId: string;
  position: number;
  description: string;
}

const historyPageSize = 12;
const lineBatchSize = 200;

function parseSheet(row: unknown): ReviewSheet {
  if (
    !row ||
    typeof row !== "object" ||
    !("id" in row) ||
    typeof row.id !== "string" ||
    !("target_date" in row) ||
    typeof row.target_date !== "string" ||
    !("created_at" in row) ||
    typeof row.created_at !== "string"
  ) {
    throw new Error("复习单信息不完整，请重新读取。");
  }
  return { id: row.id, targetDate: row.target_date, createdAt: row.created_at };
}

export async function generateReviewSheet(
  ownerId: string,
  sheetId: string,
  targetDate: string,
): Promise<ReviewSheet | null> {
  const { data, error, status } = await configuredApp()
    .rdb()
    .rpc("generate_review_sheet", {
      p_owner_id: ownerId,
      p_sheet_id: sheetId,
      p_target_date: targetDate,
    });
  if (error) {
    const code = error.code?.replace(/^DATABASE_/, "");
    if (code === "42501")
      throw new Error("当前账号无法为这份档案生成复习单。", { cause: error });
    if (code === "23505")
      throw new Error("复习单号与该请求不符，请核对历史复习单。", {
        cause: error,
      });
    throw new Error("未能确认生成结果，请检查网络后重试。", { cause: error });
  }
  // 无到期项时数据库返回 JSON null。CloudBase Web SDK 3.4.7 将 HTTP 200 的 null 转成空对象。
  if (
    data === null ||
    (status === 200 &&
      data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      Object.keys(data).length === 0)
  )
    return null;
  const sheet = parseSheet(data);
  if (sheet.id !== sheetId || sheet.targetDate !== targetDate) {
    throw new Error("收到的复习单与本次请求不符，请重新读取。");
  }
  return sheet;
}

export async function listReviewSheets(
  ownerId: string,
  page: number,
): Promise<{ items: ReviewSheet[]; hasMore: boolean }> {
  if (!Number.isSafeInteger(page) || page < 0)
    throw new Error("复习单页码无效。");
  const start = page * historyPageSize;
  const { data, error } = await configuredApp()
    .rdb()
    .from("review_sheets")
    .select("id,target_date,created_at")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, start + historyPageSize);
  if (error || !Array.isArray(data))
    throw new Error("读取历史复习单失败，请重试。", { cause: error });
  return {
    items: data.slice(0, historyPageSize).map(parseSheet),
    hasMore: data.length > historyPageSize,
  };
}

export async function readReviewSheet(
  ownerId: string,
  sheetId: string,
): Promise<{ sheet: ReviewSheet; lines: ReviewSheetLine[] }> {
  const db = configuredApp().rdb();
  const header = await db
    .from("review_sheets")
    .select("id,target_date,created_at")
    .eq("owner_id", ownerId)
    .eq("id", sheetId)
    .limit(1);
  if (header.error || !Array.isArray(header.data)) {
    throw new Error("读取原单失败，请重试。", { cause: header.error });
  }
  if (!header.data.length)
    throw new Error("此复习单不存在，或当前账号无权查看。");
  const sheet = parseSheet(header.data[0]);
  const lines: ReviewSheetLine[] = [];
  // 以最后一个原题号为游标，直到空页。即使服务端采用较小的返回上限也能取全。
  for (;;) {
    const { data, error } = await db
      .from("review_sheet_items")
      .select("item_id,position,description_snapshot")
      .eq("owner_id", ownerId)
      .eq("sheet_id", sheet.id)
      .gt("position", lines.length)
      .order("position", { ascending: true })
      .limit(lineBatchSize);
    if (error || !Array.isArray(data))
      throw new Error("读取原单明细失败，请重试。", { cause: error });
    if (!data.length) return { sheet, lines };
    for (const row of data as unknown[]) {
      if (
        !row ||
        typeof row !== "object" ||
        !("item_id" in row) ||
        typeof row.item_id !== "string" ||
        !("position" in row) ||
        row.position !== lines.length + 1 ||
        !("description_snapshot" in row) ||
        typeof row.description_snapshot !== "string"
      ) {
        throw new Error("原单题号或内容不完整，请重新读取。");
      }
      lines.push({
        itemId: row.item_id,
        position: lines.length + 1,
        description: row.description_snapshot,
      });
    }
  }
}
