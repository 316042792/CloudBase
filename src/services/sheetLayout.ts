import { configuredApp } from "../utils/cloudbase";

export type SheetLayoutVersion = 1 | 2 | 3;

export interface SheetPageRange {
  position: number;
  firstPage: number;
  lastPage: number;
}

function isPageNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export async function getSheetLayout(
  ownerId: string,
  sheetId: string,
): Promise<{ version: SheetLayoutVersion; ranges: SheetPageRange[] | null }> {
  const { data, error }: { data: unknown; error: unknown } =
    await configuredApp().rdb().rpc("get_sheet_layout", {
      p_owner_id: ownerId,
      p_sheet_id: sheetId,
    });
  if (error) throw new Error("读取原单分页失败，请重试。", { cause: error });
  if (
    !data ||
    typeof data !== "object" ||
    !("version" in data) ||
    !isPageNumber(data.version)
  ) {
    throw new Error("无法读取这份复习单的版式，请重新打开原单。");
  }
  if (data.version !== 1 && data.version !== 2 && data.version !== 3) {
    throw new Error("这份原单使用了更新的打印版式，请刷新网页后重试。");
  }
  if (!("ranges" in data)) throw new Error("缺少原单的分页信息，请重新读取。");
  if (data.ranges === null) return { version: data.version, ranges: null };
  if (!Array.isArray(data.ranges) || data.ranges.length === 0) {
    throw new Error("原单分页格式异常，请重新读取。");
  }
  const ranges: SheetPageRange[] = [];
  let previousLast = 0;
  for (const row of data.ranges as unknown[]) {
    if (
      !row ||
      typeof row !== "object" ||
      !("position" in row) ||
      row.position !== ranges.length + 1 ||
      !("firstPage" in row) ||
      !isPageNumber(row.firstPage) ||
      !("lastPage" in row) ||
      !isPageNumber(row.lastPage) ||
      row.lastPage < row.firstPage ||
      row.firstPage < previousLast ||
      row.firstPage > previousLast + 1
    ) {
      throw new Error("原单的序号和页码不连续，请重新读取。");
    }
    ranges.push({
      position: ranges.length + 1,
      firstPage: row.firstPage,
      lastPage: row.lastPage,
    });
    previousLast = row.lastPage;
  }
  return { version: data.version, ranges };
}

export async function saveSheetLayout(
  ownerId: string,
  sheetId: string,
  version: SheetLayoutVersion,
  ranges: readonly SheetPageRange[],
): Promise<void> {
  const { data, error } = await configuredApp().rdb().rpc("save_sheet_layout", {
    p_owner_id: ownerId,
    p_sheet_id: sheetId,
    p_version: version,
    p_ranges: ranges,
  });
  if (error) {
    const code = error.code?.replace(/^DATABASE_/, "");
    if (code === "23505")
      throw new Error("原单版式或分页与本次计算不同，请重新读取原单。", {
        cause: error,
      });
    if (code === "42501")
      throw new Error("当前账号无权保存这份复习单的分页。", { cause: error });
    throw new Error("未能确认分页已保存，请检查网络后重试。", { cause: error });
  }
  if (
    !data ||
    data.sheetId !== sheetId ||
    data.version !== version ||
    data.itemCount !== ranges.length
  ) {
    throw new Error("未收到完整的原单分页回执，请重试。");
  }
}
