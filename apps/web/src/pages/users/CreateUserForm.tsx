import { type CreateUserRequest, type PublicUser, ROLES, type Role } from '@mylab/shared';
import { type FormEvent, useState } from 'react';
import { errorMessage } from '../../api/client';
import { usersApi } from '../../api/endpoints';

const EMPTY: Required<CreateUserRequest> = { username: '', displayName: '', role: 'user' };

export function CreateUserForm({
  onCreated,
}: {
  onCreated: (user: PublicUser, temporaryPassword: string) => void;
}) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { user, temporaryPassword } = await usersApi.create(form);
      setForm(EMPTY);
      onCreated(user, temporaryPassword);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="card inline-form" onSubmit={onSubmit}>
      <h2>Add user</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <label>
          Username
          <input
            required
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}"
            title="3–32 letters, digits, '.', '_' or '-'"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
        </label>
        <label>
          Display name
          <input
            required
            maxLength={100}
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          />
        </label>
        <label>
          Role
          <select
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={submitting}>
          {submitting ? 'Creating…' : 'Create'}
        </button>
      </div>
      <small className="muted">
        A temporary password is generated; the user must change it on first sign-in.
      </small>
    </form>
  );
}
