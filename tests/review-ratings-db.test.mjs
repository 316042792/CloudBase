import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { calculateReviewSchedule } from "../src/utils/reviewSchedule.ts";

const owner = "test-owner";
const created = "2020-01-01T06:30:00+08:00";
const thursday = "2020-01-02T07:30:00+08:00";
const friday = "2020-01-03T07:30:00+08:00";
const legacyTime = "2020-01-03T07:09:12.123456+08:00";
const sameDayLater = "2020-01-02T08:00:00+08:00";
const day = "2020-01-02";

test("纸单评分数据库事务和原单回读", async (t) => {
  const db = await PGlite.create();
  t.after(() => db.close());
  const value = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const rpc = (name, args) => value(
    `select public.${name}(${args.map((_, i) => "$" + (i + 1)).join(",")})`, args,
  );
  const login = async (id) => {
    await db.exec("set role authenticated");
    await value("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  };
  await db.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')
    $$;
  `);
  const dir = new URL("../cloudbase/migrations/", import.meta.url);
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  const step = names.indexOf("20261205094259_record_sheet_ratings.sql");
  assert.ok(step >= 0);
  for (const name of names.slice(0, step)) await db.exec(await readFile(new URL(name, dir), "utf8"));

  const item = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  const [sheet, duplicate, earlier, later] = Array.from({ length: 4 }, () => randomUUID());
  await db.exec("insert into public.review_profiles values ('test-owner','test'),('family-owner','family')");
  await db.query(`
    insert into public.review_items(id, owner_id, description, created_at, due_on)
    values ($1,$3,'导数的链式法则公式',$4,$5), ($2,$3,'retain',$4,$5)
  `, [item, other, owner, created, day]);
  await login(owner);
  for (const id of [sheet, duplicate, earlier, later]) {
    assert.equal((await rpc("generate_review_sheet", [owner, id, day])).id, id);
  }
  await db.exec("reset role");
  // 兼容升级前已有的原单记录；另外一个记忆项保持独立。
  await db.query(`
    insert into public.review_events(owner_id,sheet_id,item_id,rating,reviewed_at)
    values ($1,$2,$3,3,$4)
  `, [owner, later, other, legacyTime]);
  for (const name of names.slice(step)) await db.exec(await readFile(new URL(name, dir), "utf8"));
  await login(owner);
  const rows = async (id, date = day) =>
    (await rpc("get_sheet_ratings", [owner, id, date, [1, 2]])).entries;
  const context = (id) => rpc("get_rating_context", [owner, id, 1]);
  const save = (id, at, rating, rev, history, edit = null) => {
    const schedule = history && calculateReviewSchedule(created, history);
    return rpc("save_sheet_rating", [owner, id, 1, at, rating, rev, edit?.id ?? null,
      edit?.rating ?? null, schedule && JSON.stringify(schedule)]);
  };
  const ev = (reviewedAt, rating) => ({ reviewedAt, rating });
  let initial;
  let afterFriday;
  await t.test("读取指定原题号，迁移关联已有评分，空白保持待录", async () => {
    assert.equal((await rows(sheet))[0].event, null);
    assert.equal((await rows(later))[1].event.rating, 3);
    assert.deepEqual((await rpc("get_sheet_ratings", [owner, sheet, day, []])).entries, []);
    assert.deepEqual((await rpc("get_sheet_ratings", [owner, sheet, day, [9, 2]])).entries
      .map((row) => row.position), [2]);
    assert.deepEqual((await context(sheet)).history, []);
  });
  await t.test("晚录和跨单同日重复提交，保留评分、实际时间和首次录入时间", async () => {
    initial = await save(sheet, thursday, 1, 0, [ev(thursday, 1)]);
    assert.equal(initial.status, "saved");
    assert.equal(initial.dueOn, "2020-01-03");
    assert.equal(initial.revision, 1);
    assert.equal(Date.parse(initial.event.reviewedAt), Date.parse(thursday));
    assert.ok(Date.parse(initial.event.recordedAt) > Date.parse(friday));
    assert.equal((await rows(duplicate))[0].event.id, initial.event.id);
    assert.equal((await rows(duplicate, "2020-01-01"))[0].event, null);
    const conflict = await save(duplicate, sameDayLater, 4, 0, null);
    assert.equal(conflict.status, "conflict");
    assert.deepEqual(conflict.event, initial.event);
    const retry = await save(duplicate, sameDayLater, 1, 0, null);
    assert.equal(retry.status, "unchanged");
    assert.equal(retry.revision, 1);
    assert.deepEqual(retry.event, initial.event);
    assert.equal((await rows(duplicate, "2020-01-01"))[0].event.id, initial.event.id);
    assert.equal((await context(duplicate)).linkedEventId, initial.event.id);
    assert.equal((await save(duplicate, friday, 1, 1, null)).status, "conflict");
  });
  await t.test("重新生成当日原单跳过已评项，忘记项在次日早读再次出现", async () => {
    const sameDay = randomUUID();
    const nextDay = randomUUID();
    await rpc("generate_review_sheet", [owner, sameDay, day]);
    await rpc("generate_review_sheet", [owner, nextDay, "2020-01-03"]);
    const items = async (id) => (await db.query(
      "select item_id from review_sheet_items where sheet_id=$1 order by item_id", [id],
    )).rows.map((line) => line.item_id);
    assert.deepEqual(await items(sameDay), [other]);
    assert.deepEqual(await items(nextDay), [item, other]);
    assert.equal((await context(sheet)).history.length, 1);
  });
  await t.test("其他设备先写入时返回版本冲突，补早期评分后按真实时间重放", async () => {
    const stale = await save(later, friday, 3, 0, [ev(friday, 3)]);
    assert.equal(stale.status, "stale");
    assert.equal(stale.event, null);
    afterFriday = await save(later, friday, 3, 1, [ev(thursday, 1), ev(friday, 3)]);
    assert.equal(afterFriday.revision, 2);
    const before = "2020-01-01T07:30:00+08:00";
    const backfill = await save(earlier, before, 2, 2, [ev(before, 2), ev(thursday, 1), ev(friday, 3)]);
    assert.equal(backfill.status, "saved");
    assert.equal(backfill.revision, 3);
    const history = (await context(duplicate)).history;
    assert.deepEqual(history.map((event) => event.rating), [2, 1, 3]);
    assert.deepEqual(history[2], afterFriday.event);
  });
  await t.test("改早期评分保留后续记录、总次数、首次录入时间及 FSRS 完整状态", async () => {
    const current = await context(duplicate);
    const expected = current.history.map((entry) => ev(entry.reviewedAt,
      entry.id === initial.event.id ? 4 : entry.rating));
    const first = await save(duplicate, initial.event.reviewedAt, 4, current.revision, expected, initial.event);
    assert.equal(first.status, "saved");
    assert.equal(first.revision, 4);
    assert.deepEqual(first.event, { ...initial.event, rating: 4 });
    const retry = await save(duplicate, initial.event.reviewedAt, 4, current.revision, null, initial.event);
    assert.equal(retry.status, "unchanged");
    const conflict = await save(sheet, thursday, 2, current.revision, null, initial.event);
    assert.equal(conflict.status, "conflict");
    assert.equal(conflict.event.rating, 4);
    const next = await context(sheet);
    assert.equal(next.history.length, 3);
    assert.deepEqual(next.history[2], afterFriday.event);
    assert.equal(next.history[1].recordedAt, initial.event.recordedAt);
    const schedule = calculateReviewSchedule(created, expected);
    assert.deepEqual(await value("select fsrs_state from review_items where id=$1", [item]), schedule.fsrsState);
    assert.equal(next.dueOn, schedule.dueOn);
    assert.equal(await value("select revision from review_items where id=$1", [other]), 0);
  });
  await t.test("更正按分钟录入的旧评分保留原始微秒、首次录入时间和次数", async () => {
    const old = (await rows(later))[1].event;
    assert.match(old.reviewedAt, /\.123456/);
    const unchanged = await rpc("save_sheet_rating",
      [owner, later, 2, legacyTime, 3, 0, null, null, null]);
    assert.equal(unchanged.status, "unchanged");
    assert.deepEqual(unchanged.event, old);
    const schedule = calculateReviewSchedule(created, [ev(old.reviewedAt, 4)]);
    const changed = await rpc("save_sheet_rating", [owner, later, 2, old.reviewedAt, 4, 0,
      old.id, old.rating, JSON.stringify(schedule)]);
    assert.equal(changed.status, "saved");
    assert.deepEqual(changed.event, { ...old, rating: 4 });
    assert.deepEqual(await value("select fsrs_state from review_items where id=$1", [other]), schedule.fsrsState);
  });
  await t.test("北京时间凌晨可按当天 07:30 评分，数据库会话时区不影响上纸日期", async (t) => {
    const clock = Date.parse("2026-12-07T00:01:00+08:00");
    t.mock.method(Date, "now", () => clock);
    await db.exec("set timezone to 'America/Los_Angeles'");
    t.after(() => db.exec("reset timezone"));
    assert.equal((await value("select now()")).getTime(), clock);
    const morningSheet = randomUUID();
    await rpc("generate_review_sheet", [owner, morningSheet, "2026-12-07"]);
    const pos = await value("select position from review_sheet_items where sheet_id=$1 and item_id=$2", [morningSheet, item]);
    const previous = await rpc("get_rating_context", [owner, morningSheet, pos]);
    const record = (at) => {
      const schedule = calculateReviewSchedule(created, [...previous.history, ev(at, 1)]);
      return rpc("save_sheet_rating", [owner, morningSheet, pos, at, 1, previous.revision,
        null, null, JSON.stringify(schedule)]);
    };
    await assert.rejects(() => record("2026-12-07T07:15:00+08:00"), (e) => e.code === "22023");
    await assert.rejects(() => record("2026-12-08T07:30:00+08:00"), (e) => e.code === "22023");
    assert.deepEqual(await rpc("get_rating_context", [owner, morningSheet, pos]), previous);
    const saved = await record("2026-12-06T23:30:00Z");
    assert.equal(saved.status, "saved");
    assert.equal(saved.dueOn, "2026-12-08");
    assert.equal(saved.event.reviewedOn, "2026-12-07");
    assert.equal(Date.parse(saved.event.reviewedAt), Date.parse("2026-12-07T07:30:00+08:00"));
    assert.equal(Date.parse(saved.event.recordedAt), clock);
  });
  await t.test("排程不完整时评分和修订号一起回滚，禁止普通角色跨档案或直写", async () => {
    const current = await context(sheet);
    const event = current.history.find((e) => e.id === initial.event.id);
    await assert.rejects(() => save(sheet, event.reviewedAt, 2, current.revision, [], event),
      (e) => e.code === "22023");
    assert.deepEqual(await context(sheet), current);
    await assert.rejects(() => db.query("update review_events set rating=2 where id=$1", [event.id]),
      (e) => e.code === "42501");
    await login("family-owner");
    assert.equal(await context(sheet), null);
    assert.equal(await rpc("get_sheet_ratings", [owner, sheet, day, [1]]), null);
    await assert.rejects(() => save(sheet, thursday, 3, 4, null), (e) => e.code === "42501");
    await assert.rejects(() => rpc("save_sheet_rating", ["family-owner", sheet, 1, thursday, 3, 4,
      null, null, null]), (e) => e.code === "42501");
    await db.exec("reset role; set role anon");
    await assert.rejects(() => context(sheet), (e) => e.code === "42501");
  });
});
