import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  PDFDict,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import { mm, paginate, paper } from "../src/pdf/pageLayout.ts";
import { matrix, paginateMatrix } from "../src/pdf/matrixLayout.ts";
import {
  compact,
  paginateCompact,
  wrapCompact,
} from "../src/pdf/compactLayout.ts";
import { drawCompactPage } from "../src/pdf/compactPage.ts";

const width = 12;
const measure = (text) => Array.from(text).length;

test("速勾版每页容纳十个常规题，大题号有独立留白", () => {
  const items = Array.from({ length: 10001 }, (_, i) => ({
    position: i + 1,
    description: i % 2 ? "导数的链式法则公式" : "retain",
  }));
  const short = paginateMatrix(items.slice(0, 11), measure);
  assert.equal(short.copyOffset, 17);
  assert.deepEqual(
    short.pages.map((p) => p.length),
    [10, 1],
  );
  assert.deepEqual(short.ranges.at(-1), {
    position: 11,
    firstPage: 2,
    lastPage: 2,
  });
  for (const page of short.pages) {
    assert.equal(page[0].top, matrix.bodyTop);
    assert.ok(page.every((row) => row.height === 19.8 && row.rated));
  }
  assert.ok(paginateMatrix(items, measure).copyOffset > short.copyOffset);
});

test("速勾版完整题换页，超长题按原文续排，评分落在末段且不留单行", () => {
  const short = { description: "retain" };
  const text = Array.from({ length: 85 }, (_, i) => `段落${i + 1}`);
  const items = [
    ...Array.from({ length: 9 }, (_, i) => ({ position: i + 1, ...short })),
    { position: 10, description: "第一行\r\n第二行\n\n第四行" },
    { position: 11, description: text.join("\u2028") },
    { position: 12, ...short },
  ];
  const { pages, ranges } = paginateMatrix(items, measure);
  assert.deepEqual(ranges[9], { position: 10, firstPage: 2, lastPage: 2 });
  assert.deepEqual(pages[1][0].rows, ["第一行", "第二行", "", "第四行"]);
  const parts = pages.flat().filter((row) => row.position === 11);
  assert.ok(parts.length > 1);
  assert.deepEqual(
    parts.flatMap((p) => p.rows),
    text,
  );
  assert.equal(parts.filter((p) => p.rated).length, 1);
  assert.equal(parts.at(-1).rated, true);
  assert.ok(parts.every((p, i) => p.continued === i > 0 && p.rows.length >= 2));
  for (const page of pages) {
    assert.equal(page[0].top, matrix.bodyTop);
    assert.ok(page.every((p) => p.top + p.height <= matrix.bodyBottom + 1e-8));
  }
});

test("速勾版混排断行保留长词、标点及原文，缺字可定位到原题", () => {
  const fontMeasure = (s) =>
    Array.from(s).reduce(
      (total, c) => total + (/[a-z]/i.test(c) ? 6 : 12.1),
      0,
    );
  const description = "甲".repeat(17) + "，" + "乙".repeat(10);
  const word = "supercalifragilisticexpialidocious".repeat(3);
  const items = [
    { position: 1, description },
    { position: 2, description: word },
  ];
  const [first, second] = paginateMatrix(items, fontMeasure).pages[0];
  assert.ok(first.rows[0].endsWith("，"));
  assert.equal(first.rows.join(""), description);
  assert.ok(second.rows.length > 1);
  assert.equal(second.rows.join(""), word);
  const paragraph = ("甲".repeat(17) + "，").repeat(5);
  const [long] = paginateMatrix(
    [{ position: 1, description: paragraph }],
    fontMeasure,
  ).pages[0];
  assert.ok(
    long.rows.length >= 3 && long.rows.every((s) => !s.startsWith("，")),
  );
  assert.equal(long.rows.join(""), paragraph);
  const noHangingRoom = "甲".repeat(17) + "！！" + "乙".repeat(15);
  const [doubled] = paginateMatrix(
    [{ position: 1, description: noHangingRoom }],
    fontMeasure,
  ).pages[0];
  assert.ok(doubled.rows.every((s) => !s.startsWith("！")));
  assert.equal(doubled.rows.join(""), noHangingRoom);
  assert.throws(
    () =>
      paginateMatrix(items, (s) => {
        if (s.includes("s")) throw new Error("打印字体缺少字符");
        return fontMeasure(s);
      }),
    /第 2 题/,
  );
});

function glyphTable(bytes) {
  const offsets = new Map();
  for (let i = 0; i < bytes.readUInt16BE(4); i++) {
    const entry = 12 + i * 16;
    offsets.set(
      bytes.toString("ascii", entry, entry + 4),
      bytes.readUInt32BE(entry + 8),
    );
  }
  const count = bytes.readUInt16BE(offsets.get("maxp") + 4);
  const shortLoca = bytes.readUInt16BE(offsets.get("head") + 50) === 0;
  const loca = Array.from({ length: count + 1 }, (_, i) =>
    shortLoca
      ? bytes.readUInt16BE(offsets.get("loca") + i * 2) * 2
      : bytes.readUInt32BE(offsets.get("loca") + i * 4),
  );
  return {
    loca,
    glyph: (id) =>
      bytes.subarray(
        offsets.get("glyf") + loca[id],
        offsets.get("glyf") + loca[id + 1],
      ),
  };
}

test("实际嵌入 PDF 的中文、英文与数字轮廓和源字体逐字相同", async () => {
  const bytes = gunzipSync(
    readFileSync(
      new URL("../src/pdf/fonts/NotoSansSC-Regular-v1.ttf.gz", import.meta.url),
    ),
  );
  const source = glyphTable(bytes);
  assert.ok(
    source.loca.every((offset) => offset % 4 === 0),
    "短 loca 不能截掉字形首尾字节",
  );
  const face = fontkit.create(bytes);
  const doc = await PDFDocument.create();
  doc.registerFontkit({ create: () => face });
  const font = await doc.embedFont(bytes, { subset: true });
  const sample = "早读复习单导数的链式法则公式abandon1234忘记困难良好轻松";
  const encoded = Buffer.from(font.encodeText(sample).asBytes());
  doc.addPage().drawText(sample, { font });
  const printed = await PDFDocument.load(await doc.save());
  const descriptor = printed.context
    .enumerateIndirectObjects()
    .map(([, obj]) => obj)
    .find((obj) => obj instanceof PDFDict && obj.has(PDFName.of("FontFile2")));
  const stream = descriptor.lookup(PDFName.of("FontFile2"), PDFRawStream);
  const embedded = glyphTable(Buffer.from(decodePDFRawStream(stream).decode()));
  for (const [i, char] of Array.from(sample).entries()) {
    const expected = source.glyph(
      face.glyphForCodePoint(char.codePointAt(0)).id,
    );
    assert.ok(expected.length > 0);
    assert.deepEqual(
      embedded.glyph(encoded.readUInt16BE(i * 2)),
      expected,
      char,
    );
  }
});

test("可整题移到新页，极长描述仅在最后一页出现评分框", () => {
  const longRows = Array.from({ length: 90 }, (_, i) => `段落${i + 1}`);
  const lines = [
    ...Array.from({ length: 12 }, (_, i) => ({
      position: i + 1,
      description: "复习",
    })),
    { position: 13, description: longRows.join("\n") },
    { position: 14, description: "新的完整记忆项" },
  ];
  const { pages, ranges } = paginate(lines, width, measure);
  const range = ranges[12];
  assert.ok(range.firstPage < range.lastPage);
  const fragments = pages.flat().filter((block) => block.position === 13);
  assert.deepEqual(
    fragments.flatMap((block) => block.rows),
    longRows,
  );
  assert.equal(fragments.filter((part) => part.rated).length, 1);
  assert.equal(fragments.at(-1).rows.at(-1), longRows.at(-1));
  assert.ok(fragments.at(-1).rated);
  for (const blocks of pages) {
    assert.ok(blocks.length > 0);
    for (const block of blocks) {
      const bottom =
        block.top -
        block.rows.length * paper.leading -
        (block.rated ? paper.ratingHeight : 0);
      assert.ok(bottom >= paper.bodyBottom - 1e-8);
    }
  }
});

test("保留完整英文词、超长连续文本、段落与原题号", () => {
  const { pages, ranges } = paginate(
    [
      { position: 1, description: "甲乙丙丁戊己庚辛 retain" },
      { position: 2, description: "ABCDEFGHIJKLMNOPQRSTUVWXYZ\r\n\r\n中文" },
    ],
    width,
    measure,
  );
  assert.equal(pages[0][0].rows.at(-1), "retain");
  assert.deepEqual(pages[0][1].rows, [
    "ABCDEFGHIJKL",
    "MNOPQRSTUVWX",
    "YZ",
    "",
    "中文",
  ]);
  assert.deepEqual(ranges, [
    { position: 1, firstPage: 1, lastPage: 1 },
    { position: 2, firstPage: 1, lastPage: 1 },
  ]);
});

const speedQuestion =
  "在速度与时间的图像中，如何根据图线与时间轴所围的面积判断物体的位移？";

async function createPrintDocument() {
  const bytes = gunzipSync(
    readFileSync(
      new URL("../src/pdf/fonts/NotoSansSC-Regular-v1.ttf.gz", import.meta.url),
    ),
  );
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(bytes, { subset: true });
  return {
    doc,
    font,
    measureText: (value) => font.widthOfTextAtSize(value, compact.fontSize),
  };
}

test("紧凑版第 11 项按嵌入字体的实际正文栏宽换行，最后一个可放下的字留在本行", async () => {
  const { measureText } = await createPrintDocument();
  const items = Array.from({ length: 11 }, (_, index) => ({
    position: index + 1,
    description: index === 10 ? speedQuestion : "复习",
  }));
  const { pages, copyLeft, copyWidth } = paginateCompact(items, measureText);
  assert.equal(compact.fontSize, 13.5);
  assert.equal(copyLeft, 26);
  assert.ok(Math.abs(copyWidth - 107.1) < 1e-7);
  const row = pages[0].find((entry) => entry.position === 11);
  const limit = mm(copyWidth);
  assert.equal(row.rows.length, 2);
  assert.equal(row.rows.join(""), speedQuestion);
  const [first, second] = row.rows;
  assert.ok(measureText(first) <= limit);
  assert.ok(measureText(second) <= limit);
  assert.ok(measureText(first + Array.from(second)[0]) > limit, first);
  assert.equal(pages[0][0].height, 10.5);
  assert.ok(row.height > pages[0][0].height);
});

test("紧凑版保留手动分段、整词和中英文标点，只有超宽长词才拆开", async () => {
  const { measureText } = await createPrintDocument();
  const limit = measureText("甲乙丙丁");
  const wrap = (text) => wrapCompact(text, limit, measureText);
  assert.deepEqual(wrap("方法\r\n步骤\n\n结果\u2028单位\u2029图像"), [
    "方法",
    "步骤",
    "",
    "结果",
    "单位",
    "图像",
  ]);
  const mixed = wrap("甲乙丙 retain");
  assert.ok(mixed.length > 1 && mixed.some((row) => row.includes("retain")));
  for (const text of [
    "甲乙丙丁，戊己庚辛。",
    "甲乙丙（丁戊）己庚",
    "甲乙丙丁!!戊己",
    "甲乙丙(rank)丁戊",
  ]) {
    const rows = wrap(text);
    assert.equal(rows.join(""), text);
    assert.ok(
      rows.every((line) => measureText(line) <= limit + 1e-7),
      text,
    );
    assert.ok(
      rows.every(
        (line) => !/^[，。！）!)]/u.test(line) && !/[（(]$/u.test(line),
      ),
      text,
    );
  }
  const word = "pneumonoultramicroscopicsilicovolcanoconiosis";
  const rows = wrap(word);
  assert.ok(rows.length > 1);
  assert.equal(rows.join(""), word);
  for (const [index, line] of rows.entries()) {
    assert.ok(measureText(line) <= limit + 1e-7);
    if (index < rows.length - 1)
      assert.ok(measureText(line + rows[index + 1][0]) > limit - 1e-7);
  }
});

test("紧凑版长题原文跨页并留出页脚空间，只有末段实际绘制四个评分框", async (t) => {
  const { doc, font, measureText } = await createPrintDocument();
  const lines = Array.from(
    { length: 102 },
    (_, index) => `第 ${index + 1} 行实验记录`,
  );
  const { pages, ranges, copyLeft } = paginateCompact(
    [{ position: 1, description: lines.join("\n") }],
    measureText,
  );
  assert.ok(pages.length >= 3);
  assert.deepEqual(ranges, [
    { position: 1, firstPage: 1, lastPage: pages.length },
  ]);
  assert.deepEqual(
    pages.flatMap((rows) => rows.flatMap((row) => row.rows)),
    lines,
  );

  for (const [index, rows] of pages.entries()) {
    const number = index + 1;
    const page = doc.addPage([paper.width, paper.height]);
    const rectangles = t.mock.method(page, "drawRectangle");
    const rules = t.mock.method(page, "drawLine");
    const texts = t.mock.method(page, "drawText");
    drawCompactPage(
      page,
      font,
      { targetDate: "2026-12-07" },
      rows,
      copyLeft,
      1,
      number,
      pages.length,
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0].continued, index > 0);
    assert.equal(rows[0].rated, number === pages.length);
    assert.equal(rows[0].top, compact.bodyTop);
    const bottom = rows[0].top + rows[0].height;
    assert.ok(bottom <= 279 + 1e-7);
    const horizontalRules = rules.mock.calls
      .map(({ arguments: [rule] }) => rule)
      .filter(({ start, end }) => start.y === end.y);
    assert.ok(horizontalRules.length >= 3);
    for (const rule of horizontalRules) {
      assert.ok(Math.abs(rule.start.x - mm(12)) < 0.02);
      assert.ok(Math.abs(rule.end.x - (paper.width - mm(12))) < 0.02);
    }
    const footerRuleY = Math.min(
      ...horizontalRules.map(({ start }) => start.y),
    );
    assert.ok(Math.abs(footerRuleY - mm(297 - 283)) < 0.02);
    assert.ok(paper.height - mm(bottom) - footerRuleY >= mm(4) - 1e-7);
    const boxes = rectangles.mock.calls.map(({ arguments: [rect] }) => rect);
    assert.equal(boxes.length, number === pages.length ? 4 : 0);
    const lastLine = texts.mock.calls.find(
      ({ arguments: [value] }) => value === rows[0].rows.at(-1),
    ).arguments[1];
    for (const [i, rect] of boxes.entries()) {
      assert.ok(Math.abs(rect.width - rect.height) < 0.01);
      assert.ok(rect.x > mm(133) && rect.x + rect.width < paper.width - mm(12));
      assert.ok(rect.y <= lastLine.y && lastLine.y <= rect.y + rect.height);
      if (i) assert.ok(rect.x > boxes[i - 1].x + boxes[i - 1].width);
    }
    const strings = texts.mock.calls.map(({ arguments: [value] }) => value);
    assert.ok(strings.includes("早读复习单") && strings.includes("序号"));
    const footer = strings.find((s) =>
      s.includes(number % 2 ? "正面" : "背面"),
    );
    assert.match(
      footer,
      new RegExp(`第\\s*${number}\\s*/\\s*${pages.length}\\s*页`),
    );
    assert.ok(strings.every((s) => !/单号|样稿|试印|速勾版|每项勾选/u.test(s)));
  }
  const loaded = await PDFDocument.load(await doc.save());
  assert.equal(loaded.getPageCount(), pages.length);
  for (const page of loaded.getPages()) {
    assert.deepEqual(page.getSize(), {
      width: paper.width,
      height: paper.height,
    });
  }
});
