import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen } from "lucide-react";
import {
  getProfile,
  logout,
  signIn,
  subscribeAuthChanges,
} from "./utils/cloudbase";
import type { AccountProfile } from "./utils/cloudbase";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";

type SessionView =
  | { status: "loading" }
  | { status: "ready"; profile: AccountProfile | null }
  | { status: "error"; message: string };

function userMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function App() {
  const [session, setSession] = useState<SessionView>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latestRead = useRef(0);
  const changingSession = useRef(false);

  const refreshSession = useCallback(async () => {
    const request = ++latestRead.current;
    try {
      const profile = await getProfile();
      if (request === latestRead.current)
        setSession({ status: "ready", profile });
    } catch (cause) {
      if (request === latestRead.current) {
        setSession({
          status: "error",
          message: userMessage(cause, "无法读取登录状态，请检查网络后重试。"),
        });
      }
    }
  }, []);

  useEffect(() => {
    const sync = () => {
      if (!changingSession.current) void refreshSession();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") sync();
    };
    const unsubscribe = subscribeAuthChanges(sync);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", sync);
    sync();
    return () => {
      latestRead.current++;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", sync);
    };
  }, [refreshSession]);

  async function changeSession(
    action: () => Promise<unknown>,
    fallback: string,
  ) {
    if (changingSession.current) return;
    changingSession.current = true;
    latestRead.current++;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(userMessage(cause, fallback));
    } finally {
      changingSession.current = false;
      await refreshSession();
      setBusy(false);
    }
  }

  const hasProfile = session.status === "ready" && session.profile;

  return (
    <div className="app-shell">
      {!hasProfile && (
        <header className="brand-bar">
          <div className="brand">
            <BookOpen size={27} strokeWidth={1.75} aria-hidden="true" />
            <span>高考早读复习</span>
          </div>
        </header>
      )}
      <main className={hasProfile ? "page archive-page" : "page"}>
        <section
          className={hasProfile ? "account-card archive-card" : "account-card"}
          aria-labelledby="page-title"
        >
          {session.status === "loading" && (
            <h1 id="page-title" role="status">
              正在读取登录状态…
            </h1>
          )}
          {session.status === "error" && (
            <>
              <h1 id="page-title">暂时无法打开档案</h1>
              <p className="error-message" role="alert">
                {session.message}
              </p>
              <button
                className="primary-button"
                onClick={() => {
                  setSession({ status: "loading" });
                  void refreshSession();
                }}
              >
                重新连接
              </button>
            </>
          )}
          {session.status === "ready" &&
            (session.profile ? (
              <HomePage
                key={session.profile.id}
                profile={session.profile}
                busy={busy}
                error={error}
                onLogout={() => changeSession(logout, "退出失败，请稍后重试。")}
              />
            ) : (
              <LoginPage
                busy={busy}
                error={error}
                onLogin={(name, password) =>
                  changeSession(
                    () => signIn(name, password),
                    "登录失败，请检查用户名、密码和网络后重试。",
                  )
                }
              />
            ))}
        </section>
      </main>
    </div>
  );
}

export default App;
