import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const root = createRoot(document.getElementById('root')!);

if (/^\/signing-portal\/?$/.test(window.location.pathname)) {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const tokens = params.getAll('token');
  const invalidLink = !!window.location.search || (!!window.location.hash &&
    (params.size !== 1 || tokens.length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(tokens[0])));
  const initialToken = invalidLink ? null : tokens[0] ?? null;
  window.history.replaceState(window.history.state, '', window.location.pathname);
  const referrer = document.createElement('meta');
  referrer.name = 'referrer';
  referrer.content = 'no-referrer';
  document.head.appendChild(referrer);
  document.documentElement.lang = 'vi';
  document.title = 'Cổng ký hợp đồng doanh nghiệp';
  void import('./features/signing-portal/SigningPortalPage').then(({ SigningPortalPage }) => {
    root.render(<StrictMode><SigningPortalPage initialToken={initialToken} invalidLink={invalidLink} /></StrictMode>);
  });
} else {
  void import('./App').then(({ default: App }) => root.render(<StrictMode><App /></StrictMode>));
}
