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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_photo_push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          p256dh: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          p256dh: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          p256dh?: string
        }
        Relationships: []
      }
      client_errors: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          kind: string
          memory_mb: number | null
          message: string
          route: string | null
          stack: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          kind: string
          memory_mb?: number | null
          message: string
          route?: string | null
          stack?: string | null
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          kind?: string
          memory_mb?: number | null
          message?: string
          route?: string | null
          stack?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      contact_messages: {
        Row: {
          created_at: string
          email: string
          handled: boolean
          id: string
          message: string
          name: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          handled?: boolean
          id?: string
          message: string
          name: string
          subject?: string
        }
        Update: {
          created_at?: string
          email?: string
          handled?: boolean
          id?: string
          message?: string
          name?: string
          subject?: string
        }
        Relationships: []
      }
      gallery_items: {
        Row: {
          caption: string
          created_at: string
          height: number | null
          id: string
          image_url: string | null
          sort_order: number
          thumb_url: string | null
          video_url: string | null
          width: number | null
          year: number
        }
        ComputedFields: never
        Insert: {
          caption?: string
          created_at?: string
          height?: number | null
          id?: string
          image_url?: string | null
          sort_order?: number
          thumb_url?: string | null
          video_url?: string | null
          width?: number | null
          year: number
        }
        Update: {
          caption?: string
          created_at?: string
          height?: number | null
          id?: string
          image_url?: string | null
          sort_order?: number
          thumb_url?: string | null
          video_url?: string | null
          width?: number | null
          year?: number
        }
        Relationships: []
      }
      guestbook_entries: {
        Row: {
          approved: boolean
          created_at: string
          email: string
          id: string
          message: string
          name: string
          place: string
          reply: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          created_at?: string
          email?: string
          id?: string
          message: string
          name: string
          place?: string
          reply?: string
        }
        Update: {
          approved?: boolean
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          place?: string
          reply?: string
        }
        Relationships: []
      }
      job_runs: {
        Row: {
          closed: number
          created: number
          detected: number
          job: string
          note: string | null
          notified: number
          ran_at: string
        }
        ComputedFields: never
        Insert: {
          closed?: number
          created?: number
          detected?: number
          job: string
          note?: string | null
          notified?: number
          ran_at?: string
        }
        Update: {
          closed?: number
          created?: number
          detected?: number
          job?: string
          note?: string | null
          notified?: number
          ran_at?: string
        }
        Relationships: []
      }
      knowledge_articles: {
        Row: {
          body: string
          cover_url: string | null
          created_at: string | null
          id: string
          kind: string
          published: boolean
          published_at: string
          slug: string
          sort_order: number
          summary: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          cover_url?: string | null
          created_at?: string | null
          id?: string
          kind?: string
          published?: boolean
          published_at?: string
          slug: string
          sort_order?: number
          summary?: string
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          cover_url?: string | null
          created_at?: string | null
          id?: string
          kind?: string
          published?: boolean
          published_at?: string
          slug?: string
          sort_order?: number
          summary?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      likes: {
        Row: {
          created_at: string
          id: string
          target_id: string
          target_type: string
          visitor_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          target_id: string
          target_type: string
          visitor_id: string
        }
        Update: {
          created_at?: string
          id?: string
          target_id?: string
          target_type?: string
          visitor_id?: string
        }
        Relationships: []
      }
      photo_submissions: {
        Row: {
          author: string
          created_at: string
          id: string
          image_path: string
          note: string
          place: string
          seen: boolean
        }
        ComputedFields: never
        Insert: {
          author?: string
          created_at?: string
          id?: string
          image_path: string
          note?: string
          place?: string
          seen?: boolean
        }
        Update: {
          author?: string
          created_at?: string
          id?: string
          image_path?: string
          note?: string
          place?: string
          seen?: boolean
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          hazards: string[] | null
          id: string
          min_level: number
          p256dh: string
          region_ids: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          hazards?: string[] | null
          id?: string
          min_level?: number
          p256dh: string
          region_ids?: string[]
          updated_at?: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          hazards?: string[] | null
          id?: string
          min_level?: number
          p256dh?: string
          region_ids?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      rain_daily_overrides: {
        Row: {
          day: string
          origin: string
          rain_sum: number
          station_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          day: string
          origin?: string
          rain_sum: number
          station_id: string
          updated_at?: string
        }
        Update: {
          day?: string
          origin?: string
          rain_sum?: number
          station_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rain_daily_overrides_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "stations"
            referencedColumns: ["id"]
          },
        ]
      }
      readings: {
        Row: {
          created_at: string
          dew_point: number | null
          humidity: number | null
          id: string
          measured_at: string
          pressure: number | null
          rain_inc: number | null
          rain_rate: number | null
          station_id: string
          temperature: number | null
          wind_dir: number | null
          wind_gust: number | null
          wind_speed: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dew_point?: number | null
          humidity?: number | null
          id?: string
          measured_at: string
          pressure?: number | null
          rain_inc?: number | null
          rain_rate?: number | null
          station_id: string
          temperature?: number | null
          wind_dir?: number | null
          wind_gust?: number | null
          wind_speed?: number | null
        }
        Update: {
          created_at?: string
          dew_point?: number | null
          humidity?: number | null
          id?: string
          measured_at?: string
          pressure?: number | null
          rain_inc?: number | null
          rain_rate?: number | null
          station_id?: string
          temperature?: number | null
          wind_dir?: number | null
          wind_gust?: number | null
          wind_speed?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "readings_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "stations"
            referencedColumns: ["id"]
          },
        ]
      }
      readings_daily: {
        Row: {
          day: string
          dew_point_avg: number | null
          humidity_avg: number | null
          pressure_avg: number | null
          rain_sum: number | null
          station_id: string
          temp_avg: number | null
          temp_max: number | null
          temp_max_at: string | null
          temp_min: number | null
          temp_min_at: string | null
          wind_avg: number | null
          wind_dir_avg: number | null
          wind_max_gust: number | null
          wind_max_gust_at: string | null
        }
        ComputedFields: never
        Insert: {
          day: string
          dew_point_avg?: number | null
          humidity_avg?: number | null
          pressure_avg?: number | null
          rain_sum?: number | null
          station_id: string
          temp_avg?: number | null
          temp_max?: number | null
          temp_max_at?: string | null
          temp_min?: number | null
          temp_min_at?: string | null
          wind_avg?: number | null
          wind_dir_avg?: number | null
          wind_max_gust?: number | null
          wind_max_gust_at?: string | null
        }
        Update: {
          day?: string
          dew_point_avg?: number | null
          humidity_avg?: number | null
          pressure_avg?: number | null
          rain_sum?: number | null
          station_id?: string
          temp_avg?: number | null
          temp_max?: number | null
          temp_max_at?: string | null
          temp_min?: number | null
          temp_min_at?: string | null
          wind_avg?: number | null
          wind_dir_avg?: number | null
          wind_max_gust?: number | null
          wind_max_gust_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "readings_daily_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "stations"
            referencedColumns: ["id"]
          },
        ]
      }
      readings_hourly: {
        Row: {
          dew_point_avg: number | null
          hour_start: string
          humidity_avg: number | null
          pressure_avg: number | null
          rain_sum: number | null
          station_id: string
          temp_avg: number | null
          temp_max: number | null
          temp_min: number | null
          wind_avg: number | null
          wind_dir_avg: number | null
          wind_max_gust: number | null
        }
        ComputedFields: never
        Insert: {
          dew_point_avg?: number | null
          hour_start: string
          humidity_avg?: number | null
          pressure_avg?: number | null
          rain_sum?: number | null
          station_id: string
          temp_avg?: number | null
          temp_max?: number | null
          temp_min?: number | null
          wind_avg?: number | null
          wind_dir_avg?: number | null
          wind_max_gust?: number | null
        }
        Update: {
          dew_point_avg?: number | null
          hour_start?: string
          humidity_avg?: number | null
          pressure_avg?: number | null
          rain_sum?: number | null
          station_id?: string
          temp_avg?: number | null
          temp_max?: number | null
          temp_min?: number | null
          wind_avg?: number | null
          wind_dir_avg?: number | null
          wind_max_gust?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "readings_hourly_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "stations"
            referencedColumns: ["id"]
          },
        ]
      }
      site_content: {
        Row: {
          content: NonNullable<Json>
          key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content?: NonNullable<Json>
          key: string
          updated_at?: string
        }
        Update: {
          content?: NonNullable<Json>
          key?: string
          updated_at?: string
        }
        Relationships: []
      }
      station_temperature_norms: {
        Row: {
          cell_e: number
          cell_n: number
          months: number[]
          period_from: number
          period_to: number
          rain_months: number[] | null
          rain_year: number | null
          source: string
          source_generated: string | null
          station_id: string
          updated_at: string
          year: number
        }
        ComputedFields: never
        Insert: {
          cell_e: number
          cell_n: number
          months: number[]
          period_from?: number
          period_to?: number
          rain_months?: number[] | null
          rain_year?: number | null
          source?: string
          source_generated?: string | null
          station_id: string
          updated_at?: string
          year: number
        }
        Update: {
          cell_e?: number
          cell_n?: number
          months?: number[]
          period_from?: number
          period_to?: number
          rain_months?: number[] | null
          rain_year?: number | null
          source?: string
          source_generated?: string | null
          station_id?: string
          updated_at?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "station_temperature_norms_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: true
            referencedRelation: "stations"
            referencedColumns: ["id"]
          },
        ]
      }
      stations: {
        Row: {
          alt: number | null
          created_at: string
          dew_point: number | null
          humidity: number | null
          id: string
          kind: string
          lat: number
          lon: number
          measured_at: string | null
          name: string
          pressure: number | null
          push_enabled: boolean
          push_token: string
          rain_daily: number | null
          rain_rate: number | null
          temperature: number | null
          updated_at: string
          wind_dir: number | null
          wind_gust: number | null
          wind_gust_daily: number | null
          wind_speed: number | null
        }
        ComputedFields: never
        Insert: {
          alt?: number | null
          created_at?: string
          dew_point?: number | null
          humidity?: number | null
          id?: string
          kind?: string
          lat: number
          lon: number
          measured_at?: string | null
          name: string
          pressure?: number | null
          push_enabled?: boolean
          push_token?: string
          rain_daily?: number | null
          rain_rate?: number | null
          temperature?: number | null
          updated_at?: string
          wind_dir?: number | null
          wind_gust?: number | null
          wind_gust_daily?: number | null
          wind_speed?: number | null
        }
        Update: {
          alt?: number | null
          created_at?: string
          dew_point?: number | null
          humidity?: number | null
          id?: string
          kind?: string
          lat?: number
          lon?: number
          measured_at?: string | null
          name?: string
          pressure?: number | null
          push_enabled?: boolean
          push_token?: string
          rain_daily?: number | null
          rain_rate?: number | null
          temperature?: number | null
          updated_at?: string
          wind_dir?: number | null
          wind_gust?: number | null
          wind_gust_daily?: number | null
          wind_speed?: number | null
        }
        Relationships: []
      }
      ticker_posts: {
        Row: {
          body: string
          created_at: string
          id: string
          image_url: string | null
          link_url: string | null
          product: string | null
          product_value: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          image_url?: string | null
          link_url?: string | null
          product?: string | null
          product_value?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          image_url?: string | null
          link_url?: string | null
          product?: string | null
          product_value?: string | null
        }
        Relationships: []
      }
      visit_days: {
        Row: {
          day: string
          views: number
          visits: number
        }
        ComputedFields: never
        Insert: {
          day: string
          views?: number
          visits?: number
        }
        Update: {
          day?: string
          views?: number
          visits?: number
        }
        Relationships: []
      }
      warning_regions: {
        Row: {
          region_id: string
          warning_id: string
        }
        ComputedFields: never
        Insert: {
          region_id: string
          warning_id: string
        }
        Update: {
          region_id?: string
          warning_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "warning_regions_warning_id_fkey"
            columns: ["warning_id"]
            isOneToOne: false
            referencedRelation: "warnings"
            referencedColumns: ["id"]
          },
        ]
      }
      warnings: {
        Row: {
          active: boolean
          advisory: boolean
          auto_key: string | null
          created_at: string
          description: string
          hazard: string
          id: string
          impact: string
          level: number
          notified_at: string | null
          params: NonNullable<Json>
          peak_phase: string | null
          source: string
          test: boolean
          title: string | null
          updated_at: string
          valid_from: string
          valid_to: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          advisory?: boolean
          auto_key?: string | null
          created_at?: string
          description?: string
          hazard: string
          id?: string
          impact?: string
          level: number
          notified_at?: string | null
          params?: NonNullable<Json>
          peak_phase?: string | null
          source?: string
          test?: boolean
          title?: string | null
          updated_at?: string
          valid_from?: string
          valid_to: string
        }
        Update: {
          active?: boolean
          advisory?: boolean
          auto_key?: string | null
          created_at?: string
          description?: string
          hazard?: string
          id?: string
          impact?: string
          level?: number
          notified_at?: string | null
          params?: NonNullable<Json>
          peak_phase?: string | null
          source?: string
          test?: boolean
          title?: string | null
          updated_at?: string
          valid_from?: string
          valid_to?: string
        }
        Relationships: []
      }
      weather_report_drafts: {
        Row: {
          content: NonNullable<Json>
          id: string
          saved_at: string
        }
        ComputedFields: never
        Insert: {
          content?: NonNullable<Json>
          id?: string
          saved_at?: string
        }
        Update: {
          content?: NonNullable<Json>
          id?: string
          saved_at?: string
        }
        Relationships: []
      }
      weather_report_versions: {
        Row: {
          archived_at: string
          content: NonNullable<Json>
          id: string
          published_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string
          content: NonNullable<Json>
          id?: string
          published_at: string
        }
        Update: {
          archived_at?: string
          content?: NonNullable<Json>
          id?: string
          published_at?: string
        }
        Relationships: []
      }
      weather_reports: {
        Row: {
          body: string
          days: NonNullable<Json>
          forecast: string
          forecast_title: string
          id: string
          outlook_title: string
          published_at: string
          situation: string
          summary: string
          symbol: number
          title: string
          trend: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          days?: NonNullable<Json>
          forecast?: string
          forecast_title?: string
          id?: string
          outlook_title?: string
          published_at?: string
          situation?: string
          summary?: string
          symbol?: number
          title?: string
          trend?: string
        }
        Update: {
          body?: string
          days?: NonNullable<Json>
          forecast?: string
          forecast_title?: string
          id?: string
          outlook_title?: string
          published_at?: string
          situation?: string
          summary?: string
          symbol?: number
          title?: string
          trend?: string
        }
        Relationships: []
      }
      webcam_fog_observations: {
        Row: {
          camera_key: string
          checked_at: string
          confidence: number
          image_hash: string
          image_time: string | null
          lat: number
          lon: number
          name: string
          reason: string
          status: string
        }
        ComputedFields: never
        Insert: {
          camera_key: string
          checked_at?: string
          confidence?: number
          image_hash: string
          image_time?: string | null
          lat: number
          lon: number
          name: string
          reason?: string
          status?: string
        }
        Update: {
          camera_key?: string
          checked_at?: string
          confidence?: number
          image_hash?: string
          image_time?: string | null
          lat?: number
          lon?: number
          name?: string
          reason?: string
          status?: string
        }
        Relationships: []
      }
      webcam_fog_runner: {
        Row: {
          id: boolean
          last_error: string | null
          last_run: string | null
          lease_until: string
          paused: boolean
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          last_error?: string | null
          last_run?: string | null
          lease_until?: string
          paused?: boolean
        }
        Update: {
          id?: boolean
          last_error?: string | null
          last_run?: string | null
          lease_until?: string
          paused?: boolean
        }
        Relationships: []
      }
    }
    Views: {
      radar_cron_health: {
        Row: {
          duration_s: number | null
          end_time: string | null
          return_message: string | null
          start_time: string | null
          status: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      aggregate_daily: { Args: { _since?: string }; Returns: undefined }
      aggregate_hourly: { Args: { _since?: string }; Returns: undefined }
      claim_webcam_fog_run: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      count_visit: {
        Args: { p_day: string; p_visit: boolean }
        Returns: undefined
      }
      like_counts: {
        Args: { p_type: string }
        Returns: {
          likes: number
          target_id: string
        }[]
      }
      refresh_station_current: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      save_article_order: {
        Args: { p_ids: string[]; p_kind: string; p_mode: string }
        Returns: undefined
      }
      station_mirror_cursors: {
        Args: Record<PropertyKey, never>
        Returns: {
          daily_day: string
          hourly_at: string
          readings_at: string
        }[]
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
