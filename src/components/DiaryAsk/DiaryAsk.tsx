"use client";

import { useState, useTransition, type FormEvent } from "react";

import {
  askDiaryAction,
  deleteDiaryAnswerAction,
  saveDiaryAnswerAction,
  suggestDiaryQuestionAction,
} from "@/app/(app)/diary-ask-actions";
import { DIARY_QUESTION_MAX, type SavedDiaryAnswer } from "@/lib/diary-ask";
import styles from "./DiaryAsk.module.scss";

interface Props {
  saved: SavedDiaryAnswer[];
  tableMissing: boolean;
}

export function DiaryAsk({ saved, tableMissing }: Props) {
  const [askPending, startAsk] = useTransition();
  const [retryPending, startRetry] = useTransition();
  const [suggestPending, startSuggest] = useTransition();
  const [savePending, startSave] = useTransition();
  const [savingCurrent, setSavingCurrent] = useState(false);
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [items, setItems] = useState(saved);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const savedKey = saved.map((item) => item.id).join(",");
  const [seenKey, setSeenKey] = useState(savedKey);

  if (seenKey !== savedKey) {
    setSeenKey(savedKey);
    setItems(saved);
  }

  const pending = askPending || retryPending || suggestPending || savePending;
  const paragraphs = (answer ?? "")
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const alreadySaved = Boolean(
    savedId && items.some((item) => item.id === savedId),
  );

  function onSuggest() {
    if (pending) return;
    setError(null);
    const avoid = [...suggested, question.trim()].filter((item) => item.length >= 2).slice(-8);
    startSuggest(async () => {
      const result = await suggestDiaryQuestionAction(avoid);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setQuestion(result.question);
      setSuggested((current) => [...current, result.question].slice(-8));
    });
  }

  function onAsk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (text.length < 2 || pending) return;
    setError(null);
    startAsk(async () => {
      const result = await askDiaryAction(text);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setAsked(result.question);
      setAnswer(result.answer);
      setSavedId(null);
    });
  }

  function onSave() {
    if (!asked || !answer || pending || alreadySaved) return;
    setError(null);
    setSavingCurrent(true);
    startSave(async () => {
      const result = await saveDiaryAnswerAction(asked, answer);
      setSavingCurrent(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSavedId(result.item.id);
      setItems((current) => [result.item, ...current.filter((item) => item.id !== result.item.id)]);
    });
  }

  function onAskAgain(item: SavedDiaryAnswer) {
    if (pending) return;
    setError(null);
    setRetryingId(item.id);
    startRetry(async () => {
      const askedResult = await askDiaryAction(item.question);
      if (!askedResult.ok) {
        setRetryingId(null);
        setError(askedResult.error);
        return;
      }
      const savedResult = await saveDiaryAnswerAction(askedResult.question, askedResult.answer);
      setRetryingId(null);
      if (!savedResult.ok) {
        setAsked(askedResult.question);
        setAnswer(askedResult.answer);
        setSavedId(null);
        setError(savedResult.error);
        return;
      }
      setAsked(savedResult.item.question);
      setAnswer(savedResult.item.answer);
      setSavedId(savedResult.item.id);
      setItems((current) => [savedResult.item, ...current]);
    });
  }

  function onDelete(id: string) {
    setError(null);
    startSave(async () => {
      const result = await deleteDiaryAnswerAction(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setItems((current) => current.filter((item) => item.id !== id));
      if (savedId === id) setSavedId(null);
    });
  }

  return (
    <div className={styles.stack}>
      <section className={styles.panel} aria-label="Fråga dagboken">
        <form className={styles.form} onSubmit={onAsk}>
          <label className={styles.label} htmlFor="diary-question">
            Fråga
          </label>
          <textarea
            id="diary-question"
            className={styles.question}
            value={question}
            maxLength={DIARY_QUESTION_MAX}
            rows={3}
            placeholder="Skriv en fråga, eller be om ett förslag."
            onChange={(event) => setQuestion(event.target.value)}
            disabled={pending}
          />
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.action}
              onClick={onSuggest}
              disabled={pending}
            >
              {suggestPending ? "Hittar ett förslag…" : "Föreslå en fråga"}
            </button>
            <button
              type="submit"
              className={styles.action}
              disabled={pending || question.trim().length < 2}
            >
              {askPending ? "Läser dagboken…" : "Fråga"}
            </button>
          </div>
        </form>

        {paragraphs.length > 0 ? (
          <div className={styles.answer}>
            {asked ? <p className={styles.asked}>{asked}</p> : null}
            {paragraphs.map((paragraph, index) => (
              <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>
            ))}
            {tableMissing ? (
              <p className={styles.note}>Sparade svar är inte kopplade till databasen än.</p>
            ) : (
              <button
                type="button"
                className={styles.action}
                onClick={onSave}
                disabled={pending || alreadySaved}
              >
                {alreadySaved ? "Sparat" : savingCurrent ? "Sparar…" : "Spara svaret"}
              </button>
            )}
          </div>
        ) : null}

        {error ? <p className={styles.error}>{error}</p> : null}
      </section>

      <section className={styles.panel} aria-label="Sparade svar">
        <header className={styles.header}>
          <h2 className={styles.title}>Sparade svar</h2>
          <span className={styles.kicker}>{items.length === 0 ? "Inga än" : String(items.length)}</span>
        </header>
        {items.length === 0 ? (
          <p className={styles.note}>När du sparar ett svar hamnar det här.</p>
        ) : (
          <ul className={styles.list}>
            {items.map((item) => (
              <SavedAnswer
                key={item.id}
                item={item}
                pending={pending}
                retrying={retryingId === item.id}
                onAskAgain={onAskAgain}
                onDelete={onDelete}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SavedAnswer({
  item,
  pending,
  retrying,
  onAskAgain,
  onDelete,
}: {
  item: SavedDiaryAnswer;
  pending: boolean;
  retrying: boolean;
  onAskAgain: (item: SavedDiaryAnswer) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const paragraphs = item.answer
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <li className={styles.item}>
      <button
        type="button"
        className={styles.itemButton}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={styles.itemQuestion}>{item.question}</span>
        <span className={styles.kicker}>{item.savedLabel}</span>
      </button>
      <div className={styles.itemActions}>
        <button
          type="button"
          className={styles.itemAction}
          onClick={() => onAskAgain(item)}
          disabled={pending}
        >
          {retrying ? "Läser dagboken…" : "Fråga igen"}
        </button>
        <button
          type="button"
          className={styles.remove}
          onClick={() => onDelete(item.id)}
          disabled={pending}
        >
          Ta bort
        </button>
      </div>
      {open ? (
        <div className={styles.itemBody}>
          {paragraphs.map((paragraph, index) => (
            <p key={`${item.id}-${index}`}>{paragraph}</p>
          ))}
        </div>
      ) : null}
    </li>
  );
}
