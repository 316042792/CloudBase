import { configuredApp } from "../utils/cloudbase";

export interface ReviewItem {
  id: string;
  description: string;
  dueOn: string;
  createdAt: string;
}

const pageSize = 20;

export interface ReviewItemProgress extends ReviewItem {
  reviewCount: number;
}

function parseReviewItem(row: unknown): ReviewItem {
  if (
    !row ||
    typeof row !== "object" ||
    !("id" in row) ||
    typeof row.id !== "string" ||
    !("description" in row) ||
    typeof row.description !== "string" ||
    !("due_on" in row) ||
    typeof row.due_on !== "string" ||
    !("created_at" in row) ||
    typeof row.created_at !== "string"
  ) {
    throw new Error("记忆项数据不完整，请重试。");
  }
  return {
    id: row.id,
    description: row.description,
    dueOn: row.due_on,
    createdAt: row.created_at,
  };
}

export async function listReviewItems(
  ownerId: string,
  page: number,
): Promise<{ items: ReviewItemProgress[]; hasMore: boolean }> {
  if (!Number.isSafeInteger(page) || page < 0)
    throw new Error("记忆项页码无效。");
  const start = page * pageSize;
  const { data, error } = await configuredApp()
    .rdb()
    .from("review_items")
    .select("id,description,due_on,created_at,fsrs_state")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, start + pageSize);
  if (error)
    throw new Error("读取记忆项失败，请检查网络后重试。", { cause: error });
  if (!Array.isArray(data)) throw new Error("未收到完整的记忆项列表，请重试。");
  const rows = data.map((row: Record<string, unknown>) => {
    const state = row.fsrs_state;
    if (state === null) return { ...parseReviewItem(row), reviewCount: 0 };
    if (
      !state ||
      typeof state !== "object" ||
      !("reps" in state) ||
      typeof state.reps !== "number" ||
      !Number.isSafeInteger(state.reps) ||
      state.reps < 0
    ) {
      throw new Error("记忆项复习次数无效，请重试。");
    }
    return { ...parseReviewItem(row), reviewCount: state.reps };
  });
  return { items: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export async function saveReviewItems(
  ownerId: string,
  items: ReadonlyArray<{ id: string; description: string }>,
): Promise<ReviewItem[]> {
  if (!items.length || items.some((item) => !item.description.trim())) {
    throw new Error("每个记忆项都需要填写描述。");
  }
  const { data, error } = await configuredApp().rdb().rpc("save_review_items", {
    p_owner_id: ownerId,
    p_items: items,
  });
  if (error) {
    const sqlState = error.code?.replace(/^DATABASE_/, "");
    if (sqlState === "42501")
      throw new Error("当前账号无法向这份档案录入，请重新登录。", {
        cause: error,
      });
    if (sqlState === "23505")
      throw new Error("编号已与其他记忆项冲突，请刷新列表核对。", {
        cause: error,
      });
    throw new Error("未能确认保存结果，请检查网络后重试。", { cause: error });
  }
  if (!Array.isArray(data)) throw new Error("未收到完整的保存回执，请重试。");
  const saved = data.map(parseReviewItem);
  if (
    saved.length !== items.length ||
    saved.some(
      (row, index) =>
        row.id !== items[index].id.toLowerCase() ||
        row.description !== items[index].description,
    )
  ) {
    throw new Error("未能确认全部记忆项，请重试。");
  }
  return saved;
}
