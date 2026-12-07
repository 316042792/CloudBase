import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("黑白紧凑版迁移保留冻结单，旧客户端与新客户端按同一单头版本保存", async (t) => {
  const db = await PGlite.create();
  t.after(() => db.close());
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
  const migration = "20261207025351_use_compact_sheet_layout.sql";
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  assert.ok(names.includes(migration));
  for (const name of names.filter((name) => name < migration)) {
    await db.exec(await readFile(new URL(name, dir), "utf8"));
  }
  await db.exec(`
    insert into public.review_profiles values ('demo', 'test');
    insert into public.review_items (owner_id, description, due_on)
    select 'demo', '内容 ' || n, date '2026-12-01' from generate_series(1, 215) n;
    set role authenticated;
    select set_config('request.jwt.claim.sub', 'demo', false);
  `);
  const value = async (sql, args) => (await db.query(sql, args)).rows[0].result;
  const generate = async () => {
    const id = randomUUID();
    const sheet = await value("select public.generate_review_sheet('demo', $1, '2026-12-01') as result", [id]);
    assert.equal(sheet.id, id);
    return id;
  };
  const read = (id) => value("select public.get_sheet_layout('demo', $1) as result", [id]);
  const save = (id, version, ranges) =>
    value("select public.save_sheet_layout('demo', $1, $2, $3) as result", [id, version, JSON.stringify(ranges)]);
  const [frozen1, frozen2, unfrozen1, unfrozen2] = [
    await generate(), await generate(), await generate(), await generate(),
  ];
  await db.exec("reset role");
  await db.query("update public.review_sheets set layout_version = 1 where id = $1 or id = $2",
    [frozen1, unfrozen1]);
  await db.exec("set role authenticated");
  const ranges = Array.from({ length: 215 }, (_, i) => ({
    position: i + 1,
    firstPage: 1 + Math.floor(i / 10),
    lastPage: 1 + Math.floor(i / 10),
  }));
  // 旧端抢先完成冻结。其余两单只读取过版式，尚未确认分页。
  await save(frozen1, 1, ranges);
  await save(frozen2, 2, ranges);
  assert.deepEqual(await read(unfrozen1), { version: 1, ranges: null });
  assert.deepEqual(await read(unfrozen2), { version: 2, ranges: null });

  await db.exec("reset role");
  await db.exec(await readFile(new URL(migration, dir), "utf8"));
  await db.exec("set role authenticated");
  for (const [id, version] of [[frozen1, 1], [frozen2, 2]]) {
    assert.deepEqual(await read(id), { version, ranges });
    assert.deepEqual(await save(id, version, ranges), { version, itemCount: 215, sheetId: id });
    await assert.rejects(() => save(id, 3, ranges), (err) => err.code === "23505");
  }
  for (const [id, version] of [[unfrozen1, 1], [unfrozen2, 2]]) {
    // 迟到的旧端请求在切换后才取得单头锁，此时必须重新读取。
    await assert.rejects(() => save(id, version, ranges), (err) => err.code === "23505");
    assert.deepEqual(await read(id), { version: 3, ranges: null });
  }

  const fresh = await generate();
  assert.deepEqual(await read(fresh), { version: 3, ranges: null });
  const newRanges = ranges.map(({ position }) => ({
    position, firstPage: Math.ceil(position / 20), lastPage: Math.ceil(position / 20),
  }));
  for (const id of [unfrozen1, unfrozen2, fresh]) {
    const receipt = await save(id, 3, newRanges);
    assert.deepEqual(receipt, { version: 3, itemCount: 215, sheetId: id });
    assert.deepEqual(await save(id, 3, newRanges), receipt);
    await assert.rejects(() => save(id, 3, ranges), (err) => err.code === "23505");
    assert.deepEqual(await read(id), { version: 3, ranges: newRanges });
  }
});
