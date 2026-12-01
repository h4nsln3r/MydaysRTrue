"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  deleteJournalEntryAction,
  reorderJournalEntriesAction,
  updateJournalEntryAction,
} from "@/app/(app)/journal-actions";
import { Button } from "@/components/Button/Button";
import { Card } from "@/components/Card/Card";
import { Input } from "@/components/Input/Input";
import { useSyncNavPending } from "@/components/NavProgress/NavProgress";
import { formatTime } from "@/lib/date";
import { foodMacroInput } from "@/lib/meal-log";
import {
  JOURNAL_SOURCE_LABEL,
  buildJournalNarrative,
  type DailyJournal,
  type JournalDisplayEntry,
} from "@/lib/journal";
import styles from "./JournalDaySection.module.scss";

interface Props {
  date: string;
  journal: DailyJournal;
}

export function JournalDaySection({ date, journal }: Props) {
  const router = useRouter();
  const [showDetails, setShowDetails] = useState(false);
  const [entries, setEntries] = useState(journal.entries);
  const [narrative, setNarrative] = useState(journal.narrative);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [reorderBusy, setReorderBusy] = useState(false);

  useSyncNavPending(pending || reorderBusy, journal);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 6 },
    }),
  );

  useEffect(() => {
    setEntries(journal.entries);
    setNarrative(journal.narrative);
  }, [journal]);

  const persistOrder = (next: JournalDisplayEntry[]) => {
    if (reorderBusy) return;

    const previousEntries = entries;
    const previousNarrative = narrative;
    setEntries(next);
    setNarrative(buildJournalNarrative(next));
    setError(null);
    setReorderBusy(true);

    startTransition(async () => {
      const res = await reorderJournalEntriesAction({
        localDate: date,
        orderedIds: next.map((entry) => entry.id),
      });
      if (!res.ok) {
        setError(res.error ?? "Kunde inte ändra ordning.");
        setEntries(previousEntries);
        setNarrative(previousNarrative);
        setReorderBusy(false);
        return;
      }
      router.refresh();
      setReorderBusy(false);
    });
  };

  const moveEntry = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= entries.length || reorderBusy) return;

    const next = [...entries];
    const tmp = next[index];
    next[index] = next[nextIndex];
    next[nextIndex] = tmp;
    persistOrder(next);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || reorderBusy) return;

    const oldIndex = entries.findIndex((entry) => entry.id === active.id);
    const newIndex = entries.findIndex((entry) => entry.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    persistOrder(arrayMove(entries, oldIndex, newIndex));
  };

  const onBodySaved = (id: string, body: string) => {
    const next = entries.map((entry) =>
      entry.id === id
        ? {
            ...entry,
            body,
            customBody:
              entry.source === "manual" ||
              entry.source === "meal" ||
              entry.source === "snack" ||
              entry.source === "intake"
                ? entry.customBody
                : true,
          }
        : entry,
    );
    setEntries(next);
    setNarrative(buildJournalNarrative(next));
  };

  return (
    <section className={styles.section}>
      <header className={styles.header}>
        <div className={styles.headerText}>
          <h2 className={styles.title}>Dagbok</h2>
          <p className={styles.subtitle}>
            {narrative
              ? "Din dag i löpande text"
              : "Skriv anteckningar — gym, jobb och uppgifter vävs in automatiskt."}
          </p>
        </div>
        <span className={styles.badge} aria-hidden>
          📓
        </span>
      </header>

      <div className={styles.columns}>
        {narrative ? (
          <Card className={styles.narrativeCard}>
            <p className={styles.narrative}>{narrative}</p>
          </Card>
        ) : (
          <Card className={styles.emptyCard}>
            <p className={styles.emptyText}>
              Inga händelser ännu. Logga gym, jobb start/slut eller skriv en egen
              anteckning — då formas dagboken som en sammanhängande text.
            </p>
          </Card>
        )}

        {entries.length > 0 ? (
          <div
            className={[styles.detailsWrap, showDetails ? styles.detailsOpen : ""]
              .filter(Boolean)
              .join(" ")}
          >
            <button
              type="button"
              className={styles.detailsToggle}
              onClick={() => setShowDetails((v) => !v)}
              aria-expanded={showDetails}
            >
              {showDetails ? "Dölj detaljer" : `Visa detaljer (${entries.length})`}
            </button>
            <div className={styles.detailsBody}>
              <p className={styles.reorderHint}>
                Dra ⠿ eller använd pilarna för att ändra ordningen i dagboken.
              </p>
              <DndContext
                id={`journal-details-dnd-${date}`}
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={entries.map((entry) => entry.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <ol className={styles.timeline}>
                    {entries.map((entry, index) => (
                      <JournalEntryRow
                        key={entry.id}
                        entry={entry}
                        date={date}
                        index={index}
                        total={entries.length}
                        pending={pending || reorderBusy}
                        onMoveUp={() => moveEntry(index, -1)}
                        onMoveDown={() => moveEntry(index, 1)}
                        onBodySaved={onBodySaved}
                      />
                    ))}
                  </ol>
                </SortableContext>
              </DndContext>
            </div>
          </div>
        ) : null}
      </div>

      {error ? <p className={styles.error}>{error}</p> : null}
    </section>
  );
}

interface JournalEntryRowProps {
  entry: JournalDisplayEntry;
  date: string;
  index: number;
  total: number;
  pending: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onBodySaved: (id: string, body: string) => void;
}

function JournalEntryRow({
  entry,
  date,
  index,
  total,
  pending,
  onMoveUp,
  onMoveDown,
  onBodySaved,
}: JournalEntryRowProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(entry.body);
  const [calories, setCalories] = useState(foodMacroInput(entry.calories));
  const [protein, setProtein] = useState(foodMacroInput(entry.proteinG));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rowPending, startTransition] = useTransition();

  useEffect(() => {
    setBody(entry.body);
    setCalories(foodMacroInput(entry.calories));
    setProtein(foodMacroInput(entry.proteinG));
  }, [entry.body, entry.calories, entry.proteinG]);

  useSyncNavPending(rowPending, entry.body);

  const save = () => {
    setError(null);
    startTransition(async () => {
      const res = await updateJournalEntryAction({
        id: entry.id,
        body,
        localDate: date,
        source: entry.source,
        ...(entry.tracksMacros ? { calories, protein } : {}),
      });
      if (!res.ok) {
        setError(res.error ?? "Kunde inte spara.");
        return;
      }
      const trimmed = body.trim();
      onBodySaved(entry.id, trimmed);
      setBody(trimmed);
      setEditing(false);
      router.refresh();
    });
  };

  const remove = () => {
    setError(null);
    startTransition(async () => {
      const res = await deleteJournalEntryAction(entry.id);
      if (!res.ok) {
        setError(res.error ?? "Kunde inte ta bort.");
        setConfirmDelete(false);
        return;
      }
      router.refresh();
    });
  };

  const sourceLabel = JOURNAL_SOURCE_LABEL[entry.source];
  const busy = pending || rowPending;
  const sortable = useSortable({
    id: entry.id,
    disabled: busy || total < 2,
  });
  const sortableStyle = {
    transform: CSS.Transform.toString(sortable.transform),
    transition: sortable.transition,
  };

  return (
    <li
      ref={sortable.setNodeRef}
      style={sortableStyle}
      className={[
        styles.entry,
        entry.editable ? styles.entryManual : styles.entryAuto,
        sortable.isDragging ? styles.entryDragging : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className={styles.reorderControls}>
        <button
          type="button"
          className={styles.dragHandle}
          aria-label={`Dra ${entry.title}`}
          title="Dra för att ändra ordning"
          disabled={busy || total < 2}
          {...sortable.attributes}
          {...sortable.listeners}
        >
          ⠿
        </button>
        <button
          type="button"
          className={styles.reorderBtn}
          onClick={onMoveUp}
          disabled={busy || index === 0}
          aria-label={`Flytta upp ${entry.title}`}
          title="Flytta upp"
        >
          ↑
        </button>
        <button
          type="button"
          className={styles.reorderBtn}
          onClick={onMoveDown}
          disabled={busy || index === total - 1}
          aria-label={`Flytta ner ${entry.title}`}
          title="Flytta ner"
        >
          ↓
        </button>
      </div>

      <div className={styles.entryRail} aria-hidden>
        <span className={styles.entryDot} />
      </div>

      <div className={styles.entryBody}>
        <div className={styles.entryMeta}>
          <span className={styles.entryIcon} aria-hidden>
            {entry.icon}
          </span>
          <span className={styles.entryTitle}>{entry.title}</span>
          <span className={styles.entrySource}>{sourceLabel}</span>
          <time className={styles.entryTime} dateTime={entry.at}>
            {formatTime(entry.at)}
          </time>
        </div>

        {editing ? (
          <div className={styles.editBlock}>
            <textarea
              className={styles.textarea}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              maxLength={2000}
              disabled={busy}
            />
            {entry.tracksMacros ? (
              <div className={styles.macroRow}>
                <Input
                  label="Kalorier"
                  type="number"
                  min={0}
                  max={20000}
                  step={1}
                  inputMode="numeric"
                  value={calories}
                  onChange={(e) => setCalories(e.target.value)}
                  placeholder="0"
                  suffix="kcal"
                  disabled={busy}
                />
                <Input
                  label="Protein"
                  type="number"
                  min={0}
                  max={1000}
                  step={1}
                  inputMode="numeric"
                  value={protein}
                  onChange={(e) => setProtein(e.target.value)}
                  placeholder="0"
                  suffix="g"
                  disabled={busy}
                />
              </div>
            ) : null}
            {error ? <p className={styles.error}>{error}</p> : null}
            <div className={styles.entryActions}>
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => {
                  setEditing(false);
                  setBody(entry.body);
                  setCalories(foodMacroInput(entry.calories));
                  setProtein(foodMacroInput(entry.proteinG));
                  setError(null);
                }}
                disabled={busy}
              >
                Avbryt
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={save}
                loading={rowPending}
                disabled={!body.trim()}
              >
                Spara
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className={styles.entryText}>{entry.body || "—"}</p>
            {error ? <p className={styles.error}>{error}</p> : null}
            <div className={styles.entryActions}>
              {confirmDelete ? (
                <>
                  <span className={styles.confirmLabel}>Ta bort?</span>
                  <button
                    type="button"
                    className={styles.linkBtnDanger}
                    onClick={remove}
                    disabled={busy}
                  >
                    Ja
                  </button>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={() => setConfirmDelete(false)}
                    disabled={busy}
                  >
                    Nej
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={() => setEditing(true)}
                    disabled={busy}
                  >
                    Redigera
                  </button>
                  {entry.editable ? (
                    <button
                      type="button"
                      className={styles.linkBtnDanger}
                      onClick={() => setConfirmDelete(true)}
                      disabled={busy}
                    >
                      Ta bort
                    </button>
                  ) : (
                    <span className={styles.autoTag}>Automatisk</span>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </li>
  );
}
