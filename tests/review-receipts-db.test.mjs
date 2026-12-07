import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { calculateReviewSchedule } from "../src/utils/reviewSchedule.ts";

// 只替换网络传输，前端读取函数与 PostgreSQL 迁移一起验证。
const backend = "data:text/javascript," + encodeURIComponent(`
  let rpc;
  export function connect(implementation) { rpc = implementation; }
  export function configuredApp() { return { rdb: () => ({ rpc }) }; }
`);
const service = new URL("../src/services/reviewReceipts.ts", import.meta.url);
const hook = registerHooks({
  resolve(name, context, next) {
    if (context.parentURL === service.href && name === "../utils/cloudbase")
      return { url: backend, shortCircuit: true };
    return next(name, context);
  },
});
const { connect } = await import(backend);
const { readSheetReceipt, readJournal } = await import(service);
hook.deregister();

test("整单早读回执和首页手记", async (t) => {
  const db = await PGlite.create();
  t.after(() => db.close());
  const owner = "test-owner";
  const family = "family-owner";
  const today = "2020-06-02";
  const tomorrow = "2020-06-03";
  const yesterday = "2020-06-01";
  const createdAt = yesterday + "T00:00:00+08:00";
  const [sheet, duplicate, advance] = Array.from({ length: 3 }, () => randomUUID());
  const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  connect(async (name, args) => {
    const query = {
      get_sheet_receipt: "select public.get_sheet_receipt($1,$2,$3)",
      get_review_journal: "select public.get_review_journal($1,$2,$3)",
    }[name];
    assert.ok(query);
    const params = name === "get_sheet_receipt"
      ? [args.p_owner_id, args.p_sheet_id, args.p_reviewed_on]
      : [args.p_owner_id, args.p_today, args.p_tomorrow];
    return { data: await scalar(query, params), error: null };
  });
  const login = async (id) => {
    await db.exec("set role authenticated");
    await scalar("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  };
  await db.exec(`
    create schema auth;
    create role authenticated;
    create role anon;
    grant usage on schema auth to authenticated, anon;
    create function auth.uid() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')
    $$;
  `);
  const dir = new URL("../cloudbase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter((v) => v.endsWith(".sql")).sort())
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  await db.query("insert into public.review_profiles values ($1,'test'),($2,'family')", [owner, family]);
  await login(owner);

  await t.test("空档案无回执；已有记忆项且未出单时仍可区分空态", async () => {
    const empty = { today: [], tomorrow: [], recent: null, hasItems: false };
    assert.deepEqual(await readJournal(owner, today, tomorrow), empty);
    await db.exec("reset role");
    await db.query(`insert into public.review_items(owner_id,description,created_at,due_on)
      select $1, '练习 ' || n, $2, $3 from generate_series(1,35) n`,
    [owner, createdAt, yesterday]);
    await login(owner);
    assert.deepEqual(await readJournal(owner, today, tomorrow), { ...empty, hasItems: true });
  });

  for (const [id, day] of [[sheet, today], [duplicate, today], [advance, tomorrow]])
    await scalar("select public.generate_review_sheet($1,$2,$3)", [owner, id, day]);
  const save = async (id, pos, date, grade) => {
    const at = date + "T07:30:00+08:00";
    const ctx = await scalar("select public.get_rating_context($1,$2,$3)", [owner, id, pos]);
    const exists = ctx.history.some((event) => event.reviewedOn === date);
    const schedule = exists ? null : calculateReviewSchedule(createdAt, [
      ...ctx.history, { reviewedAt: at, rating: grade },
    ]);
    return scalar("select public.save_sheet_rating($1,$2,$3,$4,$5,$6,null,null,$7)", [
      owner, id, pos, at, grade, ctx.revision, schedule && JSON.stringify(schedule),
    ]);
  };
  await t.test("跨分页、留白及同日跨单共用一次评分，首页与原单逐项查询一致", async () => {
    await save(sheet, 1, today, 1);
    await save(duplicate, 31, today, 2);
    const copy = await save(sheet, 31, today, 2);
    assert.equal(copy.status, "unchanged");
    const progress = await readSheetReceipt(owner, sheet, today);
    assert.equal(progress.total, 35);
    assert.equal(progress.recorded, 2);
    assert.equal(progress.firstPending, 2);
    const first = await scalar("select public.get_sheet_ratings($1,$2,$3,array(select generate_series(1,35)))",
      [owner, sheet, today]);
    assert.deepEqual(first.entries.filter((l) => l.event).map((l) => l.position), [1, 31]);
    const journal = await readJournal(owner, today, tomorrow);
    assert.equal(journal.today.length, 2);
    assert.deepEqual(new Set(journal.today.map((s) => s.id)), new Set([sheet, duplicate]));
    assert.ok(journal.today.every((s) => s.recorded === 2 && s.total === 35));
    assert.deepEqual(journal.tomorrow.map((s) => [s.id, s.recorded]), [[advance, 0]]);
    assert.equal(await scalar("select count(*)::int from public.review_events"), 2);
  });
  await t.test("补记的最近回执按实际复习日读取；重打开和另日已备单都不产生评分", async () => {
    await save(advance, 3, yesterday, 3);
    const yesterdayReceipt = await readSheetReceipt(owner, advance, yesterday);
    assert.equal(yesterdayReceipt.recorded, 1);
    assert.equal(yesterdayReceipt.targetDate, tomorrow);
    assert.equal(yesterdayReceipt.reviewedOn, yesterday);
    // 此次补记与明天原单永久关联；其余序号随所选实际早读日读取。
    assert.equal((await readSheetReceipt(owner, advance, today)).recorded, 3);
    await db.exec("begin read only");
    const journal = await readJournal(owner, today, tomorrow);
    assert.deepEqual(journal.recent, yesterdayReceipt);
    assert.equal(journal.tomorrow[0].recorded, 1);
    assert.equal((await readSheetReceipt(owner, advance, yesterday)).firstPending, 1);
    await db.exec("commit");
    assert.equal(await scalar("select count(*)::int from public.review_events"), 3);
  });
  await t.test("全单录完后无待录序号，重复读回保持完成状态", async () => {
    for (let pos = 2; pos <= 35; pos++) {
      if (pos !== 31) await save(sheet, pos, today, 3);
    }
    const receipt = await readSheetReceipt(owner, sheet, today);
    assert.equal(receipt.recorded, receipt.total);
    assert.equal(receipt.firstPending, null);
    assert.deepEqual((await readJournal(owner, today, tomorrow)).today.find((s) => s.id === sheet), receipt);
  });
  await t.test("认证角色仅能读取本人档案和原单，匿名角色无调用权限", async () => {
    await login(family);
    assert.deepEqual(await readJournal(family, today, tomorrow), {
      today: [], tomorrow: [], recent: null, hasItems: false,
    });
    await assert.rejects(() => readJournal(owner, today, tomorrow), /手记/);
    await assert.rejects(() => readSheetReceipt(owner, sheet, today), /回执/);
    await assert.rejects(() => readSheetReceipt(family, sheet, today), /回执/);
    await db.exec("reset role; set role anon");
    for (const read of [() => readSheetReceipt(owner, sheet, today), () => readJournal(owner, today, tomorrow)])
      await assert.rejects(read, (err) => err.code === "42501");
  });
});
