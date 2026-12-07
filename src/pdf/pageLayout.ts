// 版式 1 的尺寸统一用 PDF 点（1 英寸 = 72 点）。旧单重打时继续使用这个版式。
export const mm = (value: number) => (value * 72) / 25.4;
export const paper = {
  width: mm(210),
  height: mm(297),
  binding: mm(30),
  outside: mm(15),
  bodyTop: mm(297 - 40),
  bodyBottom: mm(23),
  fontSize: 12,
  leading: 18,
  ratingHeight: 18,
  itemGap: 10,
} as const;
export interface PrintLine {
  position: number;
  description: string;
}
export interface PageRange {
  position: number;
  firstPage: number;
  lastPage: number;
}
export interface PrintBlock {
  position: number;
  continued: boolean;
  rows: string[];
  top: number;
  rated: boolean;
}

// 英文单词和数字优先整段换行。特别长的连续文本才在字内拆分。
export function wrap(
  text: string,
  width: number,
  measure: (text: string) => number,
  hanging = 0,
) {
  const rows: string[] = [];
  const normalized = text
    .replace(/\r\n?|[\u2028\u2029]/gu, "\n")
    .replace(/\t/gu, "    ")
    .trimEnd();
  for (const paragraph of normalized.split("\n")) {
    let row = "";
    let used = 0;
    function add(piece: string, size: number) {
      if (row && used + size > width) {
        const closing =
          hanging > 0 &&
          /^[，。；：、！？）》」』】”’％….,;:!?)]$/u.test(piece);
        if (!closing || used + size > width + hanging) {
          // 无法悬挂时，将前一个字（含紧随的标点）一起移到新行，避免新行从标点开头。
          const tail = closing
            ? row.match(
                /[^，。；：、！？）》」』】”’％….,;:!?)][，。；：、！？）》」』】”’％….,;:!?)]*$/u,
              )?.[0]
            : undefined;
          if (
            tail &&
            tail.length < row.length &&
            measure(tail) + size <= width + hanging
          ) {
            rows.push(row.slice(0, -tail.length));
            row = tail;
            used = measure(tail);
          } else {
            rows.push(row);
            row = "";
            used = 0;
          }
        }
      }
      row += piece;
      used += size;
    }
    for (const [token] of paragraph.matchAll(
      /[\p{Script=Latin}\p{M}\p{N}]+(?:['’-][\p{Script=Latin}\p{M}\p{N}]+)*|[^\n]/gu,
    )) {
      const size = measure(token);
      if (size <= width) add(token, size);
      else for (const char of token) add(char, measure(char));
    }
    rows.push(row);
  }
  return rows;
}

export function paginate(
  lines: readonly PrintLine[],
  width: number,
  measure: (text: string) => number,
) {
  const pages: PrintBlock[][] = [[]];
  const ranges: PageRange[] = [];
  const fullHeight = paper.bodyTop - paper.bodyBottom;
  let available = fullHeight;

  function nextPage() {
    pages.push([]);
    available = fullHeight;
  }
  for (const [index, line] of lines.entries()) {
    if (line.position !== index + 1 || !line.description.trim()) {
      throw new Error("原单序号或内容不完整，请重新打开原单。");
    }
    let rows: string[];
    try {
      rows = wrap(line.description, width, measure);
    } catch (error) {
      if (error instanceof Error)
        throw new Error(`第 ${line.position} 题：${error.message}`, {
          cause: error,
        });
      throw error;
    }
    const height = rows.length * paper.leading + paper.ratingHeight;
    // 能整题放进新页的描述不拆开。较长的题可以跨页，最后一行必须留给评分栏。
    if (height <= fullHeight && height > available) nextPage();
    let offset = 0;
    let firstPage = 0;
    while (offset < rows.length) {
      const remaining = rows.length - offset;
      const rated = remaining * paper.leading + paper.ratingHeight <= available;
      const take = rated
        ? remaining
        : Math.min(remaining - 1, Math.floor(available / paper.leading));
      if (take < 1) {
        nextPage();
        continue;
      }
      if (firstPage === 0) firstPage = pages.length;
      pages[pages.length - 1].push({
        position: line.position,
        continued: offset > 0,
        rows: rows.slice(offset, offset + take),
        top: paper.bodyBottom + available,
        rated,
      });
      offset += take;
      available -= take * paper.leading;
      if (rated) available -= paper.ratingHeight + paper.itemGap;
      else nextPage();
    }
    ranges.push({ position: line.position, firstPage, lastPage: pages.length });
  }
  return { pages, ranges };
}
