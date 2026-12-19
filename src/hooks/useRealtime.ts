import { useEffect, useState } from 'react'
import { getSocket } from '../lib/socket'
import { useAuth } from '../context/AuthContext'

export function useCustomerRequests() {
  const { user } = useAuth()
  const [requests, setRequests] = useState<any[]>([])

  useEffect(() => {
    if (!user?.userId) return
    const socket = getSocket()

    socket.emit('customer:watch', { customerId: user.userId })

    fetch(
      `${import.meta.env.VITE_API_URL}/api/customer/requests/?customerId=${user.userId}`,
    )
      .then((r) => r.json())
      .then(setRequests)

    const onList = (p: { requests: any[] }) => setRequests(p.requests)
    const onUpdated = (r: any) =>
      setRequests((prev) =>
        prev.map((x) => (x.id === r.id ? { ...x, ...r } : x)),
      )

    socket.on('customer:requests', onList)
    socket.on('request:updated', onUpdated)

    return () => {
      socket.off('customer:requests', onList)
      socket.off('request:updated', onUpdated)
    }
  }, [user?.userId])

  return requests
}

export function useTechnicianRequests() {
  const { user } = useAuth()
  const [requests, setRequests] = useState<any[]>([])

  useEffect(() => {
    if (!user?.userId) return
    const socket = getSocket()

    socket.emit('technician:watch')

    fetch(`${import.meta.env.VITE_API_URL}/api/technician/requests/`)
      .then((r) => r.json())
      .then(setRequests)

    const onList = (p: { requests: any[] }) => setRequests(p.requests)
    socket.on('technician:requests', onList)

    // ★ Block body — do NOT return the socket
    return () => {
      socket.off('technician:requests', onList)
    }
  }, [user?.userId])

  return requests
}

export function useNotifications() {
  const { user } = useAuth()
  const [items, setItems] = useState<any[]>([])

  useEffect(() => {
    if (!user?.userId) return
    const socket = getSocket()

    socket.emit('notif:watch', { userId: user.userId })

    fetch(
      `${import.meta.env.VITE_API_URL}/api/notifications/?userId=${user.userId}`,
    )
      .then((r) => r.json())
      .then(setItems)

    const onNew = (n: any) => setItems((prev) => [n, ...prev])
    socket.on('notification:new', onNew)

    // ★ Block body — do NOT return the socket
    return () => {
      socket.off('notification:new', onNew)
    }
  }, [user?.userId])

  return items
}