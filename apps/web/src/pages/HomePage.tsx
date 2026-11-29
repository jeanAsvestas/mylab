import { Link } from 'react-router';
import { useCurrentUser } from '../auth/auth-context';

export function HomePage() {
  const user = useCurrentUser();
  return (
    <section>
      <h1>Welcome, {user.displayName}</h1>
      <p className="muted">
        Signed in as <strong>{user.username}</strong> ({user.role}).
      </p>
      {user.role === 'admin' && (
        <p>
          <Link to="/users">Manage users</Link>
        </p>
      )}
    </section>
  );
}

export function NotFoundPage() {
  return (
    <section>
      <h1>Page not found</h1>
      <p>
        <Link to="/">Go home</Link>
      </p>
    </section>
  );
}
