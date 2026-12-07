import { useEffect, useState } from "react";
import { listReviewItems } from "../services/reviewItems";
import type { ReviewItemProgress } from "../services/reviewItems";

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: ReviewItemProgress[]; hasMore: boolean };

export default function ReviewItemList({
  ownerId,
  active,
}: {
  ownerId: string;
  active: boolean;
}) {
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [list, setList] = useState<ListState>({ status: "loading" });

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") setRefresh((n) => n + 1);
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setList({ status: "loading" });
    listReviewItems(ownerId, page).then(
      ({ items, hasMore }) => {
        if (current) setList({ status: "ready", items, hasMore });
      },
      (cause: unknown) => {
        if (current)
          setList({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "读取记忆项失败，请重试。",
          });
      },
    );
    return () => {
      current = false;
    };
  }, [ownerId, active, page, refresh]);

  return (
    <section className="archive-list" aria-labelledby="items-heading">
      <h2 id="items-heading" className="section-title">
        已录记忆项
      </h2>
      {list.status === "loading" && (
        <p className="list-note" role="status">
          正在读取记忆项…
        </p>
      )}
      {list.status === "error" && (
        <>
          <p className="error-message" role="alert">
            {list.message}
          </p>
          <button
            type="button"
            className="list-button"
            onClick={() => setRefresh((n) => n + 1)}
          >
            重新读取
          </button>
        </>
      )}
      {list.status === "ready" && (
        <>
          {list.items.length ? (
            <ul className="item-list">
              {list.items.map((item) => (
                <li key={item.id}>
                  <p>{item.description}</p>
                  <div>
                    已复习 {item.reviewCount} 次 · 下次复习{" "}
                    <time dateTime={item.dueOn}>{item.dueOn}</time>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="list-note">
              {page === 0 ? "还没有记忆项。" : "本页没有记忆项。"}
            </p>
          )}
          {(page > 0 || list.hasMore) && (
            <nav className="list-pagination" aria-label="记忆项翻页">
              <button
                type="button"
                className="list-button"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                上一页
              </button>
              <span>第 {page + 1} 页</span>
              <button
                type="button"
                className="list-button"
                disabled={!list.hasMore}
                onClick={() => setPage(page + 1)}
              >
                下一页
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
