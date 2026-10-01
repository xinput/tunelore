import { isAxiosError } from "axios";
import { useCallback, useEffect, useState } from "react";

export function useTuneloreFeed<T>(
  call: () => Promise<{ data: T }>,
  deps: unknown[] = [],
): { data: T | null; error: boolean; reload: () => void } {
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
  return { data, error, reload };
}
