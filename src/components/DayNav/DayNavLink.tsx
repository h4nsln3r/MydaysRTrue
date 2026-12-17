"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import { useDayBrowse } from "@/app/(app)/day-view/DayBrowse";
import styles from "./DayNav.module.scss";

interface Props {
  href: string;
  label: string;
  direction: "prev" | "next";
  children: ReactNode;
}

export function DayNavLink({ href, label, direction, children }: Props) {
  const { direction: active, navigate } = useDayBrowse();
  const pending = active === direction;

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(href, direction);
  };

  return (
    <Link
      href={href}
      className={[styles.navBtn, pending ? styles.navBtnPending : ""]
        .filter(Boolean)
        .join(" ")}
      aria-label={pending ? "Laddar dagen" : label}
      aria-busy={pending || undefined}
      onClick={onClick}
    >
      {pending ? <span className={styles.navSpinner} aria-hidden /> : children}
    </Link>
  );
}
