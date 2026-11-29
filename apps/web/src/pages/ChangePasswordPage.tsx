import { changePasswordRequestSchema, PASSWORD_MIN_LENGTH } from '@mylab/shared';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../api/client';
import { authApi } from '../api/endpoints';
import { useAuth, useCurrentUser } from '../auth/auth-context';

export function ChangePasswordPage() {
  const { setUser } = useAuth();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const forced = user.mustChangePassword;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);

    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }
    const parsed = changePasswordRequestSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid password');
      return;
    }

    setSubmitting(true);
    try {
      const { user: updated } = await authApi.changePassword(parsed.data);
      setUser(updated);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (forced) {
        navigate('/', { replace: true });
      } else {
        setDone(true);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="narrow">
      <h1>Change password</h1>
      {forced && (
        <p className="notice">You need to choose a new password before you can continue.</p>
      )}
      <form className="card" onSubmit={onSubmit}>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="success" role="status">
            Password changed. Your other sessions have been signed out.
          </p>
        )}
        {/* Hidden username helps password managers associate the new password. */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={user.username}
          readOnly
          hidden
        />
        <label>
          Current password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </label>
        <label>
          New password
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <small className="muted">
            At least {PASSWORD_MIN_LENGTH} characters, and not containing your username. A
            passphrase of several words works well.
          </small>
        </label>
        <label>
          Repeat new password
          <input
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </label>
        <button type="submit" disabled={submitting}>
          {submitting ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </section>
  );
}
