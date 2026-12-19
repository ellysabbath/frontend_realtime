import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import Topbar from './Topbar'

export default function DashboardLayout() {
  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar />

      {/* Main content column */}
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar />

        {/* pt-16 on mobile: reserve space for the fixed mobile top bar
            from Sidebar.tsx — Topbar itself is only shown from md+ */}
        <main className="flex-1 pt-16 md:pt-0 overflow-x-hidden">
          {/* Responsive padding: tighter on phone, roomier on desktop */}
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 py-4 sm:py-6 animate-fade-in">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}