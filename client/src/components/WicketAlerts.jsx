import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { currentSubscription, disableAlerts, enableAlerts, pushSupported } from '../lib/push.js';

export default function WicketAlerts({ matchId }) {
  const { user } = useAuth();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  useEffect(() => {
    if (pushSupported) currentSubscription().then((s) => setOn(Boolean(s))).catch(() => {});
  }, []);
  if (!pushSupported || !user) return null;

  const toggle = async () => {
    setBusy(true);
    setNote(null);
    try {
      await (on ? disableAlerts(matchId) : enableAlerts(matchId));
      setNote(on ? 'Wicket alerts are off.' : 'Wicket alerts are on for the next 6 hours.');
      setOn(!on);
    } catch (e) {
      setNote(e.message);
    }
    setBusy(false);
  };
  return (
    <span className="alerts">
      <span role="status" className={note ? '' : 'sr'}>{note}</span>
      <button type="button" className="button quiet small" onClick={toggle} disabled={busy} aria-pressed={on}>{on ? 'Turn off wicket alerts' : 'Get wicket alerts'}</button>
    </span>
  );
}
