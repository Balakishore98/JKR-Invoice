import { useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import logoUrl from '@resources/logo.png'
import { ToastProvider } from './components/Toast'
import { Icon, type IconName } from './components/Icon'
import Dashboard from './pages/Dashboard'
import Customers from './pages/Customers'
import Products from './pages/Products'
import Invoices from './pages/Invoices'
import InvoiceEditor from './pages/InvoiceEditor'
import Quotations from './pages/Quotations'
import QuotationEditor from './pages/QuotationEditor'
import Reports from './pages/Reports'
import Settings from './pages/Settings'
import Vendors from './pages/Vendors'
import Purchases from './pages/Purchases'
import PurchaseEditor from './pages/PurchaseEditor'
import Expenses from './pages/Expenses'
import Payments from './pages/Payments'
import Outstanding from './pages/Outstanding'
import ProfitLoss from './pages/ProfitLoss'

interface NavLinkSpec {
  to: string
  label: string
  icon: IconName
}

// Grouped so billing work sits apart from the records it draws on.
const NAV_GROUPS: { heading: string; links: NavLinkSpec[] }[] = [
  {
    heading: 'Billing',
    links: [
      { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
      { to: '/invoices', label: 'Invoices', icon: 'invoice' },
      { to: '/quotations', label: 'Quotations', icon: 'quote' }
    ]
  },
  {
    heading: 'Money',
    links: [
      { to: '/outstanding', label: 'Outstanding', icon: 'outstanding' },
      { to: '/payments', label: 'Payments', icon: 'payment' },
      { to: '/purchases', label: 'Purchase Bills', icon: 'purchase' },
      { to: '/expenses', label: 'Expenses', icon: 'expense' }
    ]
  },
  {
    heading: 'Records',
    links: [
      { to: '/customers', label: 'Customers', icon: 'customers' },
      { to: '/vendors', label: 'Vendors', icon: 'vendors' },
      { to: '/products', label: 'Products / HSN', icon: 'catalog' },
      { to: '/reports', label: 'Reports', icon: 'reports' },
      { to: '/profit-loss', label: 'Profit & Loss', icon: 'profit' }
    ]
  },
  {
    heading: 'System',
    links: [{ to: '/settings', label: 'Settings', icon: 'settings' }]
  }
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
            {NAV_GROUPS.map((group) => (
              <div key={group.heading}>
                <div className="nav-section">{group.heading}</div>
                {group.links.map((link) => (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    className={({ isActive }) => (isActive ? 'active' : '')}
                  >
                    <Icon name={link.icon} />
                    {link.label}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-footer">
            <span className="dot-live" />
            Works offline &middot; v0.1.0
          </div>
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
            <Route path="/vendors" element={<Vendors />} />
            <Route path="/purchases" element={<Purchases />} />
            <Route path="/purchases/new" element={<PurchaseEditor />} />
            <Route path="/purchases/:id" element={<PurchaseEditor />} />
            <Route path="/expenses" element={<Expenses />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/outstanding" element={<Outstanding />} />
            <Route path="/profit-loss" element={<ProfitLoss />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </main>
      </div>
    </ToastProvider>
  )
}
