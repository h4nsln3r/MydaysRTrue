import "server-only";
import { createClient } from "@/lib/supabase/server";
import {
  GAME_KIND_ICON,
  GAME_TITLE_MAX,
  isGameKind,
  parseGameKind,
  type GameKind,
  type UserGame,
} from "@/lib/games";

interface GameRow {
  id: string;
  key: string | null;
  title: string;
  kind: string;
  icon: string;
  sort_order: number;
}

export function rowToUserGame(r: GameRow): UserGame {
  const kind: GameKind = isGameKind(r.kind) ? r.kind : "other";
  return {
    id: r.id,
    key: r.key,
    title: r.title,
    kind,
    icon: r.icon?.trim() || "🎲",
    sortOrder: r.sort_order,
  };
}

export async function ensureDefaultUserGames(userId: string): Promise<void> {
  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("user_games")
    .select("id, archived_at, title, kind, icon")
    .eq("user_id", userId)
    .eq("key", "dnd")
    .maybeSingle();
  if (existing) {
    if (
      existing.archived_at == null &&
      existing.title === "D&D" &&
      existing.kind === "rpg" &&
      existing.icon === "🐉"
    ) {
      return;
    }
    await supabase
      .from("user_games")
      .update({ archived_at: null, title: "D&D", kind: "rpg", icon: "🐉" })
      .eq("id", existing.id)
      .eq("user_id", userId);
    return;
  }

  await supabase.from("user_games").insert({
    user_id: userId,
    key: "dnd",
    title: "D&D",
    kind: "rpg",
    icon: "🐉",
    sort_order: 0,
  });
}

function titlesMatch(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Reuse a catalog game with the same title, or add it so it can be picked again. */
export async function ensureUserGame(
  userId: string,
  title: string,
  kind: GameKind,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = title.trim();
  if (!name) return { ok: false, error: "Skriv vad ni spelade." };
  if (name.length > GAME_TITLE_MAX) {
    return { ok: false, error: "Håll spelnamnet under 80 tecken." };
  }

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("user_games")
    .select("id, title")
    .eq("user_id", userId)
    .is("archived_at", null);
  const match = (existing ?? []).find((game) => titlesMatch(game.title, name));
  if (match) return { ok: true, id: match.id };

  const { data: last } = await supabase
    .from("user_games")
    .select("sort_order")
    .eq("user_id", userId)
    .is("archived_at", null)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("user_games")
    .insert({
      user_id: userId,
      title: name,
      kind,
      icon: GAME_KIND_ICON[kind],
      sort_order: (last?.sort_order ?? -1) + 1,
    })
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "23505") {
      const { data: again } = await supabase
        .from("user_games")
        .select("id, title")
        .eq("user_id", userId)
        .is("archived_at", null);
      const raced = (again ?? []).find((game) => titlesMatch(game.title, name));
      if (raced) return { ok: true, id: raced.id };
      return { ok: false, error: "Du har redan ett spel med det namnet." };
    }
    return { ok: false, error: error.message };
  }
  if (!data) return { ok: false, error: "Kunde inte spara spelet." };
  return { ok: true, id: data.id };
}

export async function resolveUserGameId(
  userId: string,
  input: {
    gameId?: string | null;
    gameTitle?: string | null;
    gameKind?: string | null;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const title = input.gameTitle?.trim() ?? "";
  const kind = parseGameKind(input.gameKind ?? null);
  if (title && kind) {
    return ensureUserGame(userId, title, kind);
  }

  const gameId = input.gameId?.trim() ?? "";
  if (!gameId) {
    return { ok: false, error: "Skriv vad ni ska spela." };
  }

  const supabase = await createClient();
  const { data: game } = await supabase
    .from("user_games")
    .select("id")
    .eq("id", gameId)
    .eq("user_id", userId)
    .is("archived_at", null)
    .maybeSingle();
  if (!game) return { ok: false, error: "Spelet hittades inte." };
  return { ok: true, id: game.id };
}

export async function getUserGames(userId: string): Promise<UserGame[]> {
  const supabase = await createClient();
  await ensureDefaultUserGames(userId);
  const { data } = await supabase
    .from("user_games")
    .select("id, key, title, kind, icon, sort_order")
    .eq("user_id", userId)
    .is("archived_at", null)
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });
  return (data ?? []).map(rowToUserGame);
}
