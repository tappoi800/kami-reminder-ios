import { useCallback, useEffect, useState } from 'react';
import { APP_ACTIVE_EVENT } from '../config';

export function useAsync<T>(loader: () => Promise<T>, dependencies: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      setData(await loader());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencies);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    // Time has passed while the app was away: reminders may have moved to the history.
    const refresh = () => { void load(true); };
    window.addEventListener(APP_ACTIVE_EVENT, refresh);
    return () => window.removeEventListener(APP_ACTIVE_EVENT, refresh);
  }, [load]);
  const reload = useCallback(() => load(), [load]);
  return { data, setData, error, loading, reload };
}

