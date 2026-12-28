import { useCallback, useEffect, useState } from 'react';
import { Icon } from './components/ui.jsx';
import Attendance from './pages/Attendance.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Employees from './pages/Employees.jsx';
import Leaves from './pages/Leaves.jsx';
import Payroll from './pages/Payroll.jsx';

const pages = [
  { id: 'dashboard', label: 'Dashboard', icon: 'grid', component: Dashboard },
  { id: 'employees', label: 'Employees', icon: 'users', component: Employees },
  { id: 'attendance', label: 'Attendance', icon: 'clock', component: Attendance },
  { id: 'leave', label: 'Leave', icon: 'calendar', component: Leaves },
  { id: 'payroll', label: 'Payroll', icon: 'wallet', component: Payroll },
];

const pageFromHash = () => pages.find(({ id }) => `#${id}` === window.location.hash) ?? pages[0];

export default function App() {
  const [page, setPage] = useState(pageFromHash);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const sync = () => setPage(pageFromHash());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    document.title = `${page.label} | Smart HR`;
  }, [page]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const notify = useCallback((message, tone = 'success') => {
    setToast({ message, tone, id: Date.now() });
  }, []);

  const Page = page.component;
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <aside className="sidebar">
        <a className="brand" href="#dashboard">
          <span className="brand-mark"><Icon name="spark" /></span>
          <span>Smart <strong>HR</strong></span>
        </a>
        <nav aria-label="Main">
          {pages.map(({ id, label, icon }) => (
            <a key={id} href={`#${id}`} aria-current={id === page.id ? 'page' : undefined}>
              <Icon name={icon} />{label}
            </a>
          ))}
        </nav>
        <p className="sidebar-note">Local demo workspace</p>
      </aside>
      <main className="content" id="main">
        <Page key={page.id} notify={notify} />
      </main>
      <div className="toast-region" aria-live="polite">
        {toast && <div key={toast.id} className={`toast ${toast.tone}`}>{toast.message}</div>}
      </div>
    </div>
  );
}
