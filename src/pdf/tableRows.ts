import type { PageRange, PrintLine } from "./pageLayout.ts";

export interface TableRow {
  position: number;
  continued: boolean;
  rows: string[];
  top: number;
  height: number;
  rated: boolean;
}

interface RowDimensions {
  bodyTop: number;
  bodyBottom: number;
  minRow: number;
  leading: number;
  padding: number;
}

export function paginateTableRows(
  lines: readonly PrintLine[],
  wrap: (description: string) => string[],
  { bodyTop, bodyBottom, minRow, leading, padding }: RowDimensions,
) {
  const pages: TableRow[][] = [[]];
  const ranges: PageRange[] = [];
  const fullHeight = bodyBottom - bodyTop;
  const rowHeight = (count: number) =>
    Math.max(minRow, padding + count * leading);
  let top = bodyTop;

  function nextPage() {
    pages.push([]);
    top = bodyTop;
  }

  for (const [index, line] of lines.entries()) {
    if (line.position !== index + 1 || !line.description.trim()) {
      throw new Error("原单序号或内容不完整，请重新打开原单。");
    }
    let rows: string[];
    try {
      rows = wrap(line.description);
    } catch (error) {
      if (error instanceof Error)
        throw new Error(`第 ${line.position} 题：${error.message}`, {
          cause: error,
        });
      throw error;
    }
    const height = rowHeight(rows.length);
    if (height <= fullHeight && height > bodyBottom - top + 1e-8) nextPage();

    let firstPage = 0;
    let offset = 0;
    while (offset < rows.length) {
      const available = bodyBottom - top;
      const remaining = rows.length - offset;
      let count = remaining;
      if (rowHeight(remaining) > available + 1e-8) {
        // 跨页至少保留两行组成一段，最后两行随评分框一起落纸。
        count = Math.min(
          remaining - 2,
          Math.floor((available - padding + 1e-8) / leading),
        );
        if (count < 2 || available + 1e-8 < minRow) {
          nextPage();
          continue;
        }
      }
      const height = rowHeight(count);
      if (!firstPage) firstPage = pages.length;
      pages[pages.length - 1].push({
        position: line.position,
        continued: offset > 0,
        rows: rows.slice(offset, offset + count),
        top,
        height,
        rated: count === remaining,
      });
      offset += count;
      top += height;
      if (offset < rows.length) nextPage();
    }
    ranges.push({ position: line.position, firstPage, lastPage: pages.length });
  }
  return { pages, ranges };
}
