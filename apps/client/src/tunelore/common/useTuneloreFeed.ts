import { isAxiosError } from "axios";
import { useCallback, useEffect, useRef, useState } from "react";

export type TuneloreFeed<T> = {
  data: T | null;
  /** The load failed and there is no data to show. */
  error: boolean;
  /** HTTP status of the failed load, if the server answered. */
  status?: number;
  /** A load is in flight (the first one or a reload). */
  loading: boolean;
  /** Load again; the current data stays on screen until the new data arrives. */
  reload: () => void;
  /** Update the loaded data in place (optimistic changes), keeping the list on screen. */
  mutate: (fn: (current: T) => T) => void;
};

export function useTuneloreFeed<T>(
  call: () => Promise<{ data: T }>,
  deps: unknown[] = [],
): TuneloreFeed<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const [status, setStatus] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const dataRef = useRef<T | null>(null);
  dataRef.current = data;

  // Other data (another concert, another artist): drop the old one. Runs
  // before the load below, so a reload alone keeps the data on screen.
  useEffect(() => {
    dataRef.current = null;
    setData(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    setStatus(undefined);
    call()
      .then((result) => {
        if (!cancelled) setData(result.data);
      })
      .catch((e) => {
        if (!(isAxiosError(e) && e.response?.status === 401)) console.error(e);
        if (cancelled) return;
        // A failed reload keeps the data that is already on screen
        if (dataRef.current === null) {
          setError(true);
          setStatus(isAxiosError(e) ? e.response?.status : undefined);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, ...deps]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const mutate = useCallback(
    (fn: (current: T) => T) =>
      setData((current) => (current === null ? current : fn(current))),
    [],
  );
  return { data, error, status, loading, reload, mutate };
}
