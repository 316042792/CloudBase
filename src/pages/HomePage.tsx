import { LogOut } from "lucide-react";
import type { AccountProfile } from "../utils/cloudbase";

interface HomePageProps {
  profile: AccountProfile;
  busy: boolean;
  error: string;
  onLogout: () => Promise<void>;
}

function HomePage({ profile, busy, error, onLogout }: HomePageProps) {
  return (
    <>
      <h1 id="page-title">
        {profile.kind === "test" ? "测试档案" : "家庭档案"}
      </h1>
      <dl className="account-details">
        <dt>当前账号</dt>
        <dd>{profile.username}</dd>
      </dl>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      <button className="secondary-button" disabled={busy} onClick={onLogout}>
        <LogOut size={18} aria-hidden="true" />
        {busy ? "正在退出…" : "退出登录"}
      </button>
    </>
  );
}

export default HomePage;
