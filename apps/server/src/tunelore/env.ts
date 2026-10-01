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

/** Lazy view of the env so tests can set `process.env` before first access. */
export const tuneloreEnv: TuneloreEnv = new Proxy({} as TuneloreEnv, {
  get: (_target, key) => getTuneloreEnv()[key as keyof TuneloreEnv],
  ownKeys: () => Reflect.ownKeys(getTuneloreEnv()),
  getOwnPropertyDescriptor: (_target, key) => ({
    enumerable: true,
    configurable: true,
    value: getTuneloreEnv()[key as keyof TuneloreEnv],
  }),
});
