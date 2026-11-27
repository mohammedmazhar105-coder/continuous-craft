import { useEffect, useState } from 'react';
import ConsoleApp from './console/ConsoleApp.jsx';
import HomeownerApp from './homeowner/HomeownerApp.jsx';
import PublicApp from './public/PublicApp.jsx';

function currentPath() {
  return window.location.pathname || '/';
}

function isPath(path, base) {
  return path === base || path.startsWith(`${base}/`);
}

export default function App() {
  const [path, setPath] = useState(currentPath);

  useEffect(() => {
    const onPopState = () => setPath(currentPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // /contractors stays public; only the singular /contractor console is private.
  if (isPath(path, '/homeowner')) {
    return <HomeownerApp />;
  }

  if (isPath(path, '/admin') || isPath(path, '/contractor')) {
    return <ConsoleApp />;
  }

  return <PublicApp path={path} />;
}
