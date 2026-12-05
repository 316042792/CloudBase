import cloudbase from "@cloudbase/js-sdk";

export interface AccountProfile {
  id: string;
  username: string;
  kind: "family" | "test";
}

interface SessionUser {
  id: string;
  is_anonymous?: boolean;
  user_metadata?: { username?: string; name?: string };
}

interface AuthIssue {
  status?: string;
  category?: string;
}

export const ENV_ID: string = import.meta.env.VITE_ENV_ID || "";
const publishableKey: string = import.meta.env.VITE_PUBLISHABLE_KEY || "";
const familyUserId: string = import.meta.env.VITE_FAMILY_USER_ID || "";
const testUserId: string = import.meta.env.VITE_TEST_USER_ID || "";
export const isValidEnvId = Boolean(ENV_ID && ENV_ID !== "your-env-id");

export function checkEnvironment() {
  return Boolean(isValidEnvId && publishableKey && familyUserId !== testUserId);
}

export function init(config: { env?: string; timeout?: number; accessKey?: string } = {}) {
  return cloudbase.init({
    env: config.env ?? ENV_ID,
    timeout: config.timeout ?? 15000,
    accessKey: config.accessKey ?? publishableKey,
    auth: { detectSessionInUrl: true },
  });
}

export const app = checkEnvironment() ? init() : null;
export const auth = app?.auth;

function configuredAuth() {
  if (!auth) {
    throw new Error("网站登录配置尚未就绪，请联系维护者。");
  }
  return auth;
}

function profileFor(user: SessionUser | null | undefined): AccountProfile | null {
  if (!user?.id || user.is_anonymous) return null;
  let kind: AccountProfile["kind"];
  if (user.id === familyUserId) kind = "family";
  else if (user.id === testUserId) kind = "test";
  else return null;
  return {
    id: user.id,
    username: user.user_metadata?.username || user.user_metadata?.name || user.id,
    kind,
  };
}

export async function checkLogin() {
  const client = configuredAuth();
  const { data, error }: {
    data: { session?: { user?: SessionUser | null } | null };
    error?: AuthIssue | null;
  } = await client.getSession();
  if (error && error.status !== "unauthenticated" && error.status !== "invalid_grant") {
    throw new Error("读取登录状态失败，请检查网络后重试。");
  }
  const profile = error ? null : profileFor(data.session?.user);
  if (!profile) return { isLoggedIn: false, profile: null, session: null, user: null };
  return { isLoggedIn: true, profile, session: data.session, user: data.session?.user };
}

export async function getProfile(): Promise<AccountProfile | null> {
  return (await checkLogin()).profile;
}

const accountChangeKey = `gaokao-review:${ENV_ID}:account-change`;

function notifyOtherTabs(action: "sign-in" | "sign-out") {
  // 只发出身份切换通知。会话和凭据由 SDK 管理。
  try {
    window.localStorage.setItem(accountChangeKey, `${action}:${Date.now()}`);
  } catch {
    console.warn("当前浏览器限制了跨标签页的登录通知。");
  }
}

export async function signIn(username: string, password: string): Promise<AccountProfile> {
  const client = configuredAuth();
  const { error }: { error?: AuthIssue | null } = await client.signInWithPassword({
    username: username.trim(),
    password,
  });
  if (error) {
    if (error.category === "INVALID_CREDENTIALS" || error.category === "USER_NOT_FOUND") {
      throw new Error("账号或密码有误，请重新输入。");
    }
    if (error.category === "USER_STATUS_ABNORMAL") {
      throw new Error("当前账号暂时无法登录，请联系维护者。");
    }
    if (error.category === "PROVIDER_NOT_ENABLED") {
      throw new Error("网站尚未启用账号密码登录，请联系维护者。");
    }
    throw new Error("登录失败，请检查网络后重试。");
  }
  const profile = await getProfile();
  if (!profile) {
    await logout();
    throw new Error("该账号尚未绑定复习档案，请使用已开通的账号。");
  }
  notifyOtherTabs("sign-in");
  return profile;
}

export async function logout() {
  const { error } = await configuredAuth().signOut();
  if (error) throw new Error("退出登录失败，请重试。");
  notifyOtherTabs("sign-out");
  return { success: true, message: "已成功退出登录" };
}

export function subscribeAuthChanges(listener: () => void): () => void {
  let active = true;
  const subscription = auth?.onAuthStateChange(() => {
    queueMicrotask(() => {
      if (active) listener();
    });
  }).data.subscription;
  // 其他标签页更换账号时，重新初始化 SDK，清除其内存中缓存的旧身份。
  const onStorage = (event: StorageEvent) => {
    if (event.key === accountChangeKey) window.location.reload();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    active = false;
    subscription?.unsubscribe();
    window.removeEventListener("storage", onStorage);
  };
}

export default { init, app, auth, checkLogin, logout, checkEnvironment, isValidEnvId };
