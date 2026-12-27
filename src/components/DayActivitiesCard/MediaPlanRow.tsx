"use client";

import { useTransition } from "react";
import { setHabitEnabledAction } from "@/app/(app)/actions";
import {
  skipDayPlanItemAction,
  unskipDayPlanItemAction,
} from "@/app/(app)/day-plan-actions";
import { MediaDayLogging } from "@/components/MediaDayLogging/MediaDayLogging";
import { MediaItemReview } from "@/components/MediaItemReview/MediaItemReview";
import type { DayPlanItem } from "@/lib/day-plan";
import { hasMediaDayActivity, mediaDaySummary } from "@/lib/media";
import type { PlanSortableProps } from "./usePlanSortable";
import styles from "@/components/WeeklyTasksDayCard/WeeklyTasksDayCard.module.scss";
import mediaStyles from "./MediaPlanRow.module.scss";
import { PlanCadenceBadge } from "@/components/PlanCadenceBadge/PlanCadenceBadge";

interface RowProps extends PlanSortableProps {
  item: Extract<DayPlanItem, { kind: "media" }>;
  date: string;
  expanded: boolean;
  busy: boolean;
  pending: boolean;
  onToggleExpand: () => void;
  onError: (msg: string | null) => void;
  onPendingKey: (active: boolean) => void;
  /** Refresh data without collapsing the row (so more titles can be logged). */
  onRefresh: () => void;
  planningMode?: boolean;
}

export function MediaPlanRow(props: RowProps) {
  const {
    item,
    date,
    expanded,
    busy,
    pending,
    onToggleExpand,
    onError,
    onPendingKey,
    onRefresh,
    planningMode = false,
  } = props;

  const media = item.media;
  const done = hasMediaDayActivity(
    media.dayLogs,
    media.otherLogs,
    media.cinemaVisits,
  );
  const skipped = item.skipped && !done;
  const detail = skipped
    ? "Struken"
    : mediaDaySummary(
        media.loggedToday,
        media.otherLogs,
        media.cinemaVisits,
      );
  const yearHref = `/year?y=${media.year}&view=plan`;
  const [, startTransition] = useTransition();

  const toggleSkip = () => {
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = skipped
        ? await unskipDayPlanItemAction({
            localDate: date,
            itemKey: item.itemKey,
          })
        : await skipDayPlanItemAction({
            localDate: date,
            itemKey: item.itemKey,
          });
      if (!res.ok) onError(res.error ?? "Kunde inte uppdatera.");
      onPendingKey(false);
      onRefresh();
    });
  };

  const disableHabit = () => {
    if (!item.habitId) return;
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await setHabitEnabledAction({
        habitId: item.habitId,
        enabled: false,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte stänga av.");
      onPendingKey(false);
      onRefresh();
    });
  };

  const accent = item.accent;
  const icon = item.icon;
  const label = item.label;

  return (
    <li
      ref={props.sortableRef}
      style={props.sortableStyle}
      className={[
        styles.task,
        styles.taskDraggable,
        done ? styles.taskDone : "",
        skipped ? styles.taskSkipped : "",
        busy ? styles.taskBusy : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <PlanCadenceBadge cadence="daily" done={done} corner />
      {props.dragHandle}
      <span className={styles.taskIcon} aria-hidden style={{ borderColor: accent }}>
        {icon}
      </span>
      <button
        type="button"
        className={[
          styles.checkBtn,
          done ? styles.checkBtnDone : "",
          skipped ? styles.checkBtnSkipped : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label={done ? "Klart" : skipped ? "Struken" : "Logga"}
        onClick={onToggleExpand}
        disabled={pending}
      >
        {done ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M5 12.5 10 17.5 19 7.5"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : skipped ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M6 6l12 12M18 6 6 18"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <span aria-hidden />
        )}
      </button>

      <button
        type="button"
        className={styles.taskBody}
        onClick={onToggleExpand}
        aria-expanded={expanded}
        disabled={pending}
      >
        <span className={styles.taskMeta}>
          <span className={styles.taskTitle}>{label}</span>
          {detail ? <span className={styles.taskDetail}>{detail}</span> : null}
        </span>
        <span
            className={[styles.chevron, expanded ? styles.chevronUp : ""]
              .filter(Boolean)
              .join(" ")}
            aria-hidden
          >
            ▾
          </span>
      </button>

      {expanded ? (
        <div className={styles.taskActions}>
          {planningMode ? null : (
            <MediaDayLogging
              date={date}
              media={media}
              yearHref={yearHref}
              variant="plan"
              pending={pending && busy}
              onError={onError}
              onPendingChange={onPendingKey}
              onDone={onRefresh}
            />
          )}

          {!planningMode && done
            ? media.loggedToday.map(({ item: loggedItem }) =>
                loggedItem.completed &&
                loggedItem.rating == null &&
                !(loggedItem.note?.trim() ?? "") ? (
                  <MediaItemReview
                    key={loggedItem.id}
                    itemId={loggedItem.id}
                    kind={loggedItem.kind}
                    note={loggedItem.note}
                    rating={loggedItem.rating}
                    completedOn={loggedItem.completedOn ?? loggedItem.lastActivityDate}
                    compact
                    onDismiss={onRefresh}
                  />
                ) : null,
              )
            : null}

          {!done ? (
            <button
              type="button"
              className={styles.undoBtn}
              onClick={toggleSkip}
              disabled={pending}
            >
              {skipped ? "Ångra strykning" : "Stryk"}
            </button>
          ) : null}

          {!planningMode && !done && item.habitId ? (
            <button
              type="button"
              className={mediaStyles.disableBtn}
              onClick={disableHabit}
              disabled={pending}
            >
              Stäng av i dagens plan
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
