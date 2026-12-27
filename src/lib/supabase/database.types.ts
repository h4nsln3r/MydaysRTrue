// Hand-rolled types matching the SQL in supabase/migrations.
// Replace with auto-generated types from `supabase gen types typescript` once the
// remote project is linked, but this stays in sync for the MVP.

export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string | null;
          daily_water_goal_ml: number;
          daily_steps_goal: number;
          daily_activity_hours_goal: number;
          default_weight_weekday: number | null;
          week_progress_layout: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name?: string | null;
          daily_water_goal_ml?: number;
          daily_steps_goal?: number;
          daily_activity_hours_goal?: number;
          default_weight_weekday?: number | null;
          week_progress_layout?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          display_name?: string | null;
          daily_water_goal_ml?: number;
          daily_steps_goal?: number;
          daily_activity_hours_goal?: number;
          default_weight_weekday?: number | null;
          week_progress_layout?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      snack_checks: {
        Row: {
          user_id: string;
          local_date: string;
          slot: number;
          description: string;
          water_log_id: string | null;
          drink_note: string | null;
          rating: number | null;
          calories: number | null;
          protein_g: number | null;
          done_at: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          slot: number;
          description?: string;
          water_log_id?: string | null;
          drink_note?: string | null;
          rating?: number | null;
          calories?: number | null;
          protein_g?: number | null;
          done_at?: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          slot?: number;
          description?: string;
          water_log_id?: string | null;
          drink_note?: string | null;
          rating?: number | null;
          calories?: number | null;
          protein_g?: number | null;
          done_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      daily_activity_logs: {
        Row: {
          user_id: string;
          local_date: string;
          steps: number | null;
          activity_hours: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          steps?: number | null;
          activity_hours?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          steps?: number | null;
          activity_hours?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      water_logs: {
        Row: {
          id: string;
          user_id: string;
          amount_ml: number;
          logged_at: string;
          local_date: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          amount_ml: number;
          logged_at?: string;
          local_date: string;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          amount_ml?: number;
          logged_at?: string;
          local_date?: string;
          note?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      habits: {
        Row: {
          id: string;
          user_id: string;
          key: string;
          label: string;
          kind:
            | "tri_state"
            | "water"
            | "meal"
            | "snack"
            | "intake"
            | "steps"
            | "activity_hours"
            | "media"
            | "mobile_games"
            | "mood"
            | "smoke_free";
          icon: string;
          accent: string;
          sort_order: number;
          category_id: string | null;
          enabled: boolean;
          show_on_leave: boolean;
          show_on_vacation: boolean;
          show_on_day_off: boolean;
          show_on_sick: boolean;
          show_on_weekend: boolean;
          part_visibility: Json;
          interval_days: number;
          interval_anchor_date: string | null;
          weekdays: number[] | null;
          shake_reset_on: string | null;
          shake_skipped_on: string | null;
          shake_placed_on: string | null;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          key: string;
          label: string;
          kind?:
            | "tri_state"
            | "water"
            | "meal"
            | "snack"
            | "intake"
            | "steps"
            | "activity_hours"
            | "media"
            | "mobile_games"
            | "mood"
            | "smoke_free";
          icon?: string;
          accent?: string;
          sort_order?: number;
          category_id?: string | null;
          enabled?: boolean;
          show_on_leave?: boolean;
          show_on_vacation?: boolean;
          show_on_day_off?: boolean;
          show_on_sick?: boolean;
          show_on_weekend?: boolean;
          part_visibility?: Json;
          interval_days?: number;
          interval_anchor_date?: string | null;
          weekdays?: number[] | null;
          shake_reset_on?: string | null;
          shake_skipped_on?: string | null;
          shake_placed_on?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          key?: string;
          label?: string;
          kind?:
            | "tri_state"
            | "water"
            | "meal"
            | "snack"
            | "intake"
            | "steps"
            | "activity_hours"
            | "media"
            | "mobile_games"
            | "mood"
            | "smoke_free";
          icon?: string;
          accent?: string;
          sort_order?: number;
          category_id?: string | null;
          enabled?: boolean;
          show_on_leave?: boolean;
          show_on_vacation?: boolean;
          show_on_day_off?: boolean;
          show_on_sick?: boolean;
          show_on_weekend?: boolean;
          part_visibility?: Json;
          interval_days?: number;
          interval_anchor_date?: string | null;
          weekdays?: number[] | null;
          shake_reset_on?: string | null;
          shake_skipped_on?: string | null;
          shake_placed_on?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      coding_projects: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          description: string | null;
          github_url: string | null;
          live_url: string | null;
          is_live: boolean;
          status: "active" | "done";
          sort_order: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          description?: string | null;
          github_url?: string | null;
          live_url?: string | null;
          is_live?: boolean;
          status?: "active" | "done";
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          description?: string | null;
          github_url?: string | null;
          live_url?: string | null;
          is_live?: boolean;
          status?: "active" | "done";
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_games: {
        Row: {
          id: string;
          user_id: string;
          key: string | null;
          title: string;
          kind: "rpg" | "board" | "pc" | "card" | "console" | "other";
          icon: string;
          sort_order: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          key?: string | null;
          title: string;
          kind?: "rpg" | "board" | "pc" | "card" | "console" | "other";
          icon?: string;
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          key?: string | null;
          title?: string;
          kind?: "rpg" | "board" | "pc" | "card" | "console" | "other";
          icon?: string;
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_sports: {
        Row: {
          id: string;
          user_id: string;
          key: string | null;
          title: string;
          icon: string;
          sort_order: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          key?: string | null;
          title: string;
          icon?: string;
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          key?: string | null;
          title?: string;
          icon?: string;
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      coding_project_versions: {
        Row: {
          id: string;
          user_id: string;
          project_id: string;
          version_number: number;
          completed_on: string;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          project_id: string;
          version_number: number;
          completed_on: string;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          project_id?: string;
          version_number?: number;
          completed_on?: string;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      media_items: {
        Row: {
          id: string;
          user_id: string;
          year: number;
          kind: "book" | "series" | "movie";
          title: string;
          author: string | null;
          director: string | null;
          actors: string | null;
          note: string | null;
          rating: number | null;
          season: number | null;
          total_length: number | null;
          sort_order: number;
          completed_on: string | null;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          year: number;
          kind: "book" | "series" | "movie";
          title: string;
          author?: string | null;
          director?: string | null;
          actors?: string | null;
          note?: string | null;
          rating?: number | null;
          season?: number | null;
          total_length?: number | null;
          sort_order?: number;
          completed_on?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          year?: number;
          kind?: "book" | "series" | "movie";
          title?: string;
          author?: string | null;
          director?: string | null;
          actors?: string | null;
          note?: string | null;
          rating?: number | null;
          season?: number | null;
          total_length?: number | null;
          sort_order?: number;
          completed_on?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      leave_periods: {
        Row: {
          id: string;
          user_id: string;
          kind: "vacation" | "day_off" | "travel";
          start_date: string;
          end_date: string;
          title: string | null;
          note: string | null;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind: "vacation" | "day_off" | "travel";
          start_date: string;
          end_date: string;
          title?: string | null;
          note?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          kind?: "vacation" | "day_off" | "travel";
          start_date?: string;
          end_date?: string;
          title?: string | null;
          note?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      trip_day_notes: {
        Row: {
          id: string;
          user_id: string;
          leave_period_id: string;
          local_date: string;
          body: string;
          done_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          leave_period_id: string;
          local_date: string;
          body?: string;
          done_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          leave_period_id?: string;
          local_date?: string;
          body?: string;
          done_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      live_events: {
        Row: {
          id: string;
          user_id: string;
          year: number;
          kind: "concert" | "sport" | "race" | "birthday" | "wedding" | "cinema" | "other";
          title: string;
          event_date: string;
          location: string | null;
          director: string | null;
          actors: string | null;
          note: string | null;
          rating: number | null;
          attended_at: string | null;
          sort_order: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          year: number;
          kind: "concert" | "sport" | "race" | "birthday" | "wedding" | "cinema" | "other";
          title: string;
          event_date: string;
          location?: string | null;
          director?: string | null;
          actors?: string | null;
          note?: string | null;
          rating?: number | null;
          attended_at?: string | null;
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          year?: number;
          kind?: "concert" | "sport" | "race" | "birthday" | "wedding" | "cinema" | "other";
          title?: string;
          event_date?: string;
          location?: string | null;
          director?: string | null;
          actors?: string | null;
          note?: string | null;
          rating?: number | null;
          attended_at?: string | null;
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      gigs: {
        Row: {
          id: string;
          user_id: string;
          year: number;
          band: "Totes" | "Bojeng";
          title: string;
          event_date: string;
          venue: string | null;
          note: string | null;
          rating: number | null;
          played_at: string | null;
          sort_order: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          year: number;
          band: "Totes" | "Bojeng";
          title: string;
          event_date: string;
          venue?: string | null;
          note?: string | null;
          rating?: number | null;
          played_at?: string | null;
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          year?: number;
          band?: "Totes" | "Bojeng";
          title?: string;
          event_date?: string;
          venue?: string | null;
          note?: string | null;
          rating?: number | null;
          played_at?: string | null;
          sort_order?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      media_daily_logs: {
        Row: {
          id: string;
          user_id: string;
          media_item_id: string;
          local_date: string;
          position: number;
          did_consume: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          media_item_id: string;
          local_date: string;
          position?: number;
          did_consume?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          media_item_id?: string;
          local_date?: string;
          position?: number;
          did_consume?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      media_other_logs: {
        Row: {
          id: string;
          user_id: string;
          local_date: string;
          kind:
            | "book"
            | "movie"
            | "series"
            | "magazine"
            | "podcast"
            | "article"
            | "sport"
            | "music"
            | "other";
          other_label: string | null;
          listen_via: "listened" | "tv" | "live" | null;
          live_event_id: string | null;
          note: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          local_date: string;
          kind:
            | "book"
            | "movie"
            | "series"
            | "magazine"
            | "podcast"
            | "article"
            | "sport"
            | "music"
            | "other";
          other_label?: string | null;
          listen_via?: "listened" | "tv" | "live" | null;
          live_event_id?: string | null;
          note: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          local_date?: string;
          kind?:
            | "book"
            | "movie"
            | "series"
            | "magazine"
            | "podcast"
            | "article"
            | "sport"
            | "music"
            | "other";
          other_label?: string | null;
          listen_via?: "listened" | "tv" | "live" | null;
          live_event_id?: string | null;
          note?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      mobile_game_daily_logs: {
        Row: {
          user_id: string;
          local_date: string;
          chess_done: boolean;
          duolingo_done: boolean;
          pokemon_go_done: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          chess_done?: boolean;
          duolingo_done?: boolean;
          pokemon_go_done?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          chess_done?: boolean;
          duolingo_done?: boolean;
          pokemon_go_done?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      smoke_free_daily_logs: {
        Row: {
          user_id: string;
          local_date: string;
          nicotine_status: "yes" | "half" | "no" | null;
          cannabis_status: "yes" | "half" | "no" | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          nicotine_status?: "yes" | "half" | "no" | null;
          cannabis_status?: "yes" | "half" | "no" | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          nicotine_status?: "yes" | "half" | "no" | null;
          cannabis_status?: "yes" | "half" | "no" | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      mood_daily_logs: {
        Row: {
          user_id: string;
          local_date: string;
          mood: "angry" | "sad" | "stressed" | "tired" | "happy" | "joyful";
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          mood: "angry" | "sad" | "stressed" | "tired" | "happy" | "joyful";
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          mood?: "angry" | "sad" | "stressed" | "tired" | "happy" | "joyful";
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      journal_entries: {
        Row: {
          id: string;
          user_id: string;
          local_date: string;
          body: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          local_date: string;
          body: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          local_date?: string;
          body?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      work_daily_logs: {
        Row: {
          user_id: string;
          local_date: string;
          started_at: string | null;
          start_note: string | null;
          ended_at: string | null;
          end_note: string | null;
          work_kind: "home" | "office" | "off" | "sick" | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          started_at?: string | null;
          start_note?: string | null;
          ended_at?: string | null;
          end_note?: string | null;
          work_kind?: "home" | "office" | "off" | "sick" | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          started_at?: string | null;
          start_note?: string | null;
          ended_at?: string | null;
          end_note?: string | null;
          work_kind?: "home" | "office" | "off" | "sick" | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      daily_plan_skips: {
        Row: {
          user_id: string;
          local_date: string;
          item_key: string;
          skipped_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          item_key: string;
          skipped_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          item_key?: string;
          skipped_at?: string;
        };
        Relationships: [];
      };
      daily_plan_orders: {
        Row: {
          user_id: string;
          local_date: string;
          item_key: string;
          sort_order: number;
        };
        Insert: {
          user_id: string;
          local_date: string;
          item_key: string;
          sort_order?: number;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          item_key?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      journal_entry_orders: {
        Row: {
          user_id: string;
          local_date: string;
          entry_id: string;
          sort_order: number;
        };
        Insert: {
          user_id: string;
          local_date: string;
          entry_id: string;
          sort_order?: number;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          entry_id?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      journal_entry_edits: {
        Row: {
          user_id: string;
          local_date: string;
          entry_id: string;
          body: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          entry_id: string;
          body: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          entry_id?: string;
          body?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      task_categories: {
        Row: {
          id: string;
          user_id: string;
          scope: "daily" | "weekly" | "monthly" | "task";
          name: string;
          icon: string;
          accent: string;
          sort_order: number;
          weekly_goal: number | null;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          scope: "daily" | "weekly" | "monthly" | "task";
          name: string;
          icon?: string;
          accent?: string;
          sort_order?: number;
          weekly_goal?: number | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          scope?: "daily" | "weekly" | "monthly" | "task";
          name?: string;
          icon?: string;
          accent?: string;
          sort_order?: number;
          weekly_goal?: number | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      weekly_tasks: {
        Row: {
          id: string;
          user_id: string;
          category_id: string | null;
          key: string | null;
          title: string;
          notes: string | null;
          icon: string;
          accent: string;
          sort_order: number;
          default_weekday: number | null;
          single_week_start: string | null;
          completion_kind: "simple" | "shop" | "expense" | "journal" | "laundry" | "music" | "note";
          enabled: boolean;
          is_repeatable: boolean;
          weekly_goal: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          category_id?: string | null;
          key?: string | null;
          title: string;
          notes?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday?: number | null;
          single_week_start?: string | null;
          completion_kind?: "simple" | "shop" | "expense" | "journal" | "laundry" | "music" | "note";
          enabled?: boolean;
          is_repeatable?: boolean;
          weekly_goal?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          category_id?: string | null;
          key?: string | null;
          title?: string;
          notes?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday?: number | null;
          single_week_start?: string | null;
          completion_kind?: "simple" | "shop" | "expense" | "journal" | "laundry" | "music" | "note";
          enabled?: boolean;
          is_repeatable?: boolean;
          weekly_goal?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      weekly_task_placements: {
        Row: {
          id: string;
          user_id: string;
          task_id: string;
          week_start: string;
          weekday: number | null;
          day_sort_order: number;
          done_at: string | null;
          plan_note: string | null;
          note: string | null;
          shop_location: string | null;
          shop_amount: number | null;
          shop_amount_expr: string | null;
          spend_kind: "food" | "private" | "shared" | null;
          laundry_loads: number | null;
          laundry_booked_from_id: string | null;
          band: string | null;
          music_activity: "rep" | "bas" | "gitarr" | "piano" | "ovning" | "inspelning" | "live" | "spelning" | null;
          plan_todo: string | null;
          music_log_kind: "gig" | "live" | null;
          gig_id: string | null;
          live_event_id: string | null;
          on_hold: boolean;
          coding_project_id: string | null;
          coding_activity: "code" | "learn" | "friend" | null;
          game_id: string | null;
          game_location: string | null;
          call_person: "mamma" | "sanna" | "farmor" | "ovrigt" | null;
          call_other_name: string | null;
          call_met: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          task_id: string;
          week_start: string;
          weekday?: number | null;
          day_sort_order?: number;
          done_at?: string | null;
          plan_note?: string | null;
          note?: string | null;
          shop_location?: string | null;
          shop_amount?: number | null;
          shop_amount_expr?: string | null;
          spend_kind?: "food" | "private" | "shared" | null;
          laundry_loads?: number | null;
          laundry_booked_from_id?: string | null;
          band?: string | null;
          music_activity?: "rep" | "bas" | "gitarr" | "piano" | "ovning" | "inspelning" | "live" | "spelning" | null;
          plan_todo?: string | null;
          music_log_kind?: "gig" | "live" | null;
          gig_id?: string | null;
          live_event_id?: string | null;
          on_hold?: boolean;
          coding_project_id?: string | null;
          coding_activity?: "code" | "learn" | "friend" | null;
          game_id?: string | null;
          game_location?: string | null;
          call_person?: "mamma" | "sanna" | "farmor" | "ovrigt" | null;
          call_other_name?: string | null;
          call_met?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          task_id?: string;
          week_start?: string;
          weekday?: number | null;
          day_sort_order?: number;
          done_at?: string | null;
          plan_note?: string | null;
          note?: string | null;
          shop_location?: string | null;
          shop_amount?: number | null;
          shop_amount_expr?: string | null;
          spend_kind?: "food" | "private" | "shared" | null;
          laundry_loads?: number | null;
          laundry_booked_from_id?: string | null;
          band?: string | null;
          music_activity?: "rep" | "bas" | "gitarr" | "piano" | "ovning" | "inspelning" | "live" | "spelning" | null;
          plan_todo?: string | null;
          music_log_kind?: "gig" | "live" | null;
          gig_id?: string | null;
          live_event_id?: string | null;
          on_hold?: boolean;
          coding_project_id?: string | null;
          coding_activity?: "code" | "learn" | "friend" | null;
          game_id?: string | null;
          game_location?: string | null;
          call_person?: "mamma" | "sanna" | "farmor" | "ovrigt" | null;
          call_other_name?: string | null;
          call_met?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      weekly_task_checklist_items: {
        Row: {
          id: string;
          user_id: string;
          task_id: string;
          text: string;
          done_at: string | null;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          task_id: string;
          text: string;
          done_at?: string | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          task_id?: string;
          text?: string;
          done_at?: string | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      weekly_task_checklist_completions: {
        Row: {
          id: string;
          user_id: string;
          checklist_item_id: string;
          local_date: string;
          note: string | null;
          done_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          checklist_item_id: string;
          local_date: string;
          note?: string | null;
          done_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          checklist_item_id?: string;
          local_date?: string;
          note?: string | null;
          done_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      music_activity_todos: {
        Row: {
          id: string;
          user_id: string;
          activity: "rep" | "bas" | "gitarr" | "piano" | "ovning" | "inspelning";
          text: string;
          sort_order: number;
          done_at: string | null;
          done_placement_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          activity: "rep" | "bas" | "gitarr" | "piano" | "ovning" | "inspelning";
          text: string;
          sort_order?: number;
          done_at?: string | null;
          done_placement_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          activity?: "rep" | "bas" | "gitarr" | "piano" | "ovning" | "inspelning";
          text?: string;
          sort_order?: number;
          done_at?: string | null;
          done_placement_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      home_project_todos: {
        Row: {
          id: string;
          user_id: string;
          text: string;
          sort_order: number;
          done_at: string | null;
          done_placement_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          text: string;
          sort_order?: number;
          done_at?: string | null;
          done_placement_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          text?: string;
          sort_order?: number;
          done_at?: string | null;
          done_placement_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      shop_todos: {
        Row: {
          id: string;
          user_id: string;
          text: string;
          sort_order: number;
          done_at: string | null;
          done_placement_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          text: string;
          sort_order?: number;
          done_at?: string | null;
          done_placement_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          text?: string;
          sort_order?: number;
          done_at?: string | null;
          done_placement_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      coding_todos: {
        Row: {
          id: string;
          user_id: string;
          text: string;
          sort_order: number;
          done_at: string | null;
          done_placement_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          text: string;
          sort_order?: number;
          done_at?: string | null;
          done_placement_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          text?: string;
          sort_order?: number;
          done_at?: string | null;
          done_placement_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      monthly_tasks: {
        Row: {
          id: string;
          user_id: string;
          category_id: string | null;
          key: string | null;
          title: string;
          notes: string | null;
          day_of_month: number | null;
          icon: string;
          accent: string;
          sort_order: number;
          completion_kind: "simple" | "amount" | "finance";
          single_month_start: string | null;
          default_amount_kr: number | null;
          enabled: boolean;
          is_repeatable: boolean;
          paid_alone: boolean;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          category_id?: string | null;
          key?: string | null;
          title: string;
          notes?: string | null;
          day_of_month?: number | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          completion_kind?: "simple" | "amount" | "finance";
          single_month_start?: string | null;
          default_amount_kr?: number | null;
          enabled?: boolean;
          is_repeatable?: boolean;
          paid_alone?: boolean;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          category_id?: string | null;
          key?: string | null;
          title?: string;
          notes?: string | null;
          day_of_month?: number | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          completion_kind?: "simple" | "amount" | "finance";
          single_month_start?: string | null;
          default_amount_kr?: number | null;
          enabled?: boolean;
          is_repeatable?: boolean;
          paid_alone?: boolean;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      monthly_task_completions: {
        Row: {
          id: string;
          user_id: string;
          task_id: string;
          month_start: string;
          done_at: string | null;
          note: string | null;
          amount: number | null;
          scheduled_day_of_month: number | null;
          scheduled_week_start: string | null;
          is_unscheduled: boolean;
          is_instance: boolean;
          occasion: string | null;
          day_sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          task_id: string;
          month_start: string;
          done_at?: string | null;
          note?: string | null;
          amount?: number | null;
          scheduled_day_of_month?: number | null;
          scheduled_week_start?: string | null;
          is_unscheduled?: boolean;
          is_instance?: boolean;
          occasion?: string | null;
          day_sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          task_id?: string;
          month_start?: string;
          done_at?: string | null;
          note?: string | null;
          amount?: number | null;
          scheduled_day_of_month?: number | null;
          scheduled_week_start?: string | null;
          is_unscheduled?: boolean;
          is_instance?: boolean;
          occasion?: string | null;
          day_sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      monthly_finance_snapshots: {
        Row: {
          id: string;
          user_id: string;
          month_start: string;
          langforsakringar: number | null;
          kort: number | null;
          spar: number | null;
          isk: number | null;
          sbab_spar: number | null;
          avanza: number | null;
          krypto: number | null;
          cash: number | null;
          note: string | null;
          done_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          month_start: string;
          langforsakringar?: number | null;
          kort?: number | null;
          spar?: number | null;
          isk?: number | null;
          sbab_spar?: number | null;
          avanza?: number | null;
          krypto?: number | null;
          cash?: number | null;
          note?: string | null;
          done_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          month_start?: string;
          langforsakringar?: number | null;
          kort?: number | null;
          spar?: number | null;
          isk?: number | null;
          sbab_spar?: number | null;
          avanza?: number | null;
          krypto?: number | null;
          cash?: number | null;
          note?: string | null;
          done_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      meal_entries: {
        Row: {
          id: string;
          user_id: string;
          local_date: string;
          meal: "breakfast" | "lunch" | "dinner";
          description: string;
          water_log_id: string | null;
          drink_note: string | null;
          rating: number | null;
          calories: number | null;
          protein_g: number | null;
          cooked_by:
            | "self"
            | "julia"
            | "bought"
            | "restaurant"
            | "other"
            | "meal_box"
            | null;
          meal_boxes: number | null;
          restaurant_id: string | null;
          cooked_by_name: string | null;
          from_meal_box: boolean;
          meal_box_stock_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          local_date: string;
          meal: "breakfast" | "lunch" | "dinner";
          description: string;
          water_log_id?: string | null;
          drink_note?: string | null;
          rating?: number | null;
          calories?: number | null;
          protein_g?: number | null;
          cooked_by?:
            | "self"
            | "julia"
            | "bought"
            | "restaurant"
            | "other"
            | "meal_box"
            | null;
          meal_boxes?: number | null;
          restaurant_id?: string | null;
          cooked_by_name?: string | null;
          from_meal_box?: boolean;
          meal_box_stock_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          local_date?: string;
          meal?: "breakfast" | "lunch" | "dinner";
          description?: string;
          water_log_id?: string | null;
          drink_note?: string | null;
          rating?: number | null;
          calories?: number | null;
          protein_g?: number | null;
          cooked_by?:
            | "self"
            | "julia"
            | "bought"
            | "restaurant"
            | "other"
            | "meal_box"
            | null;
          meal_boxes?: number | null;
          restaurant_id?: string | null;
          cooked_by_name?: string | null;
          from_meal_box?: boolean;
          meal_box_stock_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "meal_entries_meal_box_stock_id_fkey";
            columns: ["meal_box_stock_id"];
            isOneToOne: false;
            referencedRelation: "meal_box_stock";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meal_entries_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "meal_restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      meal_plans: {
        Row: {
          user_id: string;
          local_date: string;
          meal: "breakfast" | "lunch" | "dinner";
          note: string | null;
          cooks_self: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          meal: "breakfast" | "lunch" | "dinner";
          note?: string | null;
          cooks_self?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          meal?: "breakfast" | "lunch" | "dinner";
          note?: string | null;
          cooks_self?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      meal_box_stock: {
        Row: {
          id: string;
          user_id: string;
          description: string;
          remaining: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          description: string;
          remaining?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          description?: string;
          remaining?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      meal_restaurants: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      saved_foods: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          kind: "food" | "shake";
          calories: number | null;
          protein_g: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          kind: "food" | "shake";
          calories?: number | null;
          protein_g?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          kind?: "food" | "shake";
          calories?: number | null;
          protein_g?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      diary_questions: {
        Row: {
          id: string;
          user_id: string;
          question: string;
          answer: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          question: string;
          answer: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          question?: string;
          answer?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      period_stories: {
        Row: {
          user_id: string;
          scope: "week" | "month" | "year";
          period_start: string;
          body: string;
          source_hash: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          scope: "week" | "month" | "year";
          period_start: string;
          body: string;
          source_hash: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          scope?: "week" | "month" | "year";
          period_start?: string;
          body?: string;
          source_hash?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      period_story_additions: {
        Row: {
          id: string;
          user_id: string;
          scope: "week" | "month" | "year";
          period_start: string;
          body: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          scope: "week" | "month" | "year";
          period_start: string;
          body: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          scope?: "week" | "month" | "year";
          period_start?: string;
          body?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      saved_food_ingredients: {
        Row: {
          id: string;
          user_id: string;
          saved_food_id: string;
          name: string;
          amount: number | null;
          unit: string | null;
          calories: number | null;
          protein_g: number | null;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          saved_food_id: string;
          name: string;
          amount?: number | null;
          unit?: string | null;
          calories?: number | null;
          protein_g?: number | null;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          saved_food_id?: string;
          name?: string;
          amount?: number | null;
          unit?: string | null;
          calories?: number | null;
          protein_g?: number | null;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      habit_checks: {
        Row: {
          id: string;
          user_id: string;
          habit_id: string;
          local_date: string;
          status: "yes" | "half" | "no";
          note: string | null;
          quantity: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          habit_id: string;
          local_date: string;
          status: "yes" | "half" | "no";
          note?: string | null;
          quantity?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          habit_id?: string;
          local_date?: string;
          status?: "yes" | "half" | "no";
          note?: string | null;
          quantity?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      intake_entries: {
        Row: {
          id: string;
          user_id: string;
          local_date: string;
          kind: "fruit" | "creatine" | "vitamin" | "shake";
          description: string;
          water_log_id: string | null;
          calories: number | null;
          protein_g: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          local_date: string;
          kind: "fruit" | "creatine" | "vitamin" | "shake";
          description?: string;
          water_log_id?: string | null;
          calories?: number | null;
          protein_g?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          local_date?: string;
          kind?: "fruit" | "creatine" | "vitamin" | "shake";
          description?: string;
          water_log_id?: string | null;
          calories?: number | null;
          protein_g?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      gym_session_templates: {
        Row: {
          id: string;
          user_id: string;
          key: string;
          label: string;
          description: string | null;
          icon: string;
          accent: string;
          sort_order: number;
          default_weekday: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          key: string;
          label: string;
          description?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          key?: string;
          label?: string;
          description?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      gym_week_placements: {
        Row: {
          id: string;
          user_id: string;
          template_id: string;
          week_start: string;
          weekday: number | null;
          day_sort_order: number;
          warmup: "skidor" | "rodd" | "cykel" | "crosstrainer" | "magmaskin" | "annat" | null;
          warmup_other: string | null;
          done_at: string | null;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          template_id: string;
          week_start: string;
          weekday?: number | null;
          day_sort_order?: number;
          warmup?: "skidor" | "rodd" | "cykel" | "crosstrainer" | "magmaskin" | "annat" | null;
          warmup_other?: string | null;
          done_at?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          template_id?: string;
          week_start?: string;
          weekday?: number | null;
          day_sort_order?: number;
          warmup?: "skidor" | "rodd" | "cykel" | "crosstrainer" | "magmaskin" | "annat" | null;
          warmup_other?: string | null;
          done_at?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      cardio_session_templates: {
        Row: {
          id: string;
          user_id: string;
          key: string;
          label: string;
          description: string | null;
          icon: string;
          accent: string;
          sort_order: number;
          default_weekday: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          key: string;
          label: string;
          description?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          key?: string;
          label?: string;
          description?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      cardio_week_placements: {
        Row: {
          id: string;
          user_id: string;
          template_id: string;
          week_start: string;
          weekday: number | null;
          day_sort_order: number;
          plan_kind: string | null;
          actual_kind: string | null;
          done_at: string | null;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          template_id: string;
          week_start: string;
          weekday?: number | null;
          day_sort_order?: number;
          plan_kind?: string | null;
          actual_kind?: string | null;
          done_at?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          template_id?: string;
          week_start?: string;
          weekday?: number | null;
          day_sort_order?: number;
          plan_kind?: string | null;
          actual_kind?: string | null;
          done_at?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      sport_session_templates: {
        Row: {
          id: string;
          user_id: string;
          key: string;
          label: string;
          description: string | null;
          icon: string;
          accent: string;
          sort_order: number;
          default_weekday: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          key: string;
          label: string;
          description?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          key?: string;
          label?: string;
          description?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      sport_week_placements: {
        Row: {
          id: string;
          user_id: string;
          template_id: string;
          week_start: string;
          weekday: number | null;
          day_sort_order: number;
          plan_sport: string | null;
          actual_sport: string | null;
          note: string | null;
          companions: string | null;
          done_at: string | null;
          sport_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          template_id: string;
          week_start: string;
          weekday?: number | null;
          day_sort_order?: number;
          plan_sport?: string | null;
          actual_sport?: string | null;
          note?: string | null;
          companions?: string | null;
          done_at?: string | null;
          sport_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          template_id?: string;
          week_start?: string;
          weekday?: number | null;
          day_sort_order?: number;
          plan_sport?: string | null;
          actual_sport?: string | null;
          note?: string | null;
          companions?: string | null;
          done_at?: string | null;
          sport_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      bathing_session_templates: {
        Row: {
          id: string;
          user_id: string;
          key: string;
          label: string;
          description: string | null;
          icon: string;
          accent: string;
          sort_order: number;
          default_weekday: number;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          key: string;
          label: string;
          description?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          key?: string;
          label?: string;
          description?: string | null;
          icon?: string;
          accent?: string;
          sort_order?: number;
          default_weekday?: number;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      bathing_week_placements: {
        Row: {
          id: string;
          user_id: string;
          template_id: string;
          week_start: string;
          weekday: number | null;
          day_sort_order: number;
          water_temp_c: number | null;
          done_at: string | null;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          template_id: string;
          week_start: string;
          weekday?: number | null;
          day_sort_order?: number;
          water_temp_c?: number | null;
          done_at?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          template_id?: string;
          week_start?: string;
          weekday?: number | null;
          day_sort_order?: number;
          water_temp_c?: number | null;
          done_at?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      weight_week_plans: {
        Row: {
          user_id: string;
          week_start: string;
          enabled: boolean;
          weekday: number | null;
          day_sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          week_start: string;
          enabled?: boolean;
          weekday?: number | null;
          day_sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          week_start?: string;
          enabled?: boolean;
          weekday?: number | null;
          day_sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      weight_logs: {
        Row: {
          user_id: string;
          local_date: string;
          time_of_day: string;
          weight_kg: number;
          logged_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          local_date: string;
          time_of_day: string;
          weight_kg: number;
          logged_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          local_date?: string;
          time_of_day?: string;
          weight_kg?: number;
          logged_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}
