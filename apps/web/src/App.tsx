import type { ApiErrorBody, PublicUser } from '@mylab/shared';
import { useEffect, useState } from 'react';

type Status =
  | { state: 'loading' }
  | { state: 'ready'; api: boolean; user: PublicUser | null; authError?: string };

// Placeholder until the login and user-management pages (build step 4).
export function App() {
  const [status, setStatus] = useState<Status>({ state: 'loading' });

  useEffect(() => {
    void (async () => {
      const health = await fetch('/api/health').catch(() => null);
      const me = await fetch('/api/auth/me').catch(() => null);
      let user: PublicUser | null = null;
      let authError: string | undefined;
      if (me?.ok) {
        user = ((await me.json()) as { user: PublicUser }).user;
      } else if (me) {
        authError = ((await me.json().catch(() => null)) as ApiErrorBody | null)?.error.code;
      }
      setStatus({ state: 'ready', api: health?.ok ?? false, user, authError });
    })();
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem' }}>
      <h1>mylab</h1>
      {status.state === 'loading' ? (
        <p>Checking API…</p>
      ) : (
        <ul>
          <li>API: {status.api ? 'reachable' : 'unreachable'}</li>
          <li>
            Session:{' '}
            {status.user
              ? `${status.user.displayName} (${status.user.role})`
              : `none${status.authError ? ` — ${status.authError}` : ''}`}
          </li>
        </ul>
      )}
    </main>
  );
}
