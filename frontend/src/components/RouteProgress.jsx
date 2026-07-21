import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

// RouteProgress — BT6 loadLine: 2px fixed gold top bar that animates on each
// client-side route transition.
//
// EXPLICITLY COSMETIC (CLAUDE.md v2.2 §3, Architect amendment 8): this signals
// route transitions with a fixed 0.9s animation — NOT real data-loading state.
// A React Router SPA has no navigation-progress signal without crossing the
// app's logic boundary, so we document the flourish rather than fake telemetry.
const RouteProgress = () => {
  const location = useLocation();
  const [visiblePath, setVisiblePath] = useState(null);

  // Track the latest pathname the bar should render for; the keyed remount
  // below restarts the CSS animation per transition without setState-in-effect.
  useEffect(() => {
    if (location.pathname !== visiblePath) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: re-arm bar on route change
      setVisiblePath(location.pathname);
    }
  }, [location.pathname, visiblePath]);

  if (!visiblePath) return null;

  return (
    <div
      key={visiblePath}
      aria-hidden="true"
      className="animate-load-line fixed left-0 top-0 z-[100] h-[2px] bg-primary shadow-[0_0_8px_var(--gold-dim)]"
    />
  );
};

export { RouteProgress };
