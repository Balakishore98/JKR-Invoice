import { useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import logoUrl from '@resources/logo.png'
import { ToastProvider } from './components/Toast'
import Dashboard from './pages/Dashboard'
import Customers from './pages/Customers'
import Products from './pages/Products'
import Invoices from './pages/Invoices'
import InvoiceEditor from './pages/InvoiceEditor'
import Quotations from './pages/Quotations'
import QuotationEditor from './pages/QuotationEditor'
import Reports from './pages/Reports'
import Settings from './pages/Settings'

const NAV_LINKS = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/invoices', label: 'Invoices' },
  { to: '/quotations', label: 'Quotations' },
  { to: '/customers', label: 'Customers' },
  { to: '/products', label: 'Products / HSN' },
  { to: '/reports', label: 'Reports' },
  { to: '/settings', label: 'Settings' }
]

export default function App(): JSX.Element {
  // The sidebar shows whatever the company is called in Settings, so renaming
  // the business renames the app rather than leaving "JKR" hard-coded.
  const [companyName, setCompanyName] = useState('JKR Engineering')
  const [uploadedLogo, setUploadedLogo] = useState<string | null>(null)

  useEffect(() => {
    window.api.settings.get().then((settings) => setCompanyName(settings.name))
    window.api.settings.getImages().then((images) => setUploadedLogo(images.logo))
  }, [])

  return (
    <ToastProvider>
      <div className="app">
        <aside className="sidebar">
          <div className="sidebar-brand">
            <img src={uploadedLogo ?? logoUrl} alt="" />
            <div>
              <h1>{companyName}</h1>
              <p>Billing System</p>
            </div>
          </div>
          <nav>
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) => (isActive ? 'active' : '')}
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-footer">Works offline &middot; v0.1.0</div>
        </aside>

        <main className="main">
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/invoices" element={<Invoices />} />
            <Route path="/invoices/new" element={<InvoiceEditor />} />
            <Route path="/invoices/:id" element={<InvoiceEditor />} />
            <Route path="/quotations" element={<Quotations />} />
            <Route path="/quotations/new" element={<QuotationEditor />} />
            <Route path="/quotations/:id" element={<QuotationEditor />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/products" element={<Products />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </main>
      </div>
    </ToastProvider>
  )
}
