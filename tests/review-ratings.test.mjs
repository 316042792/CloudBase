import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";
import { calculateReviewSchedule } from "../src/utils/reviewSchedule.ts";

// 仅替换 CloudBase 网络端，评分服务、回放引擎和回复格式校验走实际实现。
const endpoint =
  "data:text/javascript," +
  encodeURIComponent(`
  export let rpc;
  export function useRpc(next) { rpc = next; }
  export function configuredApp() { return { rdb: () => ({ rpc }) }; }
`);
const serviceUrl = new URL("../src/services/reviewRatings.ts", import.meta.url);
const hook = registerHooks({
  resolve(name, context, next) {
    if (context.parentURL === serviceUrl.href && name === "../utils/cloudbase")
      return { url: endpoint, shortCircuit: true };
    return next(name, context);
  },
});
const { useRpc } = await import(endpoint);
const { readSheetRatings, saveSheetRating, onRatingConfirmed } = await import(
  serviceUrl
);
hook.deregister();

const owner = "test-owner";
const sheet = "monday-sheet";
const item = "math-item";
const createdAt = "2026-11-29T13:00:00Z";
const mondayDate = "2026-11-30";
const monday = mondayDate + "T07:30:00+08:00";
const originalMonday = mondayDate + "T07:15:00.123456+08:00";
const tuesday = "2026-12-01T07:20:00+08:00";
const recordedAt = "2026-12-02T09:00:00Z";

beforeEach((t) => t.mock.method(Date, "now", () => Date.parse(recordedAt)));

test("写入途中返回首页，只有当前账号仍订阅的页面会在真实回执后刷新", async (t) => {
  const waiting = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const confirmed = [];
  const unsubscribe = onRatingConfirmed(owner, () => confirmed.push("原单"));
  t.after(onRatingConfirmed("other-owner", () => confirmed.push("其他档案")));
  useRpc(async (name) => {
    if (name === "get_rating_context") return context([], 0);
    entered.resolve();
    await waiting.promise;
    return reply("saved", event("monday", monday, 2));
  });
  const writing = saveSheetRating(owner, sheet, 1, 2, mondayDate, null);
  await entered.promise;
  unsubscribe();
  t.after(onRatingConfirmed(owner, (result) => confirmed.push(result)));
  assert.deepEqual(confirmed, []);
  waiting.resolve();
  await writing;
  assert.deepEqual(confirmed, [
    { ownerId: owner, sheetId: sheet, reviewedOn: mondayDate, created: true },
  ]);
});

function event(id, reviewedAt, rating, sheetId = sheet) {
  return {
    id,
    reviewedAt,
    reviewedOn: reviewedAt.slice(0, 10),
    recordedAt,
    rating,
    sheetId,
    itemId: item,
  };
}

function context(history, revision, linkedEventId = null) {
  return {
    data: { createdAt, revision, history, itemId: item, linkedEventId },
  };
}

function reply(status, event, dueOn = "2026-12-03") {
  return { data: { status, event, dueOn, revision: 4 } };
}

test("按原题号读取已录和空白，包括重单来源，拒绝漏行或错题的回执", async () => {
  const other = event("monday", monday, 2, "another-sheet");
  const entries = [
    { position: 31, itemId: item, event: other, dueOn: "2026-12-01" },
    { position: 32, itemId: "english", event: null, dueOn: "2026-11-30" },
  ];
  useRpc(async (name, args) => {
    assert.equal(name, "get_sheet_ratings");
    assert.deepEqual(args, {
      p_owner_id: owner,
      p_sheet_id: sheet,
      p_positions: [31, 32],
      p_reviewed_on: "2026-11-30",
    });
    return { data: { sheetId: sheet, entries } };
  });
  assert.deepEqual(
    await readSheetRatings(owner, sheet, "2026-11-30", [31, 32]),
    entries,
  );
  entries.pop();
  await assert.rejects(
    readSheetRatings(owner, sheet, "2026-11-30", [31, 32]),
    /未收到全部/,
  );
  entries[0] = { ...entries[0], itemId: "incorrect" };
  await assert.rejects(
    readSheetRatings(owner, sheet, "2026-11-30", [31, 32]),
    /评分记录不完整/,
  );
});

test("晚录时遇其他设备录入后续评分，重读完整历史后按实际时间回放", async () => {
  const earlier = event("monday", monday, 1);
  const later = event("tuesday", tuesday, 4, "tuesday-sheet");
  let writes = 0;
  useRpc(async (name, args) => {
    if (name === "get_rating_context")
      return context(writes ? [later] : [], writes);
    assert.equal(name, "save_sheet_rating");
    assert.equal(args.p_expected_revision, writes);
    assert.equal(args.p_expected_event_id, null);
    assert.equal(args.p_reviewed_at, monday);
    assert.deepEqual(
      args.p_schedule,
      calculateReviewSchedule(createdAt, writes ? [earlier, later] : [earlier]),
    );
    return writes++ === 0
      ? reply("stale", null)
      : reply("saved", earlier, args.p_schedule.dueOn);
  });
  const result = await saveSheetRating(owner, sheet, 31, 1, mondayDate, null);
  assert.equal(writes, 2);
  assert.equal(result.status, "saved");
  assert.equal(result.created, true);
  assert.deepEqual(result.row.event, earlier);
});

test("跨日补记的评分更正保留原时刻精度和后续记录，只替换指定评分", async () => {
  const old = event("monday", originalMonday, 3);
  const corrected = { ...old, rating: 2 };
  const later = event("tuesday", tuesday, 4, "tuesday-sheet");
  useRpc(async (name, args) => {
    if (name === "get_rating_context") return context([old, later], 2, old.id);
    assert.equal(args.p_reviewed_at, old.reviewedAt);
    assert.equal(args.p_expected_event_id, old.id);
    assert.equal(args.p_expected_rating, 3);
    assert.deepEqual(
      args.p_schedule,
      calculateReviewSchedule(createdAt, [corrected, later]),
    );
    return reply("saved", corrected, args.p_schedule.dueOn);
  });
  const saved = await saveSheetRating(owner, sheet, 31, 2, "2026-12-01", old);
  assert.equal(saved.created, false);
  assert.deepEqual(saved.row.event, corrected);
});

test("回执丢失后重试同一次勾选，已保存的同分结果直接复用", async () => {
  const saved = event("monday", monday, 2);
  let committed = false;
  useRpc(async (name, args) => {
    if (name === "get_rating_context")
      return context(
        committed ? [saved] : [],
        Number(committed),
        committed ? saved.id : null,
      );
    assert.equal(args.p_reviewed_at, monday);
    if (committed) {
      assert.equal(args.p_schedule, null);
      return reply("unchanged", saved);
    }
    assert.equal(args.p_schedule.reviewCount, 1);
    committed = true;
    throw new TypeError("network connection lost");
  });
  await assert.rejects(
    saveSheetRating(owner, sheet, 31, 2, mondayDate, null),
    /未能确认本题/,
  );
  const retry = await saveSheetRating(owner, sheet, 31, 2, mondayDate, null);
  assert.equal(retry.status, "saved");
  assert.equal(retry.created, false);
  assert.deepEqual(retry.row.event, saved);
});

test("同日重单与过期的更正均回显当前评分，只有显式更正才发出新排程", async () => {
  const other = event("monday", originalMonday, 3, "another-sheet");
  const desired = { ...other, rating: 4 };
  useRpc(async (name, args) => {
    if (name === "get_rating_context") return context([other], 2);
    if (args.p_expected_rating !== other.rating) {
      assert.equal(args.p_schedule, null);
      return reply("conflict", other);
    }
    assert.deepEqual(
      args.p_schedule,
      calculateReviewSchedule(createdAt, [desired]),
    );
    return reply("saved", desired);
  });
  for (const previous of [null, { ...other, rating: 1 }]) {
    const conflict = await saveSheetRating(
      owner,
      sheet,
      31,
      4,
      mondayDate,
      previous,
    );
    assert.equal(conflict.status, "conflict");
    assert.equal(conflict.created, false);
    assert.deepEqual(conflict.row.event, other);
  }
  const saved = await saveSheetRating(owner, sheet, 31, 4, mondayDate, other);
  assert.equal(saved.status, "saved");
  assert.deepEqual(saved.row.event, desired);
});

test("北京时间当天 00:01 即可录回，按当日 07:30 生成排程", async (t) => {
  t.mock.method(Date, "now", () => Date.parse(mondayDate + "T00:01:00+08:00"));
  const saved = event("monday", monday, 1);
  useRpc(async (name, args) => {
    if (name === "get_rating_context") return context([], 0);
    assert.equal(args.p_reviewed_at, monday);
    assert.deepEqual(
      args.p_schedule,
      calculateReviewSchedule(createdAt, [saved]),
    );
    return reply("saved", saved, args.p_schedule.dueOn);
  });
  const result = await saveSheetRating(owner, sheet, 1, 1, mondayDate, null);
  assert.equal(result.row.dueOn, "2026-12-01");
  await assert.rejects(
    saveSheetRating(owner, sheet, 1, 1, "2026-12-01", null),
    /今天或更早/,
  );
});
