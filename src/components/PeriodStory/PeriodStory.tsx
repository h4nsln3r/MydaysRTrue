"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { writePeriodStoryAction } from "@/app/(app)/period-story-actions";
import type { PeriodStoryView } from "@/lib/period-story";
import styles from "./PeriodStory.module.scss";

interface Props {
  view: PeriodStoryView;
}

export function PeriodStory({ view }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [body, setBody] = useState(view.body);
  const [writtenLabel, setWrittenLabel] = useState(view.writtenLabel);
  const [stale, setStale] = useState(view.stale);
  const [error, setError] = useState<string | null>(null);
  const syncKey = [
    view.scope,
    view.periodStart,
    view.body ?? "",
    view.writtenLabel ?? "",
    view.stale ? "1" : "0",
    view.note ?? "",
  ].join("|");
  const [seenKey, setSeenKey] = useState(syncKey);

  if (seenKey !== syncKey) {
    setSeenKey(syncKey);
    setBody(view.body);
    setWrittenLabel(view.writtenLabel);
    setStale(view.stale);
    setError(null);
  }

  function onWrite() {
    setError(null);
    startTransition(async () => {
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

  const paragraphs = (body ?? "")
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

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

      {view.canWrite ? (
        <button type="button" className={styles.action} onClick={onWrite} disabled={pending}>
          {pending ? "Skriver…" : paragraphs.length > 0 ? "Skriv om" : "Skriv sammanställning"}
        </button>
      ) : null}
    </section>
  );
}
