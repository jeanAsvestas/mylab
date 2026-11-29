import { useState } from 'react';
import type { IssuedPassword } from './UsersPage';

export function TemporaryPasswordNotice({
  issued,
  onDismiss,
}: {
  issued: IssuedPassword;
  onDismiss: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(issued.password);
    setCopied(true);
  }

  return (
    <div className="notice" role="status">
      <p>
        {issued.reason === 'created' ? 'User created.' : 'Password reset.'} Temporary password for{' '}
        <strong>{issued.username}</strong>:
      </p>
      <p>
        <code className="secret">{issued.password}</code>{' '}
        {/* Clipboard API needs a secure context (localhost or HTTPS). */}
        {window.isSecureContext && (
          <button type="button" className="secondary" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        )}
      </p>
      <p className="muted">
        It is shown only once. Share it with the user privately; they must change it when they sign
        in.
      </p>
      <button type="button" onClick={onDismiss}>
        Done
      </button>
    </div>
  );
}
