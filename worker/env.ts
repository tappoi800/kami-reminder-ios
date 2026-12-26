export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  VAPID_SUBJECT: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  REQUIRE_ACCESS_JWT?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  LOCAL_USER_ID?: string;
  LOCAL_USER_EMAIL?: string;
  LOCAL_USER_NAME?: string;
}
