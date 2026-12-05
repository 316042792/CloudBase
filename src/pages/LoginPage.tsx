import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";

interface LoginPageProps {
  busy: boolean;
  error: string;
  onLogin: (username: string, password: string) => Promise<void>;
}

function LoginPage({ busy, error, onLogin }: LoginPageProps) {
  const [showPassword, setShowPassword] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("username") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    void onLogin(name, password);
  }

  return (
    <>
      <h1 id="page-title">登录复习档案</h1>
      <form onSubmit={submit} aria-busy={busy}>
        <div className="field">
          <label htmlFor="username">用户名</label>
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            pattern=".*\S.*"
            title="请输入用户名"
          />
        </div>
        <div className="field">
          <label htmlFor="password">密码</label>
          <div className="password-field">
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
            <button
              type="button"
              className="visibility-button"
              aria-label={showPassword ? "隐藏密码" : "显示密码"}
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? (
                <EyeOff size={20} aria-hidden="true" />
              ) : (
                <Eye size={20} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? "正在登录…" : "登录"}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </form>
    </>
  );
}

export default LoginPage;
