// 参数依次为本轮夹具清单、家庭账号文件、测试账号文件。账号文件格式为 {username,password}。
// 清单含 family/test 各自的 {itemId,sheetId,eventId}，由管理端预置可清理的样例。
// 测试站点由清单的 previewUrl 或 REVIEW_PREVIEW_URL 指定。
// PLAYWRIGHT_MODULE 可指定已安装的 Playwright 路径。运行结束后由管理端按本轮 ID 清理。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { loadEnv } from "vite";

const require = createRequire(import.meta.url);
const [fixtureFile, familyFile, testFile] = process.argv.slice(2);
if (!fixtureFile || !familyFile || !testFile) {
  throw new Error("用法：node scripts/verify-review-access.mjs 夹具.json 家庭账号.json 测试账号.json");
}
async function readJson(file) {
  return JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/u, ""));
}

const fixture = await readJson(fixtureFile);
const env = loadEnv("development", process.cwd(), "VITE_");
const site = new URL(process.env.REVIEW_PREVIEW_URL || fixture.previewUrl);
const envId = env.VITE_ENV_ID;
assert.ok(envId && env.VITE_PUBLISHABLE_KEY, "需要本地 CloudBase Web 配置");
assert.equal(site.protocol, "https:");
assert.equal(site.hostname, `gaokao-preview-${envId}.webapps.tcloudbase.com`);
const accounts = { family: await readJson(familyFile), test: await readJson(testFile) };
for (const kind of ["family", "test"]) {
  for (const column of ["itemId", "sheetId", "eventId"]) {
    assert.match(fixture[kind][column], /^[0-9a-f-]{36}$/iu);
    assert.notEqual(fixture.family[column], fixture.test[column]);
  }
}

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
const marker = `档案权限验收-${randomUUID()}`;
console.log("本轮新增记忆项标记", marker);

// 零行是 RLS 过滤的正常结果。仅接受明确的权限错误，避免把接口或网络故障当作通过。
async function verify({ kind, own, peer, account, envId, publishableKey, marker }) {
  const app = window.cloudbase.init({ env: envId, accessKey: publishableKey });
  const db = app.rdb();
  function check(condition, title) {
    if (!condition) throw new Error(title);
  }
  function denied(result) {
    return result.status === 401 || result.status === 403 ||
      ["42501", "PGRST301", "PGRST302"].includes(result.error?.code);
  }
  function rows(result, title) {
    check(!result.error && Array.isArray(result.data), `${title}（${result.status}/${result.error?.code || "无行集"}）`);
    return result.data;
  }
  const tables = [
    ["review_items", "id", "itemId"],
    ["review_sheets", "id", "sheetId"],
    ["review_sheet_items", "sheet_id", "sheetId"],
    ["review_events", "id", "eventId"],
  ];
  if (!account) {
    check(denied(await db.rpc("current_review_profile")), "未登录调用档案函数应被拒绝");
    for (const table of ["review_profiles", ...tables.map(([name]) => name)]) {
      const result = await db.from(table).select("owner_id").limit(1);
      check(denied(result) || (!result.error && result.data?.length === 0), `未登录读取 ${table}`);
    }
    const result = await db.from("review_items").insert({ description: marker + "-anonymous" });
    check(denied(result), "未登录写入应被拒绝");
    return;
  }
  const login = await app.auth.signInWithPassword(account);
  check(!login.error, `${kind} 登录失败`);
  const session = await app.auth.getSession();
  const uid = session.data?.session?.user?.id;
  check(uid && !session.data.session.user.is_anonymous, "需要已登录的普通用户");
  const profile = rows(await db.rpc("current_review_profile"), "档案函数");
  check(profile.length === 1 && profile[0].owner_id === uid && profile[0].kind === kind, "档案绑定不符");
  const profiles = rows(await db.from("review_profiles").select("owner_id"), "档案列表");
  check(profiles.length === 1 && profiles[0].owner_id === uid, "可见的档案应仅有自己");

  for (const [table, column, key] of tables) {
    const visible = rows(await db.from(table).select(`owner_id,${column}`).in(column, [own[key], peer[key]]), table);
    check(visible.length === 1 && visible[0].owner_id === uid && visible[0][column] === own[key], `${table} 读隔离`);
  }
  const added = rows(await db.from("review_items").insert({ description: marker + "-" + kind })
    .select("id,owner_id,revision,due_on,created_at"), "新增自己的记忆项");
  check(added.length === 1 && added[0].owner_id === uid && Number(added[0].revision) === 0, "新记忆项归属与版本");
  const id = added[0].id;
  const tomorrow = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" })
    .format(new Date(Date.parse(added[0].created_at) + 86_400_000));
  check(added[0].due_on === tomorrow, "首次到期应为北京时间次日");
  const edited = rows(await db.from("review_items").update({ description: marker + "-" + kind + "-已修改" })
    .eq("id", id).select("id"), "更新自己的描述");
  check(edited.length === 1 && edited[0].id === id, "自己的编辑应命中一行");

  const foreignEdit = await db.from("review_items").update({ description: marker + "-越权" })
    .eq("id", peer.itemId).select("id");
  check(denied(foreignEdit) || rows(foreignEdit, "更新对方的描述").length === 0, "修改了对方记忆项");
  const itemOwnerEdit = await db.from("review_items").update({ owner_id: uid }).eq("id", id);
  check(denied(itemOwnerEdit), "普通用户不能直接写所有者列");
  const profileEdit = await db.from("review_profiles").update({ kind }).eq("owner_id", crypto.randomUUID());
  check(denied(profileEdit), "普通用户不能维护档案绑定");
  const reservedWrites = [
    ["review_sheets", "id", own.sheetId, { target_date: "2026-12-06" }],
    ["review_sheet_items", "sheet_id", own.sheetId, { description_snapshot: marker }],
    ["review_events", "id", own.eventId, { rating: 4 }],
  ];
  for (const [table, key, id, change] of reservedWrites) {
    const result = await db.from(table).update(change).eq(key, id);
    check(denied(result), `${table} 不可由客户端直接写入`);
  }
  await app.auth.signOut();
  return id;
}

try {
  for (const kind of ["anonymous", "family", "test"]) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(site.href, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => typeof window.cloudbase?.init === "function");
      assert.equal(new URL(page.url()).origin, site.origin, "登录页来源与测试入口不符");
      const id = await page.evaluate(verify, {
        kind, own: fixture[kind], peer: fixture[kind === "family" ? "test" : "family"],
        account: accounts[kind], envId, publishableKey: env.VITE_PUBLISHABLE_KEY, marker,
      });
      console.log(kind, "通过", id ? `新增夹具 ID ${id}` : "");
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
