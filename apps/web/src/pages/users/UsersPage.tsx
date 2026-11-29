import type { PublicUser } from '@mylab/shared';
import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../../api/client';
import { usersApi } from '../../api/endpoints';
import { useAuth, useCurrentUser } from '../../auth/auth-context';
import { CreateUserForm } from './CreateUserForm';
import { TemporaryPasswordNotice } from './TemporaryPasswordNotice';
import { UserRow } from './UserRow';

export interface IssuedPassword {
  username: string;
  password: string;
  reason: 'created' | 'reset';
}

export function UsersPage() {
  const me = useCurrentUser();
  const { setUser } = useAuth();
  const [users, setUsers] = useState<PublicUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedPassword | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers((await usersApi.list()).users);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const replaceUser = useCallback(
    (updated: PublicUser) => {
      setUsers((list) => list?.map((u) => (u.id === updated.id ? updated : u)) ?? null);
      // Keep the signed-in user in sync, e.g. after an admin demotes themselves.
      if (updated.id === me.id) setUser(updated);
    },
    [me.id, setUser],
  );

  const visible = users?.filter((u) => showInactive || u.isActive) ?? [];
  const inactiveCount = users?.filter((u) => !u.isActive).length ?? 0;

  return (
    <section>
      <h1>Users</h1>

      {error && (
        <p className="error" role="alert">
          {error}{' '}
          <button type="button" className="link" onClick={() => setError(null)}>
            Dismiss
          </button>
        </p>
      )}

      {issued && <TemporaryPasswordNotice issued={issued} onDismiss={() => setIssued(null)} />}

      <CreateUserForm
        onCreated={(user, password) => {
          setUsers((list) =>
            [...(list ?? []), user].sort((a, b) => a.username.localeCompare(b.username)),
          );
          setIssued({ username: user.username, password, reason: 'created' });
        }}
      />

      <div className="toolbar">
        <label className="inline">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
          Show deactivated users ({inactiveCount})
        </label>
      </div>

      {users === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Username</th>
              <th>Display name</th>
              <th>Role</th>
              <th>Status</th>
              <th>Last login</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {visible.map((user) => (
              <UserRow
                key={user.id}
                user={user}
                isSelf={user.id === me.id}
                onUpdated={replaceUser}
                onPasswordReset={(updated, password) => {
                  replaceUser(updated);
                  setIssued({ username: updated.username, password, reason: 'reset' });
                }}
                onError={setError}
              />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
