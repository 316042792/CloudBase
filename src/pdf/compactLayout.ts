import { mm } from "./pageLayout.ts";
import type { PrintLine } from "./pageLayout.ts";
import { paginateTableRows } from "./tableRows.ts";

// 版式 3 的几何尺寸单位为毫米，纵坐标从 A4 纸顶起算。字号和测宽用 PDF 点。
export const compact = {
  left: 12,
  right: 198,
  titleBaseline: 19,
  headerTop: 23.6,
  bodyTop: 33.1,
  bodyBottom: 279,
  footerRule: 283,
  footerBaseline: 288,
  minRow: 10.5,
  leading: 5.65,
  fontSize: 13.5,
  numberSize: 11.5,
  box: 5.1,
  ratingCenters: [142.1, 158.4, 174.7, 191],
} as const;

type Measure = (text: string) => number;
const opening = /^[\p{Ps}\p{Pi}]$/u;
const closing = /^[\p{Pe}\p{Pf}，。．；：、！？％….,;:!?%]$/u;
const space = /^[ \u3000]+$/u;
const tokens =
  /[ \u3000]+|\p{N}+(?:[.,]\p{N}+)+(?:[Ee][+-]?\p{N}+)?|[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}\p{M}]*(?:['’-][\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}\p{M}]*)*|.\p{M}*/gu;

function wrapParagraph(text: string, width: number, measure: Measure) {
  const pieces: { value: string; width: number }[] = [];
  for (const [value] of text.trimEnd().matchAll(tokens)) {
    const size = measure(value);
    if (size <= width || space.test(value)) {
      pieces.push({ value, width: size });
    } else {
      // 整词比整栏还宽时才在字内断行，组合音标随其前面的字母一起移动。
      for (const [letter] of value.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
        const size = measure(letter);
        if (size > width) throw new Error("单个字形超出描述栏宽度。");
        pieces.push({ value: letter, width: size });
      }
    }
  }
  const lines: string[] = [];
  let start = 0;
  while (start < pieces.length) {
    let fit = start;
    let used = 0;
    while (fit < pieces.length && used + pieces[fit].width <= width) {
      used += pieces[fit].width;
      fit++;
    }
    let end = fit;
    // 从最满的一行往回寻找合法断点，行尾避开左括号，行首避开句号等标点。
    while (end > start && fit < pieces.length) {
      const last = space.test(pieces[end - 1].value) ? end - 2 : end - 1;
      const next = space.test(pieces[end].value) ? end + 1 : end;
      if (
        last >= start &&
        !opening.test(pieces[last].value) &&
        !closing.test(pieces[next]?.value ?? "")
      )
        break;
      end--;
    }
    // 单独的一长串标点可能完全没有合法断点，仍须在栏内排完原文。
    if (end === start) end = Math.max(start + 1, fit);
    const line = pieces
      .slice(start, end)
      .map((piece) => piece.value)
      .join("")
      .trimEnd();
    if (line) lines.push(line);
    start = end;
    if (start < pieces.length && space.test(pieces[start].value)) start++;
  }
  return lines.length ? lines : [""];
}

export function wrapCompact(text: string, width: number, measure: Measure) {
  return text
    .replace(/\r\n?|[\v\f\u0085\u2028\u2029]/gu, "\n")
    .replace(/\t/gu, "    ")
    .split("\n")
    .flatMap((paragraph) => wrapParagraph(paragraph, width, measure));
}

export function paginateCompact(lines: readonly PrintLine[], measure: Measure) {
  // Helvetica-Bold 的十进制数字均为 0.556 em，大序号后至少留出 2.5 mm。
  const digits = Math.max(2, String(lines.length).length);
  const numberWidth = (digits * compact.numberSize * 0.556) / mm(1);
  const copyLeft = compact.left + Math.max(14, 1 + numberWidth + 2.5);
  const copyWidth = compact.ratingCenters[0] - 9 - copyLeft;
  const layout = paginateTableRows(
    lines,
    (description) => wrapCompact(description, mm(copyWidth), measure),
    { ...compact, padding: compact.minRow - compact.leading },
  );
  return { ...layout, copyLeft, copyWidth };
}
