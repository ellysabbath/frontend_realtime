import { io, Socket } from 'socket.io-client'

let socket: Socket | null = null

export function getSocket(): Socket {
  if (!socket) {
    socket = io(import.meta.env.VITE_API_URL || 'http://192.168.0.132:5000', {
      transports: ['websocket'],
      withCredentials: true,
    })
    socket.on('connect', () => console.log('[ws] connected', socket!.id))
    socket.on('disconnect', (r) => console.log('[ws] disconnected', r))
    socket.on('connect_error', (e) => console.error('[ws] error', e.message))
  }
  return socket
}