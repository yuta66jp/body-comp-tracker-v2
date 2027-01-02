import type { FoodSource, FoodUnit } from "@/lib/foodNutrition";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  private: {
    Tables: {
      google_health_connections: {
        Row: {
          access_token_expires_at: string | null
          created_at: string
          encrypted_access_token: Json | null
          encrypted_refresh_token: Json | null
          encryption_key_version: number
          granted_scopes: string[]
          id: string
          last_checked_at: string | null
          last_error_code: string | null
          last_error_message: string | null
          last_sync_at: string | null
          status: Database["private"]["Enums"]["google_health_connection_status"]
          updated_at: string
          user_id: string
        }
        Insert: {
          access_token_expires_at?: string | null
          created_at?: string
          encrypted_access_token?: Json | null
          encrypted_refresh_token?: Json | null
          encryption_key_version?: number
          granted_scopes?: string[]
          id?: string
          last_checked_at?: string | null
          last_error_code?: string | null
          last_error_message?: string | null
          last_sync_at?: string | null
          status?: Database["private"]["Enums"]["google_health_connection_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token_expires_at?: string | null
          created_at?: string
          encrypted_access_token?: Json | null
          encrypted_refresh_token?: Json | null
          encryption_key_version?: number
          granted_scopes?: string[]
          id?: string
          last_checked_at?: string | null
          last_error_code?: string | null
          last_error_message?: string | null
          last_sync_at?: string | null
          status?: Database["private"]["Enums"]["google_health_connection_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      google_health_connection_status:
        | "not_connected"
        | "connected"
        | "scope_missing"
        | "reauthorization_required"
        | "error"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      analytics_cache: {
        Row: {
          metric_type: string
          payload: Json
          updated_at: string
        }
        Insert: {
          metric_type: string
          payload: Json
          updated_at?: string
        }
        Update: {
          metric_type?: string
          payload?: Json
          updated_at?: string
        }
        Relationships: []
      }
      career_logs: {
        Row: {
          id: number
          log_date: string
          note: string | null
          season: string
          season_id: number
          target_date: string
          user_id: string
          weight: number
        }
        Insert: {
          id?: number
          log_date: string
          note?: string | null
          season: string
          season_id: number
          target_date: string
          user_id: string
          weight: number
        }
        Update: {
          id?: number
          log_date?: string
          note?: string | null
          season?: string
          season_id?: number
          target_date?: string
          user_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "career_logs_season_owner_fkey"
            columns: ["season_id", "user_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      daily_logs: {
        Row: {
          calories: number | null
          carbs: number | null
          created_at: string | null
          fat: number | null
          had_bowel_movement: boolean | null
          id: string
          is_cheat_day: boolean
          is_eating_out: boolean
          is_posing_day: boolean
          is_refeed_day: boolean
          is_tanning_day: boolean
          is_travel_day: boolean
          leg_flag: boolean | null
          log_date: string
          note: string | null
          nutrition_revision: string
          nutrition_status: "draft" | "confirmed" | null
          protein: number | null
          season_id: number | null
          training_type: string | null
          updated_at: string
          user_id: string | null
          weight: number
          work_mode: string | null
        }
        Insert: {
          calories?: number | null
          carbs?: number | null
          created_at?: string | null
          fat?: number | null
          had_bowel_movement?: boolean | null
          id?: string
          is_cheat_day?: boolean
          is_eating_out?: boolean
          is_posing_day?: boolean
          is_refeed_day?: boolean
          is_tanning_day?: boolean
          is_travel_day?: boolean
          leg_flag?: boolean | null
          log_date: string
          note?: string | null
          nutrition_revision?: string
          nutrition_status?: "draft" | "confirmed" | null
          protein?: number | null
          season_id?: number | null
          training_type?: string | null
          updated_at?: string
          user_id?: string | null
          weight: number
          work_mode?: string | null
        }
        Update: {
          calories?: number | null
          carbs?: number | null
          created_at?: string | null
          fat?: number | null
          had_bowel_movement?: boolean | null
          id?: string
          is_cheat_day?: boolean
          is_eating_out?: boolean
          is_posing_day?: boolean
          is_refeed_day?: boolean
          is_tanning_day?: boolean
          is_travel_day?: boolean
          leg_flag?: boolean | null
          log_date?: string
          note?: string | null
          nutrition_revision?: string
          nutrition_status?: "draft" | "confirmed" | null
          protein?: number | null
          season_id?: number | null
          training_type?: string | null
          updated_at?: string
          user_id?: string | null
          weight?: number
          work_mode?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "daily_logs_season_owner_fkey"
            columns: ["season_id", "user_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      recipe_master: {
        Row: {
          id: string
          user_id: string
          name: string
          ingredients: Json
          note: string
          is_archived: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id?: string
          name: string
          ingredients: Json
          note?: string
          is_archived?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          ingredients?: Json
          note?: string
          is_archived?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      food_master: {
        Row: {
          unit?: FoodUnit
          nutrition_source?: FoodSource | null
          calories: number | null
          carbs: number | null
          category: string | null
          created_at: string | null
          fat: number | null
          id: string
          name: string
          protein: number | null
          user_id: string | null
        }
        Insert: {
          unit?: FoodUnit
          nutrition_source?: FoodSource | null
          calories?: number | null
          carbs?: number | null
          category?: string | null
          created_at?: string | null
          fat?: number | null
          id?: string
          name: string
          protein?: number | null
          user_id?: string | null
        }
        Update: {
          unit?: FoodUnit
          nutrition_source?: FoodSource | null
          calories?: number | null
          carbs?: number | null
          category?: string | null
          created_at?: string | null
          fat?: number | null
          id?: string
          name?: string
          protein?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      forecast_weeks: {
        Row: {
          id: string
          user_id: string
          origin: string
          horizon: number
          cutoff: string
          input_version: string
          created_at: string
          observed_until: string | null
          trained_until: string | null
          week_start: string
          week_end: string
          representative: boolean
          definition: string
          context: Json
          mode: string
          models: Json
        }
        Insert: {
          id?: string
          user_id: string
          origin: string
          horizon: number
          cutoff: string
          input_version: string
          created_at?: string
          observed_until?: string | null
          trained_until?: string | null
          week_start: string
          week_end: string
          representative: boolean
          definition: string
          context: Json
          mode: string
          models: Json
        }
        Update: {
          id?: string
          user_id?: string
          origin?: string
          horizon?: number
          cutoff?: string
          input_version?: string
          created_at?: string
          observed_until?: string | null
          trained_until?: string | null
          week_start?: string
          week_end?: string
          representative?: boolean
          definition?: string
          context?: Json
          mode?: string
          models?: Json
        }
        Relationships: []
      }
      forecast_week_scores: {
        Row: {
          user_id: string
          forecast_id: string
          week_start: string
          week_end: string
          revision: number
          actual_version: string
          scored_at: string
          valid_days: number
          missing: string[]
          actual: number | null
          events: string[]
          phase: Json
          status: string
        }
        Insert: {
          user_id: string
          forecast_id: string
          week_start: string
          week_end: string
          revision: number
          actual_version: string
          scored_at: string
          valid_days: number
          missing: string[]
          actual?: number | null
          events: string[]
          phase: Json
          status: string
        }
        Update: {
          user_id?: string
          forecast_id?: string
          week_start?: string
          week_end?: string
          revision?: number
          actual_version?: string
          scored_at?: string
          valid_days?: number
          missing?: string[]
          actual?: number | null
          events?: string[]
          phase?: Json
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "forecast_score_week_fk"
            columns: ["user_id", "forecast_id", "week_start", "week_end"]
            isOneToOne: false
            referencedRelation: "forecast_weeks"
            referencedColumns: ["user_id", "id", "week_start", "week_end"]
          },
        ]
      }
      forecast_backtest_metrics: {
        Row: {
          bias: number | null
          computed_at: string
          eval_policy: string
          extra: Json
          horizon_days: number
          id: string
          mae: number | null
          mape: number | null
          model_name: string
          n_excluded: number
          n_predictions: number
          n_total: number
          rmse: number | null
          run_id: string
        }
        Insert: {
          bias?: number | null
          computed_at?: string
          eval_policy?: string
          extra?: Json
          horizon_days: number
          id?: string
          mae?: number | null
          mape?: number | null
          model_name: string
          n_excluded?: number
          n_predictions?: number
          n_total?: number
          rmse?: number | null
          run_id: string
        }
        Update: {
          bias?: number | null
          computed_at?: string
          eval_policy?: string
          extra?: Json
          horizon_days?: number
          id?: string
          mae?: number | null
          mape?: number | null
          model_name?: string
          n_excluded?: number
          n_predictions?: number
          n_total?: number
          rmse?: number | null
          run_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "forecast_backtest_metrics_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "forecast_backtest_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      forecast_backtest_predictions: {
        Row: {
          abs_error: number
          actual_weight: number
          ape: number | null
          error: number
          forecast_origin_date: string
          horizon_days: number
          id: string
          model_name: string
          predicted_weight: number
          run_id: string
          squared_error: number
          target_date: string
        }
        Insert: {
          abs_error: number
          actual_weight: number
          ape?: number | null
          error: number
          forecast_origin_date: string
          horizon_days: number
          id?: string
          model_name: string
          predicted_weight: number
          run_id: string
          squared_error: number
          target_date: string
        }
        Update: {
          abs_error?: number
          actual_weight?: number
          ape?: number | null
          error?: number
          forecast_origin_date?: string
          horizon_days?: number
          id?: string
          model_name?: string
          predicted_weight?: number
          run_id?: string
          squared_error?: number
          target_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "forecast_backtest_predictions_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "forecast_backtest_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      forecast_backtest_runs: {
        Row: {
          config: Json
          created_at: string
          horizons: number[]
          id: string
          model_name: string
          model_version: string | null
          n_source_rows: number
          notes: string | null
          train_max_date: string | null
          train_min_date: string | null
        }
        Insert: {
          config?: Json
          created_at?: string
          horizons: number[]
          id?: string
          model_name: string
          model_version?: string | null
          n_source_rows?: number
          notes?: string | null
          train_max_date?: string | null
          train_min_date?: string | null
        }
        Update: {
          config?: Json
          created_at?: string
          horizons?: number[]
          id?: string
          model_name?: string
          model_version?: string | null
          n_source_rows?: number
          notes?: string | null
          train_max_date?: string | null
          train_min_date?: string | null
        }
        Relationships: []
      }
      google_health_daily_metrics: {
        Row: {
          created_at: string
          deep_sleep_minutes: number | null
          google_health_steps_source: string | null
          hrv_ms: number | null
          id: string
          metric_date: string
          rhr_bpm: number | null
          sleep_bed_at: string | null
          sleep_minutes: number | null
          sleep_wake_at: string | null
          step_count: number | null
          synced_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          deep_sleep_minutes?: number | null
          google_health_steps_source?: string | null
          hrv_ms?: number | null
          id?: string
          metric_date: string
          rhr_bpm?: number | null
          sleep_bed_at?: string | null
          sleep_minutes?: number | null
          sleep_wake_at?: string | null
          step_count?: number | null
          synced_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          deep_sleep_minutes?: number | null
          google_health_steps_source?: string | null
          hrv_ms?: number | null
          id?: string
          metric_date?: string
          rhr_bpm?: number | null
          sleep_bed_at?: string | null
          sleep_minutes?: number | null
          sleep_wake_at?: string | null
          step_count?: number | null
          synced_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_google_health_daily_metrics_daily_logs"
            columns: ["user_id", "metric_date"]
            isOneToOne: true
            referencedRelation: "daily_logs"
            referencedColumns: ["user_id", "log_date"]
          },
        ]
      }
      menu_master: {
        Row: {
          created_at: string | null
          id: string
          name: string
          recipe: Json
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          recipe: Json
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          recipe?: Json
          user_id?: string | null
        }
        Relationships: []
      }
      predictions: {
        Row: {
          created_at: string
          ds: string
          id: number
          model_version: string
          yhat: number
        }
        Insert: {
          created_at?: string
          ds: string
          id?: number
          model_version: string
          yhat: number
        }
        Update: {
          created_at?: string
          ds?: string
          id?: number
          model_version?: string
          yhat?: number
        }
        Relationships: []
      }
      settings: {
        Row: {
          key: string
          updated_at: string | null
          user_id: string | null
          value_num: number | null
          value_str: string | null
        }
        Insert: {
          key: string
          updated_at?: string | null
          user_id?: string | null
          value_num?: number | null
          value_str?: string | null
        }
        Update: {
          key?: string
          updated_at?: string | null
          user_id?: string | null
          value_num?: number | null
          value_str?: string | null
        }
        Relationships: []
      }
      seasons: {
        Row: {
          created_at: string
          end_date: string | null
          end_weight: number | null
          id: number
          monthly_plan_overrides: Json
          monthly_plan_snapshot: Json | null
          monthly_plan_start_date: string | null
          monthly_plan_start_month: string | null
          monthly_plan_start_weight: number | null
          name: string
          phase: string
          start_date: string
          start_weight: number
          status: string
          target_date: string
          target_weight: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          end_date?: string | null
          end_weight?: number | null
          id?: number
          monthly_plan_overrides?: Json
          monthly_plan_snapshot?: Json | null
          monthly_plan_start_date?: string | null
          monthly_plan_start_month?: string | null
          monthly_plan_start_weight?: number | null
          name: string
          phase: string
          start_date: string
          start_weight: number
          status?: string
          target_date: string
          target_weight?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          end_date?: string | null
          end_weight?: number | null
          id?: number
          monthly_plan_overrides?: Json
          monthly_plan_snapshot?: Json | null
          monthly_plan_start_date?: string | null
          monthly_plan_start_month?: string | null
          monthly_plan_start_weight?: number | null
          name?: string
          phase?: string
          start_date?: string
          start_weight?: number
          status?: string
          target_date?: string
          target_weight?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      app_auth_state: { Args: never; Returns: string }
      weekly_forecast_mode: { Args: never; Returns: string }
      append_forecast_weeks: { Args: { batch: Json }; Returns: undefined }
      end_active_season: {
        Args: {
          p_end_date: string
          p_expected_active_season_id: number
          p_expected_active_season_updated_at: string
          p_plan_snapshot: Json
        }
        Returns: number
      }
      resolve_season_id: {
        Args: { p_log_date: string; p_user_id: string }
        Returns: number
      }
      save_daily_nutrition_once: {
        Args: { p_log_date: string; p_fields: Json; p_mode: string; p_request_id: string; p_expected_revision: string | null }
        Returns: string
      }
      save_daily_log_with_status: {
        Args: { p_fields: Json; p_log_date: string }
        Returns: undefined
      }
      save_daily_log_partial: {
        Args: { p_fields: Json; p_log_date: string }
        Returns: undefined
      }
      start_or_switch_season: {
        Args: {
          p_expected_active_season_id: number | null
          p_expected_active_season_updated_at: string | null
          p_name: string
          p_phase: string
          p_previous_plan_snapshot: Json | null
          p_start_date: string
          p_target_date: string
          p_target_weight: number
        }
        Returns: number
      }
      update_completed_season: {
        Args: {
          p_end_date: string
          p_expected_completed_season_id: number
          p_expected_completed_season_updated_at: string
          p_name: string
          p_phase: string
        }
        Returns: number
      }
      update_active_season_goal: {
        Args: {
          p_expected_active_season_id: number
          p_expected_active_season_updated_at: string
          p_target_date: string
          p_target_weight: number
        }
        Returns: number
      }
      update_active_season_plan_overrides: {
        Args: {
          p_expected_active_season_id: number
          p_expected_active_season_updated_at: string
          p_overrides: Json
          p_reset_all: boolean
        }
        Returns: number
      }
      update_active_season_plan_start: {
        Args: {
          p_expected_active_season_id: number
          p_expected_active_season_updated_at: string
          p_plan_start_date: string
        }
        Returns: number
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  private: {
    Enums: {
      google_health_connection_status: [
        "not_connected",
        "connected",
        "scope_missing",
        "reauthorization_required",
        "error",
      ],
    },
  },
  public: {
    Enums: {},
  },
} as const

// ── Convenience type aliases ──────────────────────────────────────────────────
type OptionalUserId<Row extends { user_id: string | null }> =
  Omit<Row, "user_id"> & { user_id?: string | null };

type DailyLogRow = Database["public"]["Tables"]["daily_logs"]["Row"];
export type DailyLog = Omit<OptionalUserId<DailyLogRow>, "season_id" | "nutrition_status" | "nutrition_revision"> & {
  nutrition_revision?: string;
  nutrition_status?: DailyLogRow["nutrition_status"];
  season_id?: number | null;
};

/**
 * Dashboard 専用の daily_logs projection 型。
 * fetchDashboardDailyLogs() が取得する列に対応する（#577 で is_tanning_day / is_posing_day 追加、#710 で旧歩数・睡眠・断食列を削除）。
 * #765 で月別の所属表示用に season_id を取得列へ追加。
 * ホームでは食事の状態と追記可否の判定に nutrition_status と nutrition_revision を使う。
 *
 * 除外列:
 *   - note     : Dashboard のいずれの関数・コンポーネントでも参照されない
 *   - leg_flag : Dashboard では参照されない（training_type から導出される派生値）
 *
 * DailyLog は DashboardDailyLog の全プロパティを含む（plus note / leg_flag）ため、
 * DailyLog[] は DashboardDailyLog[] を受け入れる関数に渡せる（後方互換）。
 */
export type DashboardDailyLog = Omit<DailyLog, "note" | "leg_flag">;

/**
 * Macro ページ専用の daily_logs projection 型。
 * fetchMacroDailyLogs() が取得する 8 列に対応する。
 *
 * 除外列: is_* フラグ / had_bowel_movement / training_type / work_mode /
 *         note / leg_flag / updated_at — Macro 計算で不要なため除外。
 */
export type MacroDailyLog = Pick<DailyLog, "log_date" | "weight" | "calories" | "protein" | "fat" | "carbs" | "season_id" | "nutrition_status">;

/**
 * TDEE ページ専用の daily_logs projection 型。
 * fetchTdeeDailyLogs() が取得する 5 列に対応する。
 *
 * 除外列: protein / fat / carbs / is_* フラグ / had_bowel_movement /
 *         training_type / work_mode / note / leg_flag / updated_at — TDEE 計算で不要なため除外。
 */
export type TdeeDailyLog = Pick<DailyLog, "log_date" | "weight" | "calories" | "season_id" | "nutrition_status">;

export type GoogleHealthDailyMetricRow = Database["public"]["Tables"]["google_health_daily_metrics"]["Row"];
export type GoogleHealthConnectionRow = Database["private"]["Tables"]["google_health_connections"]["Row"];
export type GoogleHealthConnectionStatus = Database["private"]["Enums"]["google_health_connection_status"];

export type FoodMaster  = OptionalUserId<Database["public"]["Tables"]["food_master"]["Row"]>;
export type MenuMaster  = OptionalUserId<Database["public"]["Tables"]["menu_master"]["Row"]>;
export type Setting     = OptionalUserId<Database["public"]["Tables"]["settings"]["Row"]>;
export type SeasonRow   = Database["public"]["Tables"]["seasons"]["Row"];
export type Prediction  = Database["public"]["Tables"]["predictions"]["Row"];
export type AnalyticsCache = Database["public"]["Tables"]["analytics_cache"]["Row"];
type CareerLogRow = Database["public"]["Tables"]["career_logs"]["Row"];
export type CareerLog = Omit<CareerLogRow, "season_id" | "user_id"> & {
  season_id?: number;
  user_id?: string;
};

/** menu_master.recipe JSONB の要素型 (旧版: {name, amount}) */
export interface RecipeItem {
  name: string;   // food_master.name と対応
  amount: number;
  unit?: "g" | "mL"; // 単位のない旧セットはg
}

/**
 * analytics_cache["enriched_logs"] の payload 要素型。
 *
 * canonical source: ml-pipeline/enrich.py (batch)
 * - tdee_estimated : 実測日のSMA7差分を日割りし、後方7暦日の中央値を採用（3日以上）
 *                   係数: KCAL_PER_KG_FAT = 7200 kcal/kg (Hall et al., 2012)
 * - avg_tdee_7d    : 後方 7 日の tdee_estimated 平均 (min_periods=3)
 *                   短期変化確認用。front 側で再平均しないこと。
 * - avg_tdee_14d   : 後方 14 日の tdee_estimated 平均 (min_periods=7)
 *                   傾向判断用の基準線。front 側で再平均しないこと。
 * - avg_calories_7d: 後方 7 日の摂取カロリー平均 (min_periods=1)
 *                   front 側で再平均しないこと。この値をそのまま表示する。
 *
 * avg_tdee_7d / avg_tdee_14d / avg_calories_7d は新規追加フィールドのため、
 * 古いバッチ結果では undefined になる場合がある。必ず ?? null で fallback すること。
 */
export interface EnrichedLogPayloadRow {
  log_date: string;
  weight_sma7: number | null;
  /** 推定 TDEE (kcal/日)。canonical source: enrich.py */
  tdee_estimated: number | null;
  /** 推定候補が非正・非有限で除外された日。旧形式にはない。 */
  tdee_invalid?: boolean;
  /** 後方 7 日の推定 TDEE 平均 (kcal/日)。enrich.py で事前計算済み。短期変化確認用。 */
  avg_tdee_7d?: number | null;
  /** 後方 14 日の推定 TDEE 平均 (kcal/日)。enrich.py で事前計算済み。傾向判断用の基準線。 */
  avg_tdee_14d?: number | null;
  /** 後方 7 日の摂取カロリー平均 (kcal/日)。enrich.py で事前計算済み。 */
  avg_calories_7d?: number | null;
}

// ── Backtest table aliases ────────────────────────────────────────────────────
export type ForecastBacktestRun =
  Database["public"]["Tables"]["forecast_backtest_runs"]["Row"];
export type ForecastBacktestMetric =
  Database["public"]["Tables"]["forecast_backtest_metrics"]["Row"];
export type ForecastBacktestPrediction =
  Database["public"]["Tables"]["forecast_backtest_predictions"]["Row"];
