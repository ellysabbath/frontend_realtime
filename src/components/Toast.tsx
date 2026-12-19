import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, X } from 'lucide-react'

export interface ToastItem {
  id: string
  type: 'success' | 'info' | 'warning' | 'error'
  title: string
  message?: string
  duration?: number
  /** When set, clicking the toast body calls this function (then dismisses). */
  onClick?: () => void
}

interface ToastProps {
  toast: ToastItem
  onClose: (id: string) => void
}

const STYLES: Record<ToastItem['type'], string> = {
  success: 'bg-emerald-50 border-emerald-200 text-emerald-900 ring-emerald-200',
  info: 'bg-sky-50 border-sky-200 text-sky-900 ring-sky-200',
  warning: 'bg-amber-50 border-amber-200 text-amber-900 ring-amber-200',
  error: 'bg-red-50 border-red-200 text-red-900 ring-red-200',
}

const ICON_STYLES: Record<ToastItem['type'], string> = {
  success: 'bg-emerald-500 text-white',
  info: 'bg-sky-500 text-white',
  warning: 'bg-amber-500 text-white',
  error: 'bg-red-500 text-white',
}

export default function Toast({ toast, onClose }: ToastProps) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const t1 = setTimeout(() => setVisible(true), 10)
    const t2 = setTimeout(
      () => {
        setVisible(false)
        setTimeout(() => onClose(toast.id), 250)
      },
      toast.duration ?? 6000,
    )
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [toast.id, toast.duration, onClose])

  const isClickable = !!toast.onClick

  const handleBodyClick = () => {
    if (!toast.onClick) return
    try {
      toast.onClick()
    } finally {
      setVisible(false)
      setTimeout(() => onClose(toast.id), 200)
    }
  }

  return (
    <div
      className={`pointer-events-auto w-full max-w-md rounded-2xl shadow-2xl border ring-1 p-4 flex items-start gap-3 transition-all duration-250 ${
        STYLES[toast.type]
      } ${visible ? 'translate-y-0 opacity-100' : '-translate-y-3 opacity-0'} ${
        isClickable
          ? 'cursor-pointer hover:scale-[1.02] hover:shadow-3xl transition-transform'
          : ''
      }`}
      role={isClickable ? 'button' : 'alert'}
      tabIndex={isClickable ? 0 : undefined}
      onClick={isClickable ? handleBodyClick : undefined}
      onKeyDown={
        isClickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                handleBodyClick()
              }
            }
          : undefined
      }
    >
      <div
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${ICON_STYLES[toast.type]}`}
      >
        <CheckCircle2 size={18} />
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold leading-tight">{toast.title}</p>
        {toast.message && (
          <p className="text-xs mt-1 leading-relaxed opacity-80">
            {toast.message}
          </p>
        )}
        {isClickable && (
          <p className="text-[10px] mt-1.5 font-semibold opacity-70">
            Click to open <ArrowRight/>
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation() // ← don't trigger body onClick
          setVisible(false)
          setTimeout(() => onClose(toast.id), 200)
        }}
        className="shrink-0 p-1 rounded-lg hover:bg-black/5 transition-colors"
        aria-label="Close notification"
      >
        <X size={16} />
      </button>
    </div>
  )
}