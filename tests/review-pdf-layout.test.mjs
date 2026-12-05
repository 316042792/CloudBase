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
import { paginate, paper } from "../src/pdf/pageLayout.ts";
import { matrix, paginateMatrix } from "../src/pdf/matrixLayout.ts";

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
