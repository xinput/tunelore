import { useState, useRef, useEffect } from "react";

import { DEFAULT_ITEMS_TO_LOAD } from "../apis/api";
import { Interval } from "../intervals";

export function useInfiniteScroll<T>(
  interval: Interval,
  call: (
    start: Date,
    end: Date,
    nb: number,
    offset: number,
  ) => Promise<{ data: T[] }>,
  filter?: (item: T) => boolean,
) {
  const [items, setItems] = useState<T[]>([]);
  const [hasMore, setHasMore] = useState(true);

  const ref = useRef<(force?: boolean) => void>(() => {});
  /** Counts the lists; a page of an older list (interval) is dropped. */
  const list = useRef(0);

  ref.current = async (isNew = false) => {
    if (!hasMore && !isNew) return;
    const current = list.current;
    try {
      const result = await call(
        interval.start,
        interval.end,
        DEFAULT_ITEMS_TO_LOAD,
        isNew ? 0 : items.length,
      );
      if (current !== list.current) return;
      const filteredData = filter ? result.data.filter(filter) : result.data;
      if (isNew) {
        setItems([...filteredData]);
      } else {
        setItems([...items, ...filteredData]);
      }
      setHasMore(result.data.length === DEFAULT_ITEMS_TO_LOAD);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    setHasMore(true);
    setItems([]);
    list.current += 1;
    const timer = setTimeout(() => ref.current?.(true), 0);
    return () => {
      clearTimeout(timer);
      list.current += 1;
    };
  }, [interval]);

  return { items, hasMore, onNext: ref.current };
}
