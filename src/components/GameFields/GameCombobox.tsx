"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { GAME_TITLE_MAX, type UserGame } from "@/lib/games";
import styles from "@/components/MealCookingMeta/RestaurantCombobox.module.scss";

interface Props {
  value: string;
  selectedId: string | null;
  games: UserGame[];
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
  onChange: (next: { title: string; gameId: string | null }) => void;
  onSubmit?: () => void;
}

function normalize(value: string) {
  return value.trim().toLowerCase();
}

export function GameCombobox({
  value,
  selectedId,
  games,
  disabled = false,
  autoFocus = false,
  label = "Vad spelade ni?",
  onChange,
  onSubmit,
}: Props) {
  const inputId = useId();
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(autoFocus);
  const [activeIndex, setActiveIndex] = useState(0);

  const query = normalize(value);

  const filtered = useMemo(() => {
    if (!query) return games;
    return games.filter((game) => normalize(game.title).includes(query));
  }, [games, query]);

  const exactMatch = useMemo(
    () => games.find((game) => normalize(game.title) === query) ?? null,
    [games, query],
  );

  const showCreate = query.length > 0 && !exactMatch && games.length > 0;

  const options = useMemo(() => {
    const items: Array<
      | { kind: "game"; game: UserGame }
      | { kind: "create"; name: string }
    > = filtered.map((game) => ({
      kind: "game" as const,
      game,
    }));
    if (showCreate) {
      items.push({ kind: "create", name: value.trim() });
    }
    return items;
  }, [filtered, showCreate, value]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
  }, [open, query]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!autoFocus) return;
    inputRef.current?.focus();
    setOpen(true);
  }, [autoFocus]);

  const selectGame = (game: UserGame) => {
    onChange({ title: game.title, gameId: game.id });
    setOpen(false);
  };

  const selectCreate = (name: string) => {
    onChange({ title: name, gameId: null });
    setOpen(false);
  };

  const commitActive = () => {
    const option = options[activeIndex];
    if (!option) {
      if (exactMatch) {
        selectGame(exactMatch);
      } else {
        setOpen(false);
      }
      return;
    }
    if (option.kind === "game") {
      selectGame(option.game);
    } else {
      selectCreate(option.name);
    }
  };

  const onInputChange = (nextValue: string) => {
    const match = games.find(
      (game) => normalize(game.title) === normalize(nextValue),
    );
    onChange({
      title: nextValue,
      gameId: match?.id ?? null,
    });
    setOpen(true);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex((i) => (options.length === 0 ? 0 : (i + 1) % options.length));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex((i) =>
        options.length === 0 ? 0 : (i - 1 + options.length) % options.length,
      );
      return;
    }

    if (event.key === "Enter") {
      if (open) {
        event.preventDefault();
        commitActive();
        return;
      }
      if (value.trim() && onSubmit) {
        event.preventDefault();
        onSubmit();
      }
      return;
    }

    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  };

  const hint =
    games.length > 0
      ? "Sök bland sparade eller skriv ett nytt namn"
      : "Skriv vad ni spelade";

  return (
    <div className={styles.root} ref={rootRef}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
      <div
        className={[styles.inputWrap, open ? styles.inputWrapOpen : ""]
          .filter(Boolean)
          .join(" ")}
      >
        <input
          ref={inputRef}
          id={inputId}
          className={styles.input}
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && options[activeIndex]
              ? `${listboxId}-option-${activeIndex}`
              : undefined
          }
          value={value}
          onChange={(e) => onInputChange(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Sök eller skriv nytt…"
          maxLength={GAME_TITLE_MAX}
          disabled={disabled}
          autoComplete="off"
        />
        <button
          type="button"
          className={styles.chevron}
          aria-label={open ? "Stäng lista" : "Visa lista"}
          aria-expanded={open}
          tabIndex={-1}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (open) {
              setOpen(false);
            } else {
              setOpen(true);
              inputRef.current?.focus();
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      {open && !disabled ? (
        <ul
          id={listboxId}
          className={styles.listbox}
          role="listbox"
          aria-label="Sparade spel"
        >
          {options.length === 0 ? (
            <li className={styles.empty}>
              {query
                ? `Ingen träff — tryck Enter för att använda “${value.trim()}”`
                : "Inga sparade spel än"}
            </li>
          ) : (
            options.map((option, index) => {
              if (option.kind === "create") {
                return (
                  <li key="create" role="presentation">
                    <button
                      type="button"
                      id={`${listboxId}-option-${index}`}
                      role="option"
                      className={`${styles.option} ${styles.optionCreate}`}
                      aria-selected={false}
                      data-active={index === activeIndex}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectCreate(option.name)}
                    >
                      <span>
                        <span className={styles.createLabel}>Lägg till </span>
                        <span className={styles.createName}>
                          “{option.name}”
                        </span>
                      </span>
                    </button>
                  </li>
                );
              }

              const selected = option.game.id === selectedId;
              return (
                <li key={option.game.id} role="presentation">
                  <button
                    type="button"
                    id={`${listboxId}-option-${index}`}
                    role="option"
                    className={styles.option}
                    aria-selected={selected}
                    data-active={index === activeIndex}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectGame(option.game)}
                  >
                    {option.game.icon} {option.game.title}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      ) : null}

      <p className={styles.hint}>{hint}</p>
    </div>
  );
}
