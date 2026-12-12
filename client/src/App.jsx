import { useEffect, useState } from 'react';
import ConsoleApp from './console/ConsoleApp.jsx';
import HomeownerApp from './homeowner/HomeownerApp.jsx';
import PublicApp from './public/PublicApp.jsx';
import { I18nProvider } from './shared/i18n/I18nContext.jsx';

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
  let page;
  if (isPath(path, '/homeowner')) {
    page = <HomeownerApp />;
  } else if (isPath(path, '/admin') || isPath(path, '/contractor')) {
    page = <ConsoleApp />;
  } else {
    page = <PublicApp path={path} />;
  }

  return <I18nProvider>{page}</I18nProvider>;
}
