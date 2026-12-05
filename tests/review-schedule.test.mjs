import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { createEmptyCard, fsrs, FSRSVersion, Rating } from "ts-fsrs";
import { calculateReviewSchedule } from "../src/utils/reviewSchedule.ts";

const created = "2026-11-29T22:30:00+08:00";
const monday = "2026-11-30T07:15:00+08:00";
const tuesday = "2026-12-01T07:10:00+08:00";
const wednesday = "2026-12-02T07:05:00+08:00";

function review(reviewedAt, rating) {
  return { reviewedAt, rating };
}

// 使用锁定版本的官方默认模型逐次计算，独立核对应用回放的每个状态字段。
function nativeCard(history) {
  const engine = fsrs();
  let card = createEmptyCard(new Date(created));
  for (const event of history) {
    card = engine.next(card, new Date(event.reviewedAt), event.rating).card;
  }
  return JSON.parse(JSON.stringify(card));
}

test("首次上纸取北京时间录入次日，覆盖午夜、月底、闰日和年末", () => {
  for (const [instant, dueOn] of [
    ["2026-11-30T15:59:59.999Z", "2026-12-01"],
    ["2026-11-30T16:00:00.000Z", "2026-12-02"],
    ["2028-02-28T23:59:59+08:00", "2028-02-29"],
    ["2028-02-29T23:59:59+08:00", "2028-03-01"],
    ["2026-12-31T23:59:59+08:00", "2027-01-01"],
  ]) {
    assert.deepEqual(calculateReviewSchedule(instant, []), {
      fsrsState: null,
      fsrsDueAt: null,
      dueOn,
      reviewCount: 0,
    });
  }
});

test("四档与真实 FSRS-6 状态一致，短间隔保留原始时刻且次日上纸", () => {
  assert.equal(FSRSVersion, "v5.4.2 using FSRS-6.0");
  for (const [rating, rawDue, dueOn] of [
    [Rating.Again, "2026-11-29T23:16:00.000Z", "2026-12-01"],
    [Rating.Hard, "2026-11-29T23:21:00.000Z", "2026-12-01"],
    [Rating.Good, "2026-11-29T23:25:00.000Z", "2026-12-01"],
    [Rating.Easy, "2026-12-07T23:15:00.000Z", "2026-12-08"],
  ]) {
    const history = [review(monday, rating)];
    const schedule = calculateReviewSchedule(created, history);
    assert.equal(schedule.reviewCount, 1);
    assert.deepEqual(schedule.fsrsState, nativeCard(history));
    assert.equal(schedule.fsrsDueAt, rawDue);
    assert.equal(schedule.dueOn, dueOn);
  }
});

test("跨过北京时间午夜的分钟级间隔仍只顺延到下一天", () => {
  const schedule = calculateReviewSchedule(created, [
    review("2026-11-30T23:58:00+08:00", Rating.Good),
  ]);
  assert.equal(schedule.fsrsDueAt, "2026-11-30T16:08:00.000Z");
  assert.equal(schedule.dueOn, "2026-12-01");
});

test("周一忘记到周三才补记，周二已到期，实际录入时间不影响排程", () => {
  const first = review(monday, Rating.Again);
  const late = [{ ...first, recordedAt: wednesday }];
  const onTime = calculateReviewSchedule(created, [first]);
  assert.equal(onTime.dueOn, "2026-12-01");
  assert.deepEqual(calculateReviewSchedule(created, late), onTime);
});

test("周一深夜录入的两个单词周二均可上纸，给甲评分后乙仍待复习", () => {
  const mondayNight = "2026-11-30T23:59:00+08:00";
  const wordA = [];
  const wordB = [];
  const before = calculateReviewSchedule(mondayNight, wordB);
  assert.equal(before.dueOn, "2026-12-01");
  assert.deepEqual(calculateReviewSchedule(mondayNight, wordA), before);
  wordA.push(review(tuesday, Rating.Easy));
  assert.equal(calculateReviewSchedule(mondayNight, wordA).reviewCount, 1);
  assert.deepEqual(calculateReviewSchedule(mondayNight, wordB), before);
});

test("已有后续评分时补记或改分，按实际复习顺序重算并保留次数", () => {
  const first = review(monday, Rating.Hard);
  const remainder = [
    review(tuesday, Rating.Good),
    review(wednesday, Rating.Easy),
  ];
  const chronological = [first, ...remainder];
  const late = Object.freeze([remainder[1], first, remainder[0]]);
  const original = calculateReviewSchedule(created, [
    review(monday, Rating.Good),
    ...remainder,
  ]);
  const corrected = calculateReviewSchedule(created, late);
  assert.deepEqual(corrected.fsrsState, nativeCard(chronological));
  assert.deepEqual(corrected, calculateReviewSchedule(created, chronological));
  assert.deepEqual(corrected, calculateReviewSchedule(created, late));
  assert.equal(corrected.reviewCount, 3);
  assert.notDeepEqual(original.fsrsState, corrected.fsrsState);
});

test("成熟卡再次忘记后按实际复习的次日上纸", () => {
  const history = [
    review(monday, Rating.Easy),
    review("2026-12-09T07:00:00+08:00", Rating.Again),
  ];
  const schedule = calculateReviewSchedule(created, history);
  assert.deepEqual(schedule.fsrsState, nativeCard(history));
  assert.equal(schedule.reviewCount, 2);
  assert.equal(schedule.dueOn, "2026-12-10");
});

test("同一北京时间日期只接受一条明确评分，并拒绝缺少时区的时刻", () => {
  assert.throws(
    () =>
      calculateReviewSchedule(created, [
        review("2026-11-30T16:00:00Z", Rating.Hard),
        review("2026-12-01T15:59:59Z", Rating.Easy),
      ]),
    /同一早读日期/,
  );
  assert.throws(
    () => calculateReviewSchedule(created, [review(monday, 0)]),
    /评分/,
  );
  assert.throws(
    () => calculateReviewSchedule(created, [review("2026-12-01T07:00:00", 2)]),
    /时区/,
  );
});

test("不同主机时区和夏令时切换不影响原始算法状态和北京时间上纸日期", () => {
  const url = new URL("../src/utils/reviewSchedule.ts", import.meta.url).href;
  const source = `import { calculateReviewSchedule } from ${JSON.stringify(url)};
    console.log(JSON.stringify(calculateReviewSchedule("2026-10-30T15:01:00.000Z", [
      { reviewedAt: "2026-10-31T15:59:00.000Z", rating: 3 },
      { reviewedAt: "2026-10-31T16:03:00.000Z", rating: 2 },
      { reviewedAt: "2026-11-02T06:20:00.000Z", rating: 4 }
    ])));`;
  const results = ["Asia/Shanghai", "America/New_York", "Pacific/Auckland"].map(
    (TZ) =>
      execFileSync(process.execPath, ["--input-type=module", "-e", source], {
        env: { ...process.env, TZ },
        encoding: "utf8",
      }),
  );
  assert.equal(new Set(results).size, 1);
});
