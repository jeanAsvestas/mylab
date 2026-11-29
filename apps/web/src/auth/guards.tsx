import type { Role } from '@mylab/shared';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './auth-context';

const CHANGE_PASSWORD_PATH = '/change-password';

/**
 * Gate for signed-in pages. Users with a pending forced password change can only
 * reach the change-password page.
 */
export function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'loading') {
    return <p className="centered muted">Loading…</p>;
  }
  if (state.status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (state.user.mustChangePassword && location.pathname !== CHANGE_PASSWORD_PATH) {
    return <Navigate to={CHANGE_PASSWORD_PATH} replace />;
  }
  return <Outlet />;
}

export function RequireRole({ allow }: { allow: Role }) {
  const { state } = useAuth();
  if (state.status !== 'authenticated' || state.user.role !== allow) {
    return (
      <section>
        <h1>Not allowed</h1>
        <p>You do not have permission to view this page.</p>
      </section>
    );
  }
  return <Outlet />;
}
