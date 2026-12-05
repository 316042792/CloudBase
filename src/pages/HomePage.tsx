import { useState } from "react";
import { LogOut } from "lucide-react";
import ReviewItemForm from "../components/ReviewItemForm";
import ReviewItemList from "../components/ReviewItemList";
import type { AccountProfile } from "../utils/cloudbase";

interface HomePageProps {
  profile: AccountProfile;
  busy: boolean;
  error: string;
  onLogout: () => Promise<void>;
}

function HomePage({ profile, busy, error, onLogout }: HomePageProps) {
  const [listVersion, setListVersion] = useState(0);
  return (
    <>
      <header className="archive-heading">
        <div>
          <h1 id="page-title">
            {profile.kind === "test" ? "测试档案" : "家庭档案"}
          </h1>
          <dl className="account-details">
            <dt>当前账号</dt>
            <dd>{profile.username}</dd>
          </dl>
        </div>
        <button
          type="button"
          className="logout-button"
          disabled={busy}
          onClick={onLogout}
        >
          <LogOut size={17} aria-hidden="true" />
          {busy ? "正在退出…" : "退出登录"}
        </button>
      </header>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      <div className="archive-content">
        <ReviewItemForm
          ownerId={profile.id}
          disabled={busy}
          onSaved={() => setListVersion((v) => v + 1)}
        />
        <ReviewItemList key={listVersion} ownerId={profile.id} />
      </div>
    </>
  );
}

export default HomePage;
