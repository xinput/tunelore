import { isAxiosError } from "axios";
import { useCallback, useEffect, useState } from "react";

export type TuneloreFeed<T> = {
  data: T | null;
  error: boolean;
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
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(false);
    call()
      .then((result) => {
        if (!cancelled) setData(result.data);
      })
      .catch((e) => {
        if (!(isAxiosError(e) && e.response?.status === 401)) console.error(e);
        if (!cancelled) setError(true);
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
  return { data, error, reload, mutate };
}
