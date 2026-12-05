import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { saveReviewItems } from "../services/reviewItems";

type Mode = "description" | "words";

interface PendingSubmission {
  signature: string;
  entries: { id: string; description: string }[];
}

interface FormProps {
  ownerId: string;
  disabled: boolean;
  onSaved: () => void;
}

export default function ReviewItemForm({
  ownerId,
  disabled,
  onSaved,
}: FormProps) {
  const [mode, setMode] = useState<Mode>("description");
  const [drafts, setDrafts] = useState({ description: "", words: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const submitting = useRef(false);
  const pending = useRef<Partial<Record<Mode, PendingSubmission>>>({});
  const isWords = mode === "words";
  const draft = drafts[mode];

  function selectMode(value: Mode) {
    setMode(value);
    setError("");
    setFeedback("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || disabled) return;
    const descriptions = isWords
      ? draft
          .split(/\r\n|[\r\n]/u)
          .map((line) => line.trim())
          .filter(Boolean)
      : [draft.trim()].filter(Boolean);
    if (!descriptions.length) {
      setError(isWords ? "请输入至少一个单词。" : "请输入要记忆的描述。");
      return;
    }

    submitting.current = true;
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      const signature = JSON.stringify(descriptions);
      // 未收到保存确认时，原样重试沿用同一批标识。
      let request = pending.current[mode];
      if (request?.signature !== signature) {
        request = {
          signature,
          entries: descriptions.map((description) => ({
            id: crypto.randomUUID(),
            description,
          })),
        };
        pending.current[mode] = request;
      }
      const saved = await saveReviewItems(ownerId, request.entries);
      delete pending.current[mode];
      setDrafts((old) => ({ ...old, [mode]: "" }));
      setFeedback(
        `已保存 ${saved.length} 项，首次复习日期为 ${saved[0].dueOn}。`,
      );
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "暂时无法保存，请重试。",
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="entry-heading">
      <h2 id="entry-heading" className="section-title">
        新增记忆项
      </h2>
      <form onSubmit={submit} aria-busy={saving}>
        <fieldset className="entry-modes" disabled={saving || disabled}>
          <legend className="sr-only">录入方式</legend>
          <label>
            <input
              type="radio"
              name="entry-mode"
              checked={!isWords}
              onChange={() => selectMode("description")}
            />
            <span>知识点 / 自定义</span>
          </label>
          <label>
            <input
              type="radio"
              name="entry-mode"
              checked={isWords}
              onChange={() => selectMode("words")}
            />
            <span>英语词表</span>
          </label>
        </fieldset>
        <div className="field entry-field">
          <label htmlFor="entry-text">
            {isWords ? "单词（每行一个）" : "记忆项描述"}
          </label>
          <textarea
            id="entry-text"
            rows={4}
            value={draft}
            disabled={saving || disabled}
            placeholder={
              isWords ? "abandon\nretain" : "例如：导数的链式法则公式"
            }
            onChange={(event) => {
              setDrafts({ ...drafts, [mode]: event.target.value });
              setError("");
              setFeedback("");
            }}
          />
        </div>
        {error && (
          <p className="entry-feedback error-message" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="primary-button save-button"
          disabled={saving || disabled}
        >
          {saving ? "正在保存…" : "保存记忆项"}
        </button>
        {feedback && (
          <p className="entry-feedback" role="status">
            {feedback}
          </p>
        )}
      </form>
    </section>
  );
}
