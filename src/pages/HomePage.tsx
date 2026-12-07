import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, LogOut, UserRound } from "lucide-react";
import Journal from "../components/Journal";
import type { JournalSelection } from "../components/Journal";
import ReviewItemForm from "../components/ReviewItemForm";
import ReviewItemList from "../components/ReviewItemList";
import ReviewSheets from "../components/ReviewSheets";
import type { AccountProfile } from "../utils/cloudbase";
import "./journal.css";

interface HomePageProps {
  profile: AccountProfile;
  busy: boolean;
  error: string;
  onLogout: () => Promise<void>;
}

type Area = "journal" | "items" | "sheets";
const areas: ReadonlyArray<{ id: Area; name: string }> = [
  { id: "journal", name: "手记" },
  { id: "items", name: "记忆项" },
  { id: "sheets", name: "复习单" },
];

function AccountMenu({
  profile,
  busy,
  onLogout,
}: Omit<HomePageProps, "error">) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function outside(event: PointerEvent) {
      if (
        menu.current?.open &&
        event.target instanceof Node &&
        !menu.current.contains(event.target)
      )
        menu.current.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  return (
    <details
      ref={menu}
      className="journal-account"
      onKeyDown={(event) => {
        if (event.key === "Escape" && menu.current?.open) {
          menu.current.open = false;
          menu.current.querySelector("summary")?.focus();
        }
      }}
    >
      <summary aria-label="账号菜单">
        <UserRound size={16} aria-hidden="true" />
        {profile.kind === "test" ? "测试档案" : "家庭档案"}
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="journal-account-panel">
        <div>当前账号</div>
        <strong>{profile.username}</strong>
        <button type="button" onClick={onLogout} disabled={busy}>
          <LogOut size={16} aria-hidden="true" />
          {busy ? "正在退出…" : "退出登录"}
        </button>
      </div>
    </details>
  );
}

export default function HomePage({
  profile,
  busy,
  error,
  onLogout,
}: HomePageProps) {
  const [area, setArea] = useState<Area>("journal");
  const [listVersion, setListVersion] = useState(0);
  const [visitedSheets, setVisitedSheets] = useState(false);
  const [tomorrowRequest, setTomorrowRequest] = useState(0);
  const [original, setOriginal] = useState<JournalSelection | null>(null);

  function navigate(next: Area) {
    setOriginal(null);
    if (next === "sheets") setVisitedSheets(true);
    setArea(next);
  }

  return (
    <>
      <header className="journal-masthead">
        <div className="journal-brand">
          <BookOpen size={22} aria-hidden="true" />
          高考早读复习
        </div>
        <nav className="journal-nav" aria-label="档案功能">
          {areas.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={area === tab.id}
              onClick={() => navigate(tab.id)}
            >
              {tab.name}
            </button>
          ))}
        </nav>
        <AccountMenu profile={profile} busy={busy} onLogout={onLogout} />
      </header>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {area === "journal" && (
        <Journal
          ownerId={profile.id}
          onOpen={(selection) => {
            navigate("sheets");
            setOriginal(selection);
          }}
          onAdd={() => navigate("items")}
          onPrepare={() => {
            setTomorrowRequest((n) => n + 1);
            navigate("sheets");
          }}
        />
      )}
      {area !== "journal" && (
        <h1 id="page-title" className="journal-subtitle">
          {area === "items" ? "记忆项" : "复习单"}
        </h1>
      )}
      <div hidden={area !== "items"}>
        <div className="archive-content">
          <ReviewItemForm
            ownerId={profile.id}
            disabled={busy}
            onSaved={() => setListVersion((v) => v + 1)}
          />
          <ReviewItemList
            key={listVersion}
            ownerId={profile.id}
            active={area === "items"}
          />
        </div>
      </div>
      {visitedSheets && (
        <div hidden={area !== "sheets"}>
          <ReviewSheets
            ownerId={profile.id}
            disabled={busy}
            active={area === "sheets"}
            tomorrowRequest={tomorrowRequest}
            journalOpen={original}
            onJournalBack={() => navigate("journal")}
          />
        </div>
      )}
    </>
  );
}
