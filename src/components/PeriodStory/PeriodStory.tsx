"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import {
  addPeriodStoryAdditionAction,
  deletePeriodStoryAdditionAction,
  writePeriodStoryAction,
} from "@/app/(app)/period-story-actions";
import type { PeriodStoryAddition, PeriodStoryView } from "@/lib/period-story";
import styles from "./PeriodStory.module.scss";

interface Props {
  view: PeriodStoryView;
}

export function PeriodStory({ view }: Props) {
  const router = useRouter();
  const [writePending, startWrite] = useTransition();
  const [savePending, startSave] = useTransition();
  const [body, setBody] = useState(view.body);
  const [writtenLabel, setWrittenLabel] = useState(view.writtenLabel);
  const [stale, setStale] = useState(view.stale);
  const [additions, setAdditions] = useState<PeriodStoryAddition[]>(view.additions);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const syncKey = [
    view.scope,
    view.periodStart,
    view.body ?? "",
    view.writtenLabel ?? "",
    view.stale ? "1" : "0",
    view.note ?? "",
    view.additions.map((item) => item.id).join(","),
  ].join("|");
  const [seenKey, setSeenKey] = useState(syncKey);

  if (seenKey !== syncKey) {
    setSeenKey(syncKey);
    setBody(view.body);
    setWrittenLabel(view.writtenLabel);
    setStale(view.stale);
    setAdditions(view.additions);
    setError(null);
  }

  function onWrite() {
    setError(null);
    startWrite(async () => {
      const result = await writePeriodStoryAction(view.scope, view.periodStart);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setBody(result.body);
      setWrittenLabel(result.writtenLabel);
      setStale(false);
      router.refresh();
    });
  }

  function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || savePending) return;
    setError(null);
    startSave(async () => {
      const result = await addPeriodStoryAdditionAction(view.scope, view.periodStart, text);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setAdditions((current) => [...current, { id: result.id, body: result.body }]);
      setDraft("");
      setStale(body != null);
      router.refresh();
    });
  }

  function onDelete(id: string) {
    setError(null);
    startSave(async () => {
      const result = await deletePeriodStoryAdditionAction(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setAdditions((current) => current.filter((item) => item.id !== id));
      setStale(body != null);
      router.refresh();
    });
  }

  const paragraphs = (body ?? "")
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const pending = writePending || savePending;

  return (
    <section className={styles.wrap} aria-label={view.title}>
      <header className={styles.header}>
        <h2 className={styles.title}>{view.title}</h2>
        <span className={styles.kicker}>{view.kicker}</span>
      </header>

      {paragraphs.length > 0 ? (
        <div className={styles.body}>
          {paragraphs.map((paragraph, index) => (
            <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>
          ))}
        </div>
      ) : view.canWrite ? (
        <p className={styles.lead}>
          En kort text om vad som hänt, hur du mått och hur perioden funkat.
        </p>
      ) : null}

      {writtenLabel && paragraphs.length > 0 ? (
        <p className={styles.meta}>{writtenLabel}</p>
      ) : null}
      {stale && paragraphs.length > 0 ? (
        <p className={styles.stale}>Dagboken har ändrats sedan den här texten skrevs.</p>
      ) : null}
      {view.note ? <p className={styles.note}>{view.note}</p> : null}
      {error ? <p className={styles.error}>{error}</p> : null}

      {view.canAdd ? (
        <div className={styles.extras}>
          {additions.length > 0 ? (
            <ul className={styles.extraList}>
              {additions.map((item) => (
                <li key={item.id} className={styles.extraItem}>
                  <span>{item.body}</span>
                  <button
                    type="button"
                    className={styles.remove}
                    onClick={() => onDelete(item.id)}
                    disabled={pending}
                    aria-label={`Ta bort ${item.body}`}
                  >
                    Ta bort
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <form className={styles.form} onSubmit={onAdd}>
            <label className={styles.fieldLabel} htmlFor={`story-add-${view.scope}-${view.periodStart}`}>
              Saknas något?
            </label>
            <div className={styles.formRow}>
              <input
                id={`story-add-${view.scope}-${view.periodStart}`}
                className={styles.input}
                value={draft}
                maxLength={200}
                placeholder="Skriv det som ska med"
                onChange={(event) => setDraft(event.target.value)}
                disabled={pending}
              />
              <button type="submit" className={styles.action} disabled={pending || draft.trim().length === 0}>
                {savePending ? "Sparar…" : "Lägg till"}
              </button>
            </div>
            <p className={styles.hint}>Det du lägger till vävs in nästa gång texten skrivs.</p>
          </form>
        </div>
      ) : null}

      {view.canWrite ? (
        <button type="button" className={styles.action} onClick={onWrite} disabled={pending}>
          {writePending ? "Skriver…" : paragraphs.length > 0 ? "Skriv om" : "Skriv sammanställning"}
        </button>
      ) : null}
    </section>
  );
}
