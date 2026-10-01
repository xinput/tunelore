export interface TuneloreEnv {
  RELEASE_CRON: string;
  TICKETMASTER_API_KEY?: string;
  JAMBASE_API_KEY?: string;
  EVENTS_DEFAULT_RADIUS_KM: number;
}

export function getTuneloreEnv(): TuneloreEnv {
  const radius = Number(process.env.EVENTS_DEFAULT_RADIUS_KM);
  return {
    RELEASE_CRON: process.env.RELEASE_CRON || "0 8 * * *",
    TICKETMASTER_API_KEY: process.env.TICKETMASTER_API_KEY || undefined,
    JAMBASE_API_KEY: process.env.JAMBASE_API_KEY || undefined,
    EVENTS_DEFAULT_RADIUS_KM:
      Number.isFinite(radius) && radius > 0 ? radius : 65,
  };
}
