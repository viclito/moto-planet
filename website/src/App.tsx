import { useCallback, useEffect, useState } from 'react';
import { BookPage } from './pages/BookPage';
import { HomePage } from './pages/HomePage';
import { TrackPage } from './pages/TrackPage';

type RouteMatch = { kind: 'home' } | { kind: 'book' } | { kind: 'track'; token: string | null };

function parseRoute(pathname: string): RouteMatch {
  const trackMatch = pathname.match(/^\/track\/([a-zA-Z0-9_-]+)\/?$/);
  if (trackMatch) return { kind: 'track', token: trackMatch[1] };
  if (/^\/track\/?$/.test(pathname)) return { kind: 'track', token: null };
  if (/^\/book\/?$/.test(pathname)) return { kind: 'book' };
  return { kind: 'home' };
}

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const route = parseRoute(pathname);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (route.kind === 'book') {
    return <BookPage onNavigate={navigate} />;
  }

  if (route.kind === 'track') {
    return <TrackPage token={route.token} onNavigate={navigate} />;
  }

  return <HomePage onNavigate={navigate} />;
}
