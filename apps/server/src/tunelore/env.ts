export interface TuneloreEnv {
  TICKETMASTER_API_KEY?: string;
  JAMBASE_API_KEY?: string;
  LASTFM_API_KEY?: string;
  EVENTS_DEFAULT_RADIUS_KM: number;
}

export function getTuneloreEnv(): TuneloreEnv {
  const radius = Number(process.env.EVENTS_DEFAULT_RADIUS_KM);
  return {
    TICKETMASTER_API_KEY: process.env.TICKETMASTER_API_KEY || undefined,
    JAMBASE_API_KEY: process.env.JAMBASE_API_KEY || undefined,
    LASTFM_API_KEY: process.env.LASTFM_API_KEY || undefined,
    EVENTS_DEFAULT_RADIUS_KM:
      Number.isFinite(radius) && radius > 0 ? radius : 65,
  };
}
