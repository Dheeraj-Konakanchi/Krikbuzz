import { useEffect } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { useAuth } from './lib/auth.jsx';
import Admin from './pages/Admin.jsx';
import Enter from './pages/Enter.jsx';
import Home from './pages/Home.jsx';
import MatchPage from './pages/Match.jsx';

function Header() {
  const { user, checking, signOut } = useAuth();
  const { pathname } = useLocation();
  return (
    <header className="site-header">
      <Link to="/" className="brand"><img src="/icon.svg" alt="" width="28" height="28" />Krikbuzz Live</Link>
      <nav aria-label="Main">
        <NavLink to="/" end>Matches</NavLink>
        {user?.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
        {user && <span className="who">{user.name}</span>}
        {user && <button type="button" className="link" onClick={signOut}>Log out</button>}
        {!user && !checking && <NavLink to="/login" state={{ from: pathname }}>Log in</NavLink>}
      </nav>
    </header>
  );
}

function NotFound() {
  return <div className="notice"><h1>Page not found</h1><p>This address does not lead anywhere.</p><Link className="button" to="/">See all matches</Link></div>;
}

export default function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Header />
      <main id="main" tabIndex={-1}>
        <ErrorBoundary key={pathname}><Routes>
          <Route path="/" element={<Home />} />
          <Route path="/match/:id" element={<MatchPage />} />
          <Route path="/login" element={<Enter key="login" mode="login" />} />
          <Route path="/signup" element={<Enter key="signup" mode="signup" />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<NotFound />} />
        </Routes></ErrorBoundary>
      </main>
    </>
  );
}
