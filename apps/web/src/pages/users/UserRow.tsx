import { type PublicUser, ROLES, type Role } from '@mylab/shared';
import { useState } from 'react';
import { errorMessage } from '../../api/client';
import { usersApi } from '../../api/endpoints';

interface Props {
  user: PublicUser;
  isSelf: boolean;
  onUpdated: (user: PublicUser) => void;
  onPasswordReset: (user: PublicUser, temporaryPassword: string) => void;
  onError: (message: string) => void;
}

function formatDate(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : '—';
}

export function UserRow({ user, isSelf, onUpdated, onPasswordReset, onError }: Props) {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [role, setRole] = useState<Role>(user.role);
  const [busy, setBusy] = useState(false);

  async function run<T>(action: () => Promise<T>, then: (result: T) => void) {
    setBusy(true);
    try {
      then(await action());
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function startEdit() {
    setDisplayName(user.displayName);
    setRole(user.role);
    setEditing(true);
  }

  function save() {
    void run(
      () => usersApi.update(user.id, { displayName, role }),
      ({ user: updated }) => {
        onUpdated(updated);
        setEditing(false);
      },
    );
  }

  function resetPassword() {
    if (!window.confirm(`Reset the password for ${user.username}? They will be signed out.`)) {
      return;
    }
    void run(
      () => usersApi.resetPassword(user.id),
      ({ user: updated, temporaryPassword }) => onPasswordReset(updated, temporaryPassword),
    );
  }

  function toggleActive() {
    if (user.isActive) {
      if (!window.confirm(`Deactivate ${user.username}? They will be signed out.`)) return;
      void run(
        () => usersApi.deactivate(user.id),
        ({ user: u }) => onUpdated(u),
      );
    } else {
      void run(
        () => usersApi.reactivate(user.id),
        ({ user: u }) => onUpdated(u),
      );
    }
  }

  function unlock() {
    void run(
      () => usersApi.unlock(user.id),
      ({ user: u }) => onUpdated(u),
    );
  }

  const badges = [
    !user.isActive && (
      <span key="inactive" className="badge muted-badge">
        deactivated
      </span>
    ),
    user.lockedUntil && (
      <span key="locked" className="badge warn" title={`Until ${formatDate(user.lockedUntil)}`}>
        locked
      </span>
    ),
    user.isActive && user.mustChangePassword && (
      <span key="pw" className="badge">
        must change password
      </span>
    ),
  ].filter(Boolean);

  return (
    <tr className={user.isActive ? undefined : 'inactive'}>
      <td>
        {user.username}
        {isSelf && <span className="muted"> (you)</span>}
      </td>
      <td>
        {editing ? (
          <input
            aria-label="Display name"
            value={displayName}
            maxLength={100}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        ) : (
          user.displayName
        )}
      </td>
      <td>
        {editing ? (
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        ) : (
          user.role
        )}
      </td>
      <td>{badges.length > 0 ? badges : 'active'}</td>
      <td>{formatDate(user.lastLoginAt)}</td>
      <td className="actions">
        {editing ? (
          <>
            <button type="button" disabled={busy || !displayName.trim()} onClick={save}>
              Save
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button type="button" className="secondary" disabled={busy} onClick={startEdit}>
              Edit
            </button>
            {user.lockedUntil && (
              <button type="button" className="secondary" disabled={busy} onClick={unlock}>
                Unlock
              </button>
            )}
            {!isSelf && user.isActive && (
              <button type="button" className="secondary" disabled={busy} onClick={resetPassword}>
                Reset password
              </button>
            )}
            {!isSelf && (
              <button
                type="button"
                className={user.isActive ? 'danger' : 'secondary'}
                disabled={busy}
                onClick={toggleActive}
              >
                {user.isActive ? 'Deactivate' : 'Reactivate'}
              </button>
            )}
          </>
        )}
      </td>
    </tr>
  );
}
