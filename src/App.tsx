import { useEffect, useRef } from 'react'
import {
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom'
import type { ReactNode } from 'react'

import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import DashboardLayout from './components/layout/DashboardLayout'

import CustomerDashboard from './pages/customer/CustomerDashboard'
import MyRequests from './pages/customer/MyRequests'
import RequestForm from './pages/customer/RequestForm'
import PaymentPage from './pages/customer/PaymentPage'

import TechnicianDashboard from './pages/technician/TechnicianDashboard'
import TechnicianRequests from './pages/technician/TechnicianRequests'
import Revenue from './pages/technician/Revenue'
import TechnicianRegister from './pages/technician/TechnicianRegister'
import MyJobs from './pages/technician/MyJobs'

import OwnerDashboard from './pages/owner/OwnerDashboard'
import OwnerRegister from './pages/owner/OwnerRegister'
import TreatyPage from './pages/owner/TreatyPage'
import GarageDocuments from './pages/owner/GarageDocuments'
import OwnerTech from './pages/owner/OwnerTech'

import AdminDashboard from './pages/admin/AdminDashboard'
import AdminUsers from './pages/admin/AdminUsers'
import AdminGarages from './pages/admin/AdminGarages'
import AdminOperations from './pages/admin/AdminOperations'
import AdminTechnicians from './pages/admin/AdminTechnicians'
import AdminRequests from './pages/admin/AdminRequests'

import ChatPage from './pages/ChatPage'

import ToastContainer from './components/ToastContainer'
import { useAuth } from './context/AuthContext'
import { useToast } from './context/ToastContext'
import { getSocket } from './lib/socket'
import { playAlertSound } from './lib/notify'
import type { UserRole } from './context/AuthContext'
import PayJob from './pages/technician/PayJob'
import OwnerProfit from './pages/owner/OwnerProfit'

const HOME: Record<UserRole, string> = {
  customer: '/customer/dashboard',
  technician: '/technician/dashboard',
  owner: '/owner/dashboard',
  admin: '/admin/dashboard',
}

function RequireRole({
  allow,
  children,
}: {
  allow: UserRole[]
  children: ReactNode
}) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (!allow.includes(user.role)) return <Navigate to={HOME[user.role]} replace />
  return <>{children}</>
}

function ChatRedirect() {
  const { requestId } = useParams<{ requestId: string }>()
  return <Navigate to={`/customer/chat/${requestId}`} replace />
}

function RealtimeBridge() {
  const { user } = useAuth()
  const { pushToast } = useToast()
  const location = useLocation()
  const navigate = useNavigate()

  const shownRef = useRef<Set<string>>(new Set())
  const currentChatRef = useRef<string | null>(null)

  useEffect(() => {
    const m =
      location.pathname.match(/^\/customer\/chat\/([^/]+)$/) ||
      location.pathname.match(/^\/chat\/([^/]+)$/)
    currentChatRef.current = m ? m[1] : null
  }, [location.pathname])

  useEffect(() => {
    if (!user?.userId) return

    const socket = getSocket()
    const uid = user.userId

    socket.emit('notif:watch', { userId: uid })

    // ── General notifications ─────────────────────────────────
    const onNotification = (notif: {
      id?: string
      title?: string
      message?: string
      type?: 'info' | 'success' | 'warning' | 'error'
      requestId?: string
      navigateTo?: string
    }) => {
      if (notif.id && shownRef.current.has(notif.id)) return
      if (notif.id) shownRef.current.add(notif.id)

      const type =
        notif.type === 'success'
          ? 'success'
          : notif.type === 'warning'
            ? 'warning'
            : notif.type === 'error'
              ? 'error'
              : 'info'

      playAlertSound()

      // ★ Route the click: explicit navigateTo wins, else chat
      let target: string | undefined
      if (notif.navigateTo) target = notif.navigateTo
      else if (notif.requestId) target = `/customer/chat/${notif.requestId}`

      pushToast({
        type,
        title: notif.title || 'Notification',
        message: notif.message || '',
        duration: 7000,
        onClick: target ? () => navigate(target!) : undefined,
      })
    }

    // ── Chat notifications ────────────────────────────────────
    const onChatNotify = (payload: {
      id?: string
      requestId: string
      senderId: string
      senderName: string
      senderRole: 'customer' | 'technician'
      text: string
      sentAt: number
    }) => {
      if (payload.senderId === uid) return
      if (currentChatRef.current === payload.requestId) return

      const key = `chat-${payload.id || payload.sentAt}`
      if (shownRef.current.has(key)) return
      shownRef.current.add(key)

      playAlertSound()

      pushToast({
        type: 'info',
        title: `💬 New message from ${payload.senderName || 'Someone'}`,
        message:
          payload.text.length > 80
            ? payload.text.slice(0, 80) + '…'
            : payload.text,
        duration: 6000,
        onClick: () => navigate(`/customer/chat/${payload.requestId}`),
      })
    }

    socket.on('notification:new', onNotification)
    socket.on('chat:notify', onChatNotify)

    return () => {
      socket.off('notification:new', onNotification)
      socket.off('chat:notify', onChatNotify)
    }
  }, [user?.userId, pushToast, navigate])

  return null
}

export default function App() {
  const { loading } = useAuth()
  const { toasts, dismissToast } = useToast()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-slate-500 text-sm">Loading</div>
      </div>
    )
  }

  return (
    <>
      <RealtimeBridge />
      <ToastContainer toasts={toasts} onClose={dismissToast} />

      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        {/* Legacy chat → redirect into the layout */}
        <Route path="/chat/:requestId" element={<ChatRedirect />} />

        {/* CUSTOMER AREA */}
        <Route
          path="/customer"
          element={
            <RequireRole allow={['customer', 'technician', 'admin']}>
              <DashboardLayout />
            </RequireRole>
          }
        >
          <Route index element={<Navigate to="/customer/dashboard" replace />} />
          <Route path="dashboard" element={<CustomerDashboard />} />
          <Route path="requests" element={<MyRequests />} />
          <Route path="request/new" element={<RequestForm />} />
          <Route path="payment/:id" element={<PaymentPage />} />
          <Route path="chat/:requestId" element={<ChatPage />} />
        </Route>

        {/* TECHNICIAN AREA */}
        <Route
          path="/technician"
          element={
            <RequireRole allow={['technician', 'admin']}>
              <DashboardLayout />
            </RequireRole>
          }
        >
          <Route index element={<Navigate to="/technician/dashboard" replace />} />
          <Route path="dashboard" element={<TechnicianDashboard />} />
          <Route path="requests" element={<TechnicianRequests />} />
          <Route path="revenue" element={<Revenue />} />
          <Route path="jobs" element={<MyJobs />} />
          <Route path="chat/:requestId" element={<ChatPage />} />
          <Route path="pay/:id" element={<PayJob />} />
        </Route>

        {/* TECHNICIAN ONBOARDING */}
        <Route
          path="/technician/register"
          element={
            <RequireRole allow={['customer', 'technician', 'admin']}>
              <DashboardLayout />
            </RequireRole>
          }
        >
          <Route index element={<TechnicianRegister />} />
          
        </Route>

        {/* OWNER AREA */}
        <Route
          path="/owner"
          element={
            <RequireRole allow={['owner', 'technician', 'admin']}>
              <DashboardLayout />
            </RequireRole>
          }
        >
          <Route index element={<Navigate to="/owner/dashboard" replace />} />
          <Route path="dashboard" element={<OwnerDashboard />} />
          <Route path="treaty" element={<TreatyPage />} />
          <Route path="documents/:id" element={<GarageDocuments />} />
          <Route path="technicians" element={<OwnerTech />} />
          <Route path="chat/:requestId" element={<ChatPage />} />
          <Route path="profit" element={<OwnerProfit />} /> 
        </Route>

        {/* OWNER ONBOARDING */}
        <Route
          path="/owner/register"
          element={
            <RequireRole allow={['customer', 'technician', 'owner', 'admin']}>
              <DashboardLayout />
            </RequireRole>
          }
        >
          <Route index element={<OwnerRegister />} />
        </Route>

        {/* ADMIN AREA */}
        <Route
          path="/admin"
          element={
            <RequireRole allow={['admin', 'technician']}>
              <DashboardLayout />
            </RequireRole>
          }
        >
          <Route index element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboard />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="garages" element={<AdminGarages />} />
          <Route path="operations" element={<AdminOperations />} />
          <Route path="technicians" element={<AdminTechnicians />} />
          <Route path="requests" element={<AdminRequests />} />
          <Route path="chat/:requestId" element={<ChatPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}