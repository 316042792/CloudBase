import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

// 从回录到进步卡、邮戳和明细都运行实际服务，只把 CloudBase RPC 传输替换为本地 PostgreSQL。
const transport = "data:text/javascript," + encodeURIComponent(`
  let rpc;
  export function connect(next) { rpc = next; }
  export function configuredApp() { return { rdb: () => ({ rpc }) }; }
`);
const insights = new URL("../src/services/reviewInsights.ts", import.meta.url);
const ratings = new URL("../src/services/reviewRatings.ts", import.meta.url);
const hooks = registerHooks({
  resolve(name, context, next) {
    if ([insights.href, ratings.href].includes(context.parentURL) && name === "../utils/cloudbase")
      return { shortCircuit: true, url: transport };
    return next(name, context);
  },
});
const { connect } = await import(transport);
const { readReviewInsights, readReviewDay, readItemHistory } = await import(insights);
const { saveSheetRating } = await import(ratings);
hooks.deregister();

const owner = "test-owner";
const otherOwner = "family-owner";
const monday = "2025-01-06";
const wednesday = "2025-01-08";
const friday = "2025-01-10";
const procedures = {
  get_review_insights: ["p_owner_id", "p_week_start"],
  get_review_day_entries: ["p_owner_id", "p_reviewed_on", "p_before_id"],
  get_review_item_history: ["p_owner_id", "p_item_id", "p_before_day"],
  get_rating_context: ["p_owner_id", "p_sheet_id", "p_position"],
  save_sheet_rating: ["p_owner_id", "p_sheet_id", "p_position", "p_reviewed_at",
    "p_rating", "p_expected_revision", "p_expected_event_id", "p_expected_rating", "p_schedule"],
};

test("从真实自评回看单项进步与一周早读", async (t) => {
  t.mock.method(Date, "now", () => Date.parse(friday + "T17:00:00+08:00"));
  const db = await PGlite.create();
  t.after(() => db.close());
  const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];
  const login = async (uid = owner) => {
    await db.exec("set role authenticated");
    await scalar("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
  };
  const call = async (method, args) => {
    const keys = procedures[method];
    assert.ok(keys, method);
    for (const name of Object.keys(args)) assert.ok(keys.includes(name), name);
    const params = keys.map((key) => args[key] ?? null);
    const placeholders = params.map((_, n) => "$" + (n + 1)).join(",");
    const data = await scalar(`select public.${method}(${placeholders})`, params);
    return { data, error: null };
  };
  connect(call);
  await db.exec(`
    create schema auth;
    create role authenticated;
    create role anon;
    grant usage on schema auth to authenticated, anon;
    create function auth.uid() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')
    $$;
    set timezone = 'America/Los_Angeles';
  `);
  const dir = new URL("../cloudbase/migrations/", import.meta.url);
  for (const name of (await readdir(dir)).filter((file) => file.endsWith(".sql")).sort())
    await db.exec(await readFile(new URL(name, dir), "utf8"));
  await db.query("insert into public.review_profiles values ($1, 'test'),($2, 'family')", [owner, otherOwner]);

  const scenario = (name, check, readOnly = false) => t.test(name, async () => {
    await db.exec(readOnly ? "begin read only" : "begin");
    try {
      await login();
      await check();
    } finally {
      await db.exec("rollback");
    }
  });
  const makeItems = async (descriptions) => {
    await db.exec("reset role");
    const ids = descriptions.map(() => randomUUID());
    await db.query(`insert into public.review_items(id,owner_id,description,created_at,due_on)
      select id,$1,description,'2020-01-01','2020-01-02'
      from unnest($2::uuid[],$3::text[]) as items(id,description)`, [owner, ids, descriptions]);
    await login();
    return ids;
  };
  const makePaper = async (itemIds) => {
    await db.exec("reset role");
    const id = randomUUID();
    await db.query("insert into public.review_sheets(id,owner_id,target_date) values($1,$2,$3)", [id, owner, friday]);
    await db.query(`insert into public.review_sheet_items(owner_id,sheet_id,item_id,position,description_snapshot)
      select $1,$2,i.id,entry.pos,i.description from unnest($3::uuid[]) with ordinality entry(id,pos)
      join public.review_items i on i.id=entry.id`, [owner, id, itemIds]);
    await login();
    return id;
  };
  const summary = (day = monday) => readReviewInsights(owner, day);
  const score = async (sheet, pos, grade, day, previous = null) => {
    const saved = await saveSheetRating(owner, sheet, pos, grade, day, previous);
    assert.equal(saved.status, "saved");
    return saved.row.event;
  };

  const [unrated] = await makeItems(["尚未评分的记忆项"]);
  await scenario("没有评分时七日留白，三个查询均能在只读事务内运行", async () => {
    const week = await summary();
    assert.equal(week.weekStart, monday);
    assert.equal(week.improvement, null);
    assert.deepEqual(week.days, Array.from({ length: 7 }, (_, index) => ({
      reviewedOn: "2025-01-" + String(6 + index).padStart(2, "0"), count: 0,
    })));
    assert.deepEqual(await readReviewDay(owner, monday), { entries: [], nextCursor: null });
    assert.deepEqual(await readItemHistory(owner, unrated), { entries: [], nextCursor: null });
  }, true);

  await scenario("备单不产生记录；首次评分不作比较；三种成功回忆都保留四档原话", async () => {
    const [item] = await makeItems(["导数的链式法则公式"]);
    const old = await makePaper([item]);
    const recent = await makePaper([item]);
    assert.ok((await summary()).days.every((day) => !day.count));
    await score(old, 1, 1, "2025-01-05");
    assert.equal((await summary()).improvement, null);
    let event = null;
    for (const rating of [2, 3, 4]) {
      event = await score(recent, 1, rating, wednesday, event);
      const card = (await summary()).improvement;
      assert.equal(card.itemId, item);
      assert.equal(card.description, "导数的链式法则公式");
      assert.deepEqual(card.previous, { reviewedOn: "2025-01-05", rating: 1 });
      assert.deepEqual(card.current, { reviewedOn: wednesday, rating });
      assert.equal((await readItemHistory(owner, item)).entries.length, 2);
    }
    await score(recent, 1, 1, wednesday, event);
    assert.equal((await summary()).improvement, null);
    assert.equal((await readReviewDay(owner, wednesday)).entries[0].rating, 1);
    await score(await makePaper([item]), 1, 3, friday);
    assert.equal((await summary()).improvement.current.reviewedOn, friday);
    // 补记周四的成功回忆后，这一项最后两次都是成功，历史上的进步不再展示。
    await score(await makePaper([item]), 1, 2, "2025-01-09");
    assert.equal((await summary()).improvement, null);
  });

  await scenario("补入中间日期改变相邻评分，多个候选只选最近且同日顺序稳定", async () => {
    const ids = await makeItems(["同名记忆项", "同名记忆项"]);
    const early = await makePaper(ids);
    const later = await makePaper(ids);
    const extra = await makePaper(ids);
    await score(early, 1, 1, monday);
    await score(early, 2, 1, monday);
    const eventA = await score(later, 1, 3, wednesday);
    const tuesday = await score(later, 2, 4, "2025-01-07");
    assert.equal((await summary()).improvement.itemId, ids[0]);
    const middle = await score(extra, 1, 2, "2025-01-07");
    assert.equal((await summary()).improvement.itemId, ids[1]);
    await score(extra, 1, 1, "2025-01-07", middle);
    assert.equal((await summary()).improvement.previous.reviewedOn, "2025-01-07");
    // 第二项改成同样在周三想起，与第一项同时成为候选。
    await score(later, 2, 1, "2025-01-07", tuesday);
    const eventB = await score(extra, 2, 4, wednesday);
    const expected = eventA.id > eventB.id ? ids[0] : ids[1];
    assert.equal((await summary()).improvement.itemId, expected);
    assert.equal((await summary("2024-12-30")).improvement.itemId, expected);
  });

  await scenario("周五补录周三，跨周、跨月及同日多单都按北京时间真实事件计数", async () => {
    const [item] = await makeItems(["retain"]);
    const paper = await makePaper([item]);
    const duplicate = await makePaper([item]);
    const differentDay = await makePaper([item]);
    const priorWeek = await makePaper([item]);
    const event = await score(paper, 1, 2, wednesday);
    assert.equal(event.recordedAt.slice(0, 10), friday);
    assert.equal((await score(duplicate, 1, 2, wednesday)).id, event.id);
    await score(differentDay, 1, 1, monday);
    await score(priorWeek, 1, 3, "2025-01-05");
    await score(await makePaper([item]), 1, 2, "2024-12-29");
    const current = await summary();
    assert.deepEqual(current.days.map((d) => d.count), [1, 0, 1, 0, 0, 0, 0]);
    const previous = await summary("2024-12-30");
    assert.deepEqual(previous.days.at(-1), { reviewedOn: "2025-01-05", count: 1 });
    assert.equal(previous.days[0].reviewedOn, "2024-12-30");
    assert.equal(previous.days.reduce((total, day) => total + day.count, 0), 1);
    assert.equal(current.improvement.itemId, item);
    const day = await readReviewDay(owner, wednesday);
    assert.deepEqual(day.entries.map((e) => [e.id, e.description, e.reviewedOn, e.rating]),
      [[event.id, "retain", wednesday, 2]]);
    assert.deepEqual((await readItemHistory(owner, item)).entries.map((e) => e.reviewedOn),
      [wednesday, monday, "2025-01-05", "2024-12-29"]);
  });

  await scenario("同日和单项各超过两页，全量翻页没有截断或重复", async () => {
    const items = await makeItems(Array.from({ length: 61 }, (_, i) => "英语词 " + (i + 1)));
    const sheet = await makePaper(items);
    await db.exec("reset role");
    await db.query(`insert into review_events(owner_id,sheet_id,item_id,rating,reviewed_at)
      select owner_id,sheet_id,item_id,3,$2::timestamptz from review_sheet_items where sheet_id=$1`,
    [sheet, wednesday + "T07:30:00+08:00"]);
    const historySheets = Array.from({ length: 60 }, () => randomUUID());
    await db.query(`insert into review_sheets(id,owner_id,target_date)
      select id,$1,date '2024-10-01' + (pos-1)::int
      from unnest($2::uuid[]) with ordinality s(id,pos)`, [owner, historySheets]);
    await db.query(`insert into review_sheet_items(owner_id,sheet_id,item_id,position,description_snapshot)
      select $1,id,$3,1,'以前的词条描述' from unnest($2::uuid[]) s(id)`, [owner, historySheets, items[0]]);
    await db.query(`insert into review_events(owner_id,sheet_id,item_id,rating,reviewed_at)
      select owner_id,id,$2,2,(target_date + time '07:30') at time zone 'Asia/Shanghai'
      from review_sheets where id=any($1::uuid[])`, [historySheets, items[0]]);
    await login();
    for (const { page, sql, value } of [
      { page: (cursor) => readReviewDay(owner, wednesday, cursor),
        sql: "select id from review_events where reviewed_on=$1 order by id desc", value: wednesday },
      { page: (cursor) => readItemHistory(owner, items[0], cursor),
        sql: "select id from review_events where item_id=$1 order by reviewed_on desc", value: items[0] },
    ]) {
      // 每种明细都恰有 61 条记录，比较每一条 ID 及其顺序。
      const expectedIds = (await db.query(sql, [value])).rows.map((r) => r.id);
      const first = await page();
      const second = await page(first.nextCursor);
      const third = await page(second.nextCursor);
      assert.deepEqual([first.entries.length, second.entries.length, third.entries.length], [30, 30, 1]);
      assert.equal(third.nextCursor, null);
      const all = [...first.entries, ...second.entries, ...third.entries];
      assert.deepEqual(all.map((r) => r.id), expectedIds);
      if (value === items[0]) assert.equal(all.at(-1).description, "以前的词条描述");
    }
    assert.equal((await summary()).days[2].count, 61);
  });

  await scenario("其他档案不得读取进步卡、日明细或单项历史，匿名调用均被拒绝", async () => {
    const [item] = await makeItems(["测试档案私有项"]);
    await score(await makePaper([item]), 1, 2, monday);
    await login(otherOwner);
    assert.deepEqual((await readReviewDay(otherOwner, monday)).entries, []);
    assert.equal((await readReviewInsights(otherOwner, monday)).improvement, null);
    await assert.rejects(() => readItemHistory(otherOwner, item));
    const attempts = [
      () => readReviewInsights(owner, monday),
      () => readReviewDay(owner, monday),
      () => readItemHistory(owner, item),
    ];
    for (const read of attempts) await assert.rejects(read);
    await db.exec("reset role; set role anon");
    for (const read of attempts) {
      await db.exec("savepoint anonymous_call");
      await assert.rejects(read, { code: "42501" });
      await db.exec("rollback to savepoint anonymous_call");
    }
  });
});

test("读取异常不会被当作零次早读、真实进步或空历史", async () => {
  const item = randomUUID();
  const readers = [
    () => readReviewInsights(owner, monday),
    () => readReviewDay(owner, monday),
    () => readItemHistory(owner, item),
  ];
  const failure = { message: "测试网络错误" };
  connect(async () => ({ data: null, error: failure }));
  for (const read of readers)
    await assert.rejects(read, (error) => error.cause === failure);

  const days = Array.from({ length: 7 }, (_, n) => ({
    reviewedOn: "2025-01-" + String(6 + n).padStart(2, "0"), count: 0,
  }));
  const event = { id: randomUUID(), itemId: item, description: "retain", reviewedOn: monday, rating: 2 };
  const rejects = async (read, data) => {
    connect(async () => ({ data, error: null }));
    await assert.rejects(read, /重新读取/);
  };
  await rejects(readers[0], { weekStart: monday, days: days.slice(1), improvement: null });
  await rejects(readers[0], { weekStart: monday, days, improvement: {
    itemId: item, description: "retain", previous: { reviewedOn: monday, rating: 2 },
    current: { reviewedOn: wednesday, rating: 4 },
  } });
  await rejects(readers[1], { entries: [{ ...event, reviewedOn: friday }], nextCursor: null });
  await rejects(readers[2], { entries: [{ ...event, itemId: randomUUID() }], nextCursor: null });
});
