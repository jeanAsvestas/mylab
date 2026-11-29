import { NavLink, Outlet } from 'react-router';
import { useAuth, useCurrentUser } from '../auth/auth-context';

export function Layout() {
  const { logout } = useAuth();
  const user = useCurrentUser();

  return (
    <>
      <header className="topbar">
        <span className="brand">mylab</span>
        {!user.mustChangePassword && (
          <nav>
            <NavLink to="/" end>
              Home
            </NavLink>
            {user.role === 'admin' && <NavLink to="/users">Users</NavLink>}
          </nav>
        )}
        <div className="account">
          <span className="muted">{user.displayName}</span>
          {!user.mustChangePassword && <NavLink to="/change-password">Change password</NavLink>}
          <button type="button" className="link" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </>
  );
}
