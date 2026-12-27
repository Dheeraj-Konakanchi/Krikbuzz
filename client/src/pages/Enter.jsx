import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';

export default function Enter({ mode }) {
  const { user, enter } = useAuth();
  const { state } = useLocation();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const signup = mode === 'signup';
  if (user) return <Navigate to={state?.from && !['/login', '/signup'].includes(state.from) ? state.from : '/match/demo'} replace />;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await enter(mode, Object.fromEntries(new FormData(event.currentTarget)));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="page form-page">
      <h1>{signup ? 'Create your account' : 'Log in'}</h1>
      <p className="muted">{signup ? 'Predict overs, join the chat and climb the leaderboard.' : 'Welcome back. Your predictions are waiting.'}</p>
      <form onSubmit={submit} className="stack">
        {signup && <label>Name<input name="name" autoComplete="nickname" maxLength={40} required /><small>Shown in chat and on the leaderboard</small></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 8 : undefined} required />{signup && <small>At least 8 characters</small>}</label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button" disabled={busy}>{busy ? 'One moment…' : signup ? 'Create account' : 'Log in'}</button>
      </form>
      <p>{signup ? 'Already have an account? ' : 'New here? '}<Link to={signup ? '/login' : '/signup'} state={state}>{signup ? 'Log in' : 'Create an account'}</Link></p>
    </div>
  );
}
