
import { useEffect, useRef, useState } from 'react'
import { database } from '../firebase'
import {
  ref,
  set,
  onValue,
  push,
  remove,
} from 'firebase/database'
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Loader2,
} from 'lucide-react'

interface Props {
  roomId: string
  role: 'caller' | 'receiver'
  currentUserId: string
  onClose: () => void
}

const servers: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
      ],
    },
  ],
}

export default function CallModal({
  roomId,
  role,
  currentUserId,
  onClose,
}: Props) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [isAudioMuted, setIsAudioMuted] = useState(false)
  const [isVideoOff, setIsVideoOff] = useState(false)
  const [connectionState, setConnectionState] = useState('initializing')

  const localVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const pcRef = useRef<RTCPeerConnection | null>(null)

  useEffect(() => {
    let cancelled = false
    let pc: RTCPeerConnection | null = null
    let localStreamInstance: MediaStream | null = null

    const callDoc = ref(database, `calls/${roomId}`)
    const offerCandidates = ref(
      database,
      `calls/${roomId}/offerCandidates`
    )
    const answerCandidates = ref(
      database,
      `calls/${roomId}/answerCandidates`
    )
    const answerRef = ref(database, `calls/${roomId}/answer`)

    const unsubscribeListeners: Array<() => void> = []

    const pendingCandidates: RTCIceCandidateInit[] = []
    const processedCandidates = new Set<string>()

    const addCandidate = async (
      candidateData: RTCIceCandidateInit
    ) => {
      if (!pc || cancelled) return

      try {
        if (pc.remoteDescription) {
          await pc.addIceCandidate(
            new RTCIceCandidate(candidateData)
          )
        } else {
          pendingCandidates.push(candidateData)
        }
      } catch (error) {
        console.error('Failed to add ICE candidate:', error)
      }
    }

    const processPendingCandidates = async () => {
      if (!pc || !pc.remoteDescription || cancelled) return

      while (pendingCandidates.length > 0) {
        const candidate = pendingCandidates.shift()

        if (!candidate) continue

        try {
          await pc.addIceCandidate(
            new RTCIceCandidate(candidate)
          )
        } catch (error) {
          console.error('Failed to process ICE candidate:', error)
        }
      }
    }

    const listenForCandidates = (
      candidatesRef: ReturnType<typeof ref>
    ) => {
      const unsubscribe = onValue(candidatesRef, (snapshot) => {
        snapshot.forEach((childSnapshot) => {
          const candidateId = childSnapshot.key

          if (!candidateId || processedCandidates.has(candidateId)) {
            return
          }

          processedCandidates.add(candidateId)

          const candidateData = childSnapshot.val() as RTCIceCandidateInit

          void addCandidate(candidateData)
        })
      })

      unsubscribeListeners.push(unsubscribe)
    }

    const startCall = async () => {
      try {
        // 1. Request camera and microphone permissions
        localStreamInstance =
          await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: true,
          })

        if (cancelled) {
          localStreamInstance.getTracks().forEach((track) => track.stop())
          return
        }

        setLocalStream(localStreamInstance)

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStreamInstance
        }

        // 2. Create WebRTC peer connection
        pc = new RTCPeerConnection(servers)
        pcRef.current = pc

        // Add local media tracks
        localStreamInstance.getTracks().forEach((track) => {
          pc?.addTrack(track, localStreamInstance!)
        })

        // 3. Handle remote media
        const remoteStream = new MediaStream()

        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = remoteStream
        }

        pc.ontrack = (event) => {
          event.streams[0]?.getTracks().forEach((track) => {
            if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
              remoteStream.addTrack(track)
            }
          })

          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = remoteStream
          }
        }

        // 4. Monitor connection status
        pc.onconnectionstatechange = () => {
          if (!pc || cancelled) return

          setConnectionState(pc.connectionState)

          if (pc.connectionState === 'failed') {
            console.error('WebRTC connection failed')
          }
        }

        // 5. Send ICE candidates to Firebase
        pc.onicecandidate = (event) => {
          if (!event.candidate || cancelled) return

          const candidateData = event.candidate.toJSON()

          const candidatesRef =
            role === 'caller'
              ? offerCandidates
              : answerCandidates

          void push(candidatesRef, candidateData).catch((error) => {
            console.error('Failed to save ICE candidate:', error)
          })
        }

        // 6. Caller setup
        if (role === 'caller') {
          listenForCandidates(answerCandidates)

          const offerDescription = await pc.createOffer()

          if (cancelled) return

          await pc.setLocalDescription(offerDescription)

          const offer = {
            sdp: offerDescription.sdp,
            type: offerDescription.type,
          }

          await set(callDoc, {
            offer,
            status: 'ringing',
            callerId: currentUserId,
          })

          if (cancelled) return

          // Listen for receiver's answer
          const unsubscribeAnswer = onValue(callDoc, async (snapshot) => {
            if (cancelled || !pc) return

            const data = snapshot.val()

            if (data?.answer && !pc.currentRemoteDescription) {
              try {
                const answerDescription =
                  new RTCSessionDescription(data.answer)

                await pc.setRemoteDescription(answerDescription)

                await processPendingCandidates()

                if (!cancelled) {
                  setConnectionState('connected')
                }
              } catch (error) {
                console.error('Failed to set remote answer:', error)
              }
            }

            if (data?.status === 'ended' && !cancelled) {
              onClose()
            }
          })

          unsubscribeListeners.push(unsubscribeAnswer)

        } else {
          // 7. Receiver setup
          listenForCandidates(offerCandidates)

          const unsubscribeOffer = onValue(callDoc, async (snapshot) => {
            if (cancelled || !pc) return

            const data = snapshot.val()

            if (data?.status === 'ended') {
              onClose()
              return
            }

            if (data?.offer && !pc.currentRemoteDescription) {
              try {
                const offerDescription =
                  new RTCSessionDescription(data.offer)

                await pc.setRemoteDescription(offerDescription)

                await processPendingCandidates()

                const answerDescription = await pc.createAnswer()

                if (cancelled) return

                await pc.setLocalDescription(answerDescription)

                const answer = {
                  type: answerDescription.type,
                  sdp: answerDescription.sdp,
                  receiverId: currentUserId,
                }

                await set(answerRef, answer)

                if (!cancelled) {
                  setConnectionState('connecting')
                }
              } catch (error) {
                console.error('Failed to create call answer:', error)
                setConnectionState('error')
              }
            }
          })

          unsubscribeListeners.push(unsubscribeOffer)
        }

      } catch (error) {
        console.error('Failed to start call:', error)

        if (!cancelled) {
          setConnectionState('error')
        }
      }
    }

    void startCall()

    // 8. Cleanup
    return () => {
      cancelled = true

      unsubscribeListeners.forEach((unsubscribe) => {
        unsubscribe()
      })

      if (pc) {
        pc.ontrack = null
        pc.onicecandidate = null
        pc.onconnectionstatechange = null
        pc.close()
      }

      pcRef.current = null

      if (localStreamInstance) {
        localStreamInstance.getTracks().forEach((track) => {
          track.stop()
        })
      }

      setLocalStream(null)

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = null
      }

      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = null
      }

      // Only the caller removes the shared call record.
      if (role === 'caller') {
        void remove(callDoc).catch((error) => {
          console.error('Failed to remove call:', error)
        })
      }
    }
  }, [roomId, role, currentUserId, onClose])

  // 9. Toggle microphone
  const toggleAudio = () => {
    if (!localStream) return

    const nextMuted = !isAudioMuted

    localStream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted
    })

    setIsAudioMuted(nextMuted)
  }

  // 10. Toggle camera
  const toggleVideo = () => {
    if (!localStream) return

    const nextVideoOff = !isVideoOff

    localStream.getVideoTracks().forEach((track) => {
      track.enabled = !nextVideoOff
    })

    setIsVideoOff(nextVideoOff)
  }

  // 11. End call
  const handleEndCall = async () => {
    try {
      if (role === 'caller') {
        await remove(ref(database, `calls/${roomId}`))
      } else {
        await set(ref(database, `calls/${roomId}/status`), 'ended')
      }
    } catch (error) {
      console.error('Failed to end call:', error)
    } finally {
      onClose()
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-slate-950 p-2 sm:p-4">

      {/* Video Container */}
      <div className="relative flex h-full max-h-[900px] w-full max-w-6xl items-center justify-center overflow-hidden rounded-xl border border-slate-700 bg-black shadow-2xl sm:aspect-video sm:h-auto sm:rounded-3xl">

        {/* Remote Video */}
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />

        {/* Local Video */}
        <div className="absolute right-3 top-3 z-10 h-28 w-24 overflow-hidden rounded-xl border-2 border-slate-500 bg-slate-800 shadow-xl sm:right-5 sm:top-5 sm:h-48 sm:w-36 md:h-56 md:w-44">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover"
          />
        </div>

        {/* Connection Status */}
        {connectionState !== 'connected' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-900/80 px-4 text-center text-white">

            {connectionState !== 'error' && (
              <Loader2
                className="mb-4 animate-spin"
                size={40}
              />
            )}

            <p className="text-lg font-semibold sm:text-xl">
              {connectionState === 'error'
                ? 'Call Failed'
                : connectionState === 'disconnected'
                  ? 'Connection Interrupted'
                  : 'Connecting to call...'}
            </p>

            <p className="mt-2 text-xs text-slate-300 sm:text-sm">
              {connectionState === 'error'
                ? 'Check your camera, microphone and internet connection.'
                : 'Waiting for the other person'}
            </p>
          </div>
        )}

        {/* Call Controls */}
        <div className="absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-600 bg-slate-800/90 px-3 py-3 shadow-xl backdrop-blur sm:bottom-7 sm:gap-4 sm:px-6">

          {/* Microphone */}
          <button
            type="button"
            onClick={toggleAudio}
            disabled={!localStream}
            aria-label={isAudioMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors disabled:opacity-50 sm:h-14 sm:w-14 ${
              isAudioMuted
                ? 'bg-red-500 hover:bg-red-600'
                : 'bg-slate-600 hover:bg-slate-500'
            }`}
          >
            {isAudioMuted ? (
              <MicOff size={21} />
            ) : (
              <Mic size={21} />
            )}
          </button>

          {/* Camera */}
          <button
            type="button"
            onClick={toggleVideo}
            disabled={!localStream}
            aria-label={isVideoOff ? 'Turn camera on' : 'Turn camera off'}
            className={`flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors disabled:opacity-50 sm:h-14 sm:w-14 ${
              isVideoOff
                ? 'bg-red-500 hover:bg-red-600'
                : 'bg-slate-600 hover:bg-slate-500'
            }`}
          >
            {isVideoOff ? (
              <VideoOff size={21} />
            ) : (
              <Video size={21} />
            )}
          </button>

          {/* End Call */}
          <button
            type="button"
            onClick={handleEndCall}
            aria-label="End call"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-red-600 text-white transition-colors hover:bg-red-700 sm:h-14 sm:w-14"
          >
            <PhoneOff size={21} />
          </button>

        </div>
      </div>
    </div>
  )
}
