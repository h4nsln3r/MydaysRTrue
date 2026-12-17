"use client";

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import barStyles from "@/components/NavProgress/NavProgress.module.scss";

type Direction = "prev" | "next";

interface DayBrowseContextValue {
  direction: Direction | null;
  navigate: (href: string, direction: Direction) => void;
}

const DayBrowseContext = createContext<DayBrowseContextValue | null>(null);

export function useDayBrowse() {
  const ctx = useContext(DayBrowseContext);
  if (!ctx) {
    throw new Error("useDayBrowse must be used within DayBrowseProvider");
  }
  return ctx;
}

export function DayBrowseProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [direction, setDirection] = useState<Direction | null>(null);

  const navigate = useCallback(
    (href: string, next: Direction) => {
      flushSync(() => setDirection(next));
      startTransition(() => {
        router.push(href);
      });
    },
    [router],
  );

  return (
    <DayBrowseContext.Provider value={{ direction, navigate }}>
      {direction ? (
        <div
          className={[barStyles.bar, barStyles.active].filter(Boolean).join(" ")}
          aria-hidden
        />
      ) : null}
      {direction ? (
        <p className={barStyles.status} role="status" aria-live="polite">
          Laddar dagen
        </p>
      ) : null}
      {children}
    </DayBrowseContext.Provider>
  );
}

/** Hides stale heading text while the next day is loading. */
export function DayBrowseSlot({ children }: { children: ReactNode }) {
  const { direction } = useDayBrowse();
  if (direction) return null;
  return children;
}

export function DayBrowseContent({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
  const { direction } = useDayBrowse();
  if (!direction) return children;
  return <div aria-busy="true">{fallback}</div>;
}
