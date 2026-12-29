'use client';

import { useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { api, apiEnabled, orderErrorMessage } from '@/lib/api';

export function DeleteAccount() {
  const { session, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!apiEnabled) return null;

  const remove = async () => {
    if (!window.confirm('Delete your account? Your sign-in and reviews are removed. We keep order records for tax purposes. This cannot be undone.')) return;
    setBusy(true);
    setError(null);
    try {
      await api('/me', { method: 'DELETE', token: session?.access_token });
      await signOut();
    } catch (e) {
      setError(orderErrorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="mt-12 border-t border-line pt-6">
      <button type="button" disabled={busy} onClick={() => void remove()} className="text-sm text-red-700 underline disabled:opacity-50">
        {busy ? 'Deleting…' : 'Delete my account'}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
