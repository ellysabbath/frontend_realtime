// src/lib/notify.ts

let audioCtx: AudioContext | null = null
let unlockBound = false

// ── Fallback beep (no audio file needed) ──────────────────────
function beep(freq = 880, duration = 180) {
  try {
    if (!audioCtx) {
      // @ts-ignore — webkit prefix for Safari
      audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)()
    }
    const ctx = audioCtx
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.0001, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration / 1000)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + duration / 1000)
  } catch {
    // autoplay blocked or AudioContext unsupported — silently ignore
  }
}

// ── Unlock audio on the first user gesture (browser autoplay policy) ──
export function unlockAudioOnFirstGesture() {
  if (unlockBound || typeof window === 'undefined') return
  unlockBound = true
  const unlock = () => {
    try {
      if (!audioCtx) {
        // @ts-ignore
        audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)()
      }
      audioCtx?.resume?.()
    } catch {}
    window.removeEventListener('click', unlock)
    window.removeEventListener('keydown', unlock)
    window.removeEventListener('touchstart', unlock)
  }
  window.addEventListener('click', unlock, { once: true })
  window.addEventListener('keydown', unlock, { once: true })
  window.addEventListener('touchstart', unlock, { once: true })
}

// ── Ask the user for notification permission (once) ───────────
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!('Notification' in window)) return 'denied'
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission
  }
  try {
    return await Notification.requestPermission()
  } catch {
    return 'denied'
  }
}

// ── Play the alert sound ──────────────────────────────────────
const SOUND_URL = '/sounds/new-request.mp3'

export function playAlertSound() {
  // Respect mute toggle
  const muted = localStorage.getItem('tapp_notif_muted') === '1'
  if (muted) return

  // Try the mp3 file first — fall back to the beep if it fails
  try {
    const audio = new Audio(SOUND_URL)
    audio.volume = 0.8
    const p = audio.play()
    if (p && typeof p.catch === 'function') {
      p.catch(() => beep(880, 200))
    }
  } catch {
    beep(880, 200)
  }
}

// ── Show a browser notification (system tray) ─────────────────
export function showBrowserNotification(title: string, body: string, tag?: string) {
  if (localStorage.getItem('tapp_notif_muted') === '1') return
  if (!('Notification' in window)) return
  if (Notification.permission !== 'granted') return

  try {
    // Use the service worker when available — works even if the tab is in the background
    if ('serviceWorker' in navigator && navigator.serviceWorker?.ready) {
      navigator.serviceWorker.ready
        .then((reg) => {
          reg.showNotification(title, {
            body,
            icon: '/favicon.ico',
            badge: '/favicon.ico',
            tag: tag || 'tapp-notification',
            // sound: '/sounds/new-request.mp3',  // not all browsers honor this
          } as NotificationOptions)
        })
        .catch(() => {
          new Notification(title, { body, icon: '/favicon.ico', tag })
        })
    } else {
      new Notification(title, { body, icon: '/favicon.ico', tag })
    }
  } catch {
    // Some browsers block `new Notification` in insecure contexts — silently ignore
  }
}

// ── Mute toggle helpers ────────────────────────────────────────
export function isNotifMuted(): boolean {
  return localStorage.getItem('tapp_notif_muted') === '1'
}

export function setNotifMuted(muted: boolean) {
  if (muted) localStorage.setItem('tapp_notif_muted', '1')
  else localStorage.removeItem('tapp_notif_muted')
}