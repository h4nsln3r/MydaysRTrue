"use client";

import { Input } from "@/components/Input/Input";
import {
  GAME_KIND_ICON,
  GAME_KIND_LABEL,
  GAME_KINDS,
  GAME_LOCATION_MAX,
  gamesOfKind,
  type GameKind,
  type GameSessionDraft,
  type UserGame,
} from "@/lib/games";
import { GameCombobox } from "./GameCombobox";
import styles from "./GameFields.module.scss";

interface Props {
  games: UserGame[];
  value: GameSessionDraft;
  onChange: (next: GameSessionDraft) => void;
  disabled?: boolean;
  titleLabel?: string;
}

export function GameFields({
  games,
  value,
  onChange,
  disabled = false,
  titleLabel = "Vad spelade ni?",
}: Props) {
  const saved = value.kind ? gamesOfKind(games, value.kind) : [];

  const pickKind = (kind: GameKind) => {
    if (value.kind === kind) return;
    onChange({
      kind,
      title: "",
      location: value.location,
      gameId: null,
    });
  };

  return (
    <div className={styles.wrap}>
      <span className={styles.label}>Vilken typ av spel?</span>
      <div className={styles.btns}>
        {GAME_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className={[styles.btn, value.kind === kind ? styles.btnActive : ""]
              .filter(Boolean)
              .join(" ")}
            aria-pressed={value.kind === kind}
            disabled={disabled}
            onClick={() => pickKind(kind)}
          >
            {GAME_KIND_ICON[kind]} {GAME_KIND_LABEL[kind]}
          </button>
        ))}
      </div>
      {value.kind ? (
        <>
          <GameCombobox
            games={saved}
            value={value.title}
            selectedId={value.gameId}
            disabled={disabled}
            autoFocus
            label={titleLabel}
            onChange={({ title, gameId }) =>
              onChange({
                ...value,
                title,
                gameId,
              })
            }
          />
          <Input
            label="Var? (valfritt)"
            value={value.location}
            onChange={(e) =>
              onChange({
                ...value,
                location: e.target.value,
              })
            }
            placeholder="t.ex. hemma, hos Anna"
            maxLength={GAME_LOCATION_MAX}
            disabled={disabled}
          />
        </>
      ) : null}
    </div>
  );
}
