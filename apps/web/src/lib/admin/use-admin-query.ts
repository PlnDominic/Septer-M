'use client';

import { useCallback, useEffect, useState } from 'react';
import { orderErrorMessage } from '@/lib/api';
import { useAdminApi } from './use-admin-api';

/** GETs an admin endpoint, re-fetching when the path or `refreshKey` changes. `data` keeps the last good value while a new one loads. */
export function useAdminQuery<T>(path: string, refreshKey?: unknown) {
  const call = useAdminApi();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    call<T>(path)
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e) => live && setError(orderErrorMessage(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [call, path, nonce, refreshKey]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, reload };
}
