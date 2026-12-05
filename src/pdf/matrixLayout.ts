import { mm, wrap } from "./pageLayout.ts";
import type { PageRange, PrintLine } from "./pageLayout.ts";

// 版式 2 的几何尺寸以毫米表示，纵坐标从纸张顶端起算。字体字号和测宽使用 PDF 点。
export const matrix = {
  width: 165.4,
  frontLeft: 30.4,
  backLeft: 14.2,
  numberOffset: 4,
  scoreOffset: 93.9,
  headerTop: 48.5,
  bodyTop: 63,
  bodyBottom: 264,
  minRow: 19.8,
  leading: 5.4,
  padding: 6.5,
  fontSize: 12.1,
} as const;

export interface MatrixRow {
  position: number;
  continued: boolean;
  rows: string[];
  top: number;
  height: number;
  rated: boolean;
}

type Measure = (text: string) => number;
const fullHeight = matrix.bodyBottom - matrix.bodyTop;
const hanging = mm(4) - 0.15;
const rowHeight = (count: number) =>
  Math.max(matrix.minRow, matrix.padding + count * matrix.leading);

const words =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("zh-CN", { granularity: "word" })
    : undefined;

function wrapDescription(description: string, width: number, measure: Measure) {
  const paragraphs = description
    .replace(/\r\n?|[\u2028\u2029]/gu, "\n")
    .trimEnd()
    .split("\n");
  return paragraphs.flatMap((paragraph) => {
    const rows = wrap(paragraph, width, measure, hanging);
    if (rows.length !== 2) return rows;
    // 两行的短题优先在标点后断行，保留自然语义，同时检查两侧实际宽度。
    const joined = rows.join("");
    for (const match of joined.matchAll(/[，、。；：！？]/gu)) {
      const split = match.index + match[0].length;
      const first = joined.slice(0, split);
      const last = joined.slice(split);
      // 尾部标点可占用正文与评分栏之间的 4 mm，字身仍完整落在分隔线内。
      const fits =
        measure(first) <= width ||
        (measure(joined.slice(0, match.index)) <= width &&
          measure(first) <= width + hanging);
      if (
        last.trim() &&
        !/^[，。；：、！？）》」』】”’％….,;:!?)]/u.test(last) &&
        fits &&
        measure(last) <= width
      ) {
        return [first, last];
      }
    }
    // 中文末行孤字、孤标点向前借字；不拆开拉丁单词。
    if (Array.from(rows[1].trim()).length <= 2) {
      const chars = Array.from(rows[0]);
      const target = Math.floor(
        (chars.length + Array.from(rows[1]).length) / 2,
      );
      if (
        target > 0 &&
        /\p{Script=Han}/u.test(chars[target]) &&
        /\p{Script=Han}/u.test(chars[target - 1])
      ) {
        const midpoint = chars.slice(0, target).join("").length;
        let split = midpoint;
        if (words) {
          let distance = Infinity;
          for (const segment of words.segment(joined)) {
            const gap = Math.abs(segment.index - midpoint);
            if (segment.index > 0 && segment.isWordLike && gap < distance) {
              split = segment.index;
              distance = gap;
            }
          }
        }
        const first = joined.slice(0, split);
        const last = joined.slice(split);
        if (measure(first) <= width && measure(last) <= width)
          return [first, last];
      }
    }
    return rows;
  });
}

export function paginateMatrix(lines: readonly PrintLine[], measure: Measure) {
  // Helvetica-Bold 的十进制数字等宽，每字 556/1000 em。大题号与描述至少间隔 3 mm。
  const numberWidth =
    (Math.max(2, String(lines.length).length) * 11.3 * 0.556) / mm(1);
  const copyOffset = Math.max(17, matrix.numberOffset + numberWidth + 3);
  const width = mm(matrix.scoreOffset - 4 - copyOffset);
  const pages: MatrixRow[][] = [[]];
  const ranges: PageRange[] = [];
  let top: number = matrix.bodyTop;

  function nextPage() {
    pages.push([]);
    top = matrix.bodyTop;
  }

  for (const [index, line] of lines.entries()) {
    if (line.position !== index + 1 || !line.description.trim()) {
      throw new Error("原单题号或内容不完整，请重新打开原单。");
    }
    let rows: string[];
    try {
      rows = wrapDescription(line.description, width, measure);
    } catch (error) {
      if (error instanceof Error)
        throw new Error(`第 ${line.position} 题：${error.message}`, {
          cause: error,
        });
      throw error;
    }
    const height = rowHeight(rows.length);
    if (height <= fullHeight && height > matrix.bodyBottom - top + 1e-8)
      nextPage();

    let firstPage = 0;
    let offset = 0;
    while (offset < rows.length) {
      const available = matrix.bodyBottom - top;
      const remaining = rows.length - offset;
      let count = remaining;
      if (rowHeight(remaining) > available + 1e-8) {
        // 跨页至少保留两行组成一段，最后两行随评分框一起落纸。
        count = Math.min(
          remaining - 2,
          Math.floor((available - matrix.padding + 1e-8) / matrix.leading),
        );
        if (count < 2 || available + 1e-8 < matrix.minRow) {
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
  return { pages, ranges, copyOffset };
}
