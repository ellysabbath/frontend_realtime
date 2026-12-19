import type  { ToastItem } from './Toast'
import Toast from './Toast'

interface ToastContainerProps {
  toasts: ToastItem[]
  onClose: (id: string) => void
}

export default function ToastContainer({
  toasts,
  onClose,
}: ToastContainerProps) {
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[2000] flex flex-col gap-2 items-center pointer-events-none px-4">
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onClose={onClose} />
      ))}
    </div>
  )
}