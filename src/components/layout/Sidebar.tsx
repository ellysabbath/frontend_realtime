import { useEffect, useState } from 'react'
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  ClipboardList,
  PlusCircle,
  DollarSign,
  Users,
  Settings,
  LogOut,
  Store,
  Activity,
  UserPlus,
  FileText,
  ShieldCheck,
  Wrench,
  HandCoins,
  Menu,
  X,
  Bell,
  BellOff,
  Sparkles,
  type LucideIcon,
  TrendingUp,
} from 'lucide-react'

import { useAuth } from '../../context/AuthContext'
import type { UserRole } from '../../context/AuthContext'
import {
  isNotifMuted,
  setNotifMuted,
  requestNotificationPermission,
} from '../../lib/notify'

interface MenuItem {
  to: string
  label: string
  icon: LucideIcon
}
interface MenuSection {
  title: string
  accent: string
  items: MenuItem[]
}

// ── Role-based menus ──────────────────────────────────────────
const customerSections: MenuSection[] = [
  {
    title: 'Customer',
    accent: 'bg-sky-100 text-sky-700 ring-sky-200',
    items: [
      { to: '/customer/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/customer/request/new', label: 'New Request', icon: PlusCircle },
      { to: '/customer/requests', label: 'My Requests', icon: ClipboardList },
    ],
  },
  {
    title: 'Growth',
    accent: 'bg-amber-100 text-amber-700 ring-amber-200',
    items: [
      { to: '/technician/register', label: 'Become Technician', icon: UserPlus },
      { to: '/owner/register', label: 'Become Garage Owner', icon: Store },
    ],
  },
]

const technicianSections: MenuSection[] = [
  {
    title: 'Technician',
    accent: 'bg-emerald-100 text-emerald-700 ring-emerald-200',
    items: [
      { to: '/technician/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/technician/jobs', label: 'My Jobs', icon: ClipboardList },
      { to: '/technician/requests', label: 'Available Requests', icon: Activity },
      { to: '/technician/revenue', label: 'Revenue', icon: DollarSign },
    ],
  },
  {
    title: 'Growth',
    accent: 'bg-amber-100 text-amber-700 ring-amber-200',
    items: [
      { to: '/owner/register', label: 'Become Garage Owner', icon: Store },
    ],
  },
]

const ownerSections: MenuSection[] = [
  {
    title: 'Garage Management',
    accent: 'bg-violet-100 text-violet-700 ring-violet-200',
    items: [
      { to: '/owner/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/owner/register', label: 'Register Garage', icon: Store },
      { to: '/owner/technicians', label: 'Technician Applications', icon: Users },
      { to: '/owner/documents', label: 'Garage Documents', icon: FileText },
      { to: '/owner/profit', label: 'Profit & Cost', icon: TrendingUp }, 
      { to: '/owner/treaty', label: 'Treaty and Payment', icon: FileText },
    ],
  },
]

const adminSections: MenuSection[] = [
  {
    title: 'Admin Control',
    accent: 'bg-rose-100 text-rose-700 ring-rose-200',
    items: [
      { to: '/admin/dashboard', label: 'Overview', icon: LayoutDashboard },
      { to: '/admin/requests', label: 'All Requests', icon: HandCoins },
      { to: '/admin/users', label: 'All Users', icon: Users },
      { to: '/admin/technicians', label: 'All Technicians', icon: Wrench },
      { to: '/admin/garages', label: 'All Garages', icon: Store },
      { to: '/admin/operations', label: 'System Operations', icon: Activity },
    ],
  },
  {
    title: 'Customer Area',
    accent: 'bg-sky-100 text-sky-700 ring-sky-200',
    items: customerSections[0].items,
  },
  {
    title: 'Technician Area',
    accent: 'bg-emerald-100 text-emerald-700 ring-emerald-200',
    items: technicianSections[0].items,
  },
  {
    title: 'Owner Area',
    accent: 'bg-violet-100 text-violet-700 ring-violet-200',
    items: ownerSections[0].items,
  },
]

const SECTIONS: Record<UserRole, MenuSection[]> = {
  customer: customerSections,
  technician: technicianSections,
  owner: ownerSections,
  admin: adminSections,
}

const ROLE_LABEL: Record<UserRole, string> = {
  customer: 'Customer',
  technician: 'Technician',
  owner: 'Garage Owner',
  admin: 'Administrator',
}
const ROLE_BADGE: Record<UserRole, string> = {
  customer: 'bg-sky-50 text-sky-700 ring-sky-200',
  technician: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  owner: 'bg-violet-50 text-violet-700 ring-violet-200',
  admin: 'bg-rose-50 text-rose-700 ring-rose-200',
}
const ROLE_ACCENT: Record<UserRole, string> = {
  customer: 'from-sky-500 to-indigo-600',
  technician: 'from-emerald-500 to-teal-600',
  owner: 'from-violet-500 to-fuchsia-600',
  admin: 'from-rose-500 to-orange-500',
}
const HAS_FULL_ACCESS: Record<UserRole, boolean> = {
  customer: false,
  technician: false,
  owner: false,
  admin: true,
}

export default function Sidebar() {
  const nav = useNavigate()
  const location = useLocation()
  const { user, logout } = useAuth()

  const [mobileOpen, setMobileOpen] = useState(false)
  const [notifMuted, setNotifMutedState] = useState(isNotifMuted())
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'denied',
  )

  const role: UserRole = user?.role ?? 'customer'

  // ── Refresh permission + mute state when the tab regains focus
  useEffect(() => {
    const refresh = () => {
      if (typeof Notification !== 'undefined') {
        setNotifPermission(Notification.permission)
      }
      setNotifMutedState(isNotifMuted())
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  // ── Close the drawer whenever the route changes
  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  // ── Close on Escape
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  // ── Lock body scroll while the drawer is open
  useEffect(() => {
    if (typeof document === 'undefined') return
    const prev = document.body.style.overflow
    document.body.style.overflow = mobileOpen ? 'hidden' : prev
    return () => {
      document.body.style.overflow = prev
    }
  }, [mobileOpen])

  const sections = user ? SECTIONS[role] : []
  const totalItems = sections.reduce((t, s) => t + s.items.length, 0)

  const initial = user?.fullName?.charAt(0).toUpperCase() || '?'
  const displayName = user?.fullName || 'Guest'
  const displayRole = user ? ROLE_LABEL[role] : 'Not signed in'
  const showFullAccessPill = user ? HAS_FULL_ACCESS[role] : false
  const roleGradient = user ? ROLE_ACCENT[role] : 'from-slate-400 to-slate-500'

  const closeMenu = () => setMobileOpen(false)

  const handleLogout = () => {
    closeMenu()
    logout()
    nav('/login', { replace: true })
  }

  const toggleNotifications = async () => {
    const next = !notifMuted
    setNotifMuted(next)
    setNotifMutedState(next)
    if (!next && typeof Notification !== 'undefined') {
      try {
        const perm = await requestNotificationPermission()
        setNotifPermission(perm)
      } catch {
        /* ignore */
      }
    }
  }

  // Derived state for the pill
  const notifBlocked = notifPermission === 'denied'
  const notifActive = !notifMuted && !notifBlocked

  const notifBadgeText = notifBlocked ? 'BLOCKED' : notifMuted ? 'OFF' : 'ON'

  const menuContent = (
    <>
      {/* Brand header */}
      <div className="relative p-5 border-b border-slate-100 overflow-hidden">
        <div
          className={`absolute -top-12 -right-12 w-40 h-40 rounded-full bg-gradient-to-br ${roleGradient} opacity-20 blur-2xl pointer-events-none`}
        />
        <div className="relative flex items-center justify-between">
          <Link
            to="/"
            onClick={closeMenu}
            className="flex items-center gap-2.5 group"
          >
            <div
              className={`w-10 h-10 rounded-xl bg-gradient-to-br ${roleGradient} flex items-center justify-center text-white font-bold text-lg shadow-lg ring-2 ring-white/50 group-hover:scale-105 transition-transform`}
            >
              t
            </div>
            <div>
              <h1 className="font-bold text-slate-900 text-lg leading-none">
                tApp
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Vehicle Assistance
              </p>
            </div>
          </Link>
        </div>
      </div>

      {/* Profile card */}
      <div className="p-4 border-b border-slate-100">
        <div className="relative rounded-2xl p-3 bg-slate-50 border border-slate-100">
          <div className="flex items-center gap-3">
            <div
              className={`relative w-11 h-11 shrink-0 rounded-full bg-gradient-to-br ${roleGradient} text-white flex items-center justify-center font-bold text-base shadow ring-2 ring-white`}
            >
              {initial}
              {user && (
                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {displayName}
              </p>
              <p className="text-xs text-slate-500 truncate">{displayRole}</p>
            </div>
          </div>

          {user && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1 ${ROLE_BADGE[role]}`}
              >
                <ShieldCheck size={10} />
                {ROLE_LABEL[role]}
              </span>
              {showFullAccessPill && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-50 text-brand-700 ring-1 ring-brand-200">
                  <Sparkles size={10} />
                  Full access
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-5 overflow-y-auto scrollbar-thin">
        {totalItems === 0 ? (
          <div className="px-3 py-6 text-sm text-slate-400 text-center">
            Please sign in to see your menu.
          </div>
        ) : (
          sections.map((section) => (
            <div key={section.title}>
              <div className="flex items-center gap-2 px-3 mb-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ring-1 ${section.accent}`}
                >
                  {section.title}
                </span>
              </div>

              <div className="space-y-1">
                {section.items.map((item) => (
                  <NavLink
                    key={`${section.title}-${item.to}`}
                    to={item.to}
                    onClick={closeMenu}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-white text-slate-900 shadow-md ring-1 ring-slate-200'
                          : 'text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-sm'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          className={`absolute left-0 top-1/2 -translate-y-1/2 w-1 rounded-r-full transition-all ${
                            isActive
                              ? `h-7 bg-gradient-to-b ${roleGradient}`
                              : 'h-0 bg-transparent group-hover:h-4 group-hover:bg-slate-300'
                          }`}
                        />
                        <span
                          className={`flex items-center justify-center w-8 h-8 rounded-lg shrink-0 transition-all ${
                            isActive
                              ? `bg-gradient-to-br ${roleGradient} text-white shadow`
                              : 'bg-slate-100 text-slate-500 group-hover:bg-slate-200 group-hover:text-slate-700'
                          }`}
                        >
                          <item.icon size={16} />
                        </span>
                        <span className="flex-1 truncate">{item.label}</span>
                        {isActive && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full bg-gradient-to-br ${roleGradient}`}
                          />
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))
        )}
      </nav>

      {/* Bottom actions */}
      <div className="p-3 border-t border-slate-100 space-y-1">
        {/* Notifications — ON / OFF / BLOCKED pill */}
        <button
          type="button"
          onClick={toggleNotifications}
          className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
            notifActive
              ? 'text-slate-900 bg-slate-100 hover:bg-slate-200'
              : 'text-slate-500 hover:bg-slate-50'
          }`}
        >
          <span className="flex items-center gap-3">
            {notifActive ? <Bell size={17} /> : <BellOff size={17} />}
            <span className="text-sm">Notifications</span>
          </span>
          <span
            className={`inline-flex items-center justify-center min-w-[42px] px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide transition-colors ${
              notifActive
                ? 'bg-slate-900 text-white'
                : 'bg-slate-200 text-slate-600'
            }`}
          >
            {notifBadgeText}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            closeMenu()
            nav('/settings')
          }}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-all"
        >
          <Settings size={17} />
          Settings
        </button>

        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 hover:text-red-700 transition-all"
        >
          <LogOut size={17} />
          Logout
        </button>
      </div>
    </>
  )

  return (
    <>
      {/* ── Mobile top bar ─────────────────────────────────────
          z-[60] — above the drawer (z-50) so the toggle stays clickable */}
      <header
        className="md:hidden fixed top-0 left-0 right-0 z-[60] h-16 bg-white/95 backdrop-blur-lg border-b border-slate-200 flex items-center justify-between px-3 sm:px-4 shadow-sm"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label={
              mobileOpen ? 'Close navigation menu' : 'Open navigation menu'
            }
            aria-expanded={mobileOpen}
            aria-controls="mobile-drawer"
            className="p-2 -ml-2 rounded-lg text-slate-700 hover:bg-slate-100 active:scale-95 transition-transform"
          >
            {mobileOpen ? <X size={22} /> : <Menu size={22} />}
          </button>

          <Link to="/" className="flex items-center gap-2 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg bg-gradient-to-br ${roleGradient} flex items-center justify-center text-white font-bold shadow shrink-0`}
            >
              t
            </div>
            <span className="font-bold text-slate-900 truncate">tApp</span>
          </Link>
        </div>

        <div
          className={`w-9 h-9 rounded-full bg-gradient-to-br ${roleGradient} text-white flex items-center justify-center font-bold text-sm shadow ring-2 ring-white shrink-0`}
        >
          {initial}
        </div>
      </header>

      {/* ── Mobile overlay ────────────────────────────────────── */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={closeMenu}
          className="md:hidden fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm"
        />
      )}

      {/* ── Mobile drawer ──────────────────────────────────────
          z-50: below the top bar (z-60) so the top-bar toggle
          stays visible & tappable.
          h-16 spacer pushes drawer content BELOW the fixed top bar. */}
      <aside
        id="mobile-drawer"
        className={`md:hidden fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-white flex flex-col shadow-2xl transition-transform duration-300 ease-in-out ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-hidden={!mobileOpen}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="h-16 shrink-0" />
        {menuContent}
      </aside>

      {/* ── Desktop / tablet sidebar ─────────────────────────── */}
      <aside className="hidden md:flex md:w-64 lg:w-72 shrink-0 bg-white border-r border-slate-200 flex-col h-screen sticky top-0">
        {menuContent}
      </aside>
    </>
  )
}