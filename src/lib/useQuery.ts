import { useCallback, useEffect, useState } from 'react';
import { getJSON, sendJSON } from '../lib/api';

export function useQuery<T = unknown>(path: string, deps: unknown[] = [], refetchMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchData = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await getJSON(path);
      setData(d as T);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load');
    } finally {
      setBusy(false);
    }
  }, deps);

  useEffect(() => {
    void fetchData();
    let t: ReturnType<typeof setTimeout>;
    if (refetchMs > 0) {
      t = setInterval(() => void fetchData(), refetchMs);
    }
    return () => { if (t) clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchData, refetchMs]);

  const refetch = useCallback(() => { void fetchData(); }, [fetchData]);
  return { data, error, busy, refetch };
}

export function useMutation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (path: string, body?: unknown, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'POST') => {
    setBusy(true);
    setError(null);
    try {
      const res = await sendJSON(method, path, body);
      setBusy(false);
      return res;
    } catch (e: any) {
      setBusy(false);
      setError(e?.message ?? 'Request failed');
      return null;
    }
  }, []);

  return { run, busy, error };
}
