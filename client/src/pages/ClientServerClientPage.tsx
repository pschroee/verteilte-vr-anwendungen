import { useEffect, useState, useRef, type Dispatch, type SetStateAction } from "react"
import io from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

export default function ClientServerClientPage() {
    const [socket, setSocket] = useState<SocketIOClient.Socket>()
    const [players, setPlayers] = useState<Players>({})
    const [myId, setMyId] = useState<string | null>(null)
    const canvasStreamRef = useRef<MediaStream | null>(null)
    const serverConnectionRef = useRef<RTCPeerConnection | null>(null)

    // NEW: Function to create WebRTC connection to server
    const createServerConnection = async (): Promise<void> => {
        if (!canvasStreamRef.current || !socket) {
            console.error('❌ No canvas stream or socket available for server connection')
            return
        }

        console.log('📺 Creating WebRTC connection to server...')
        
        const iceConfig = {
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }
        
        const pc = new RTCPeerConnection(iceConfig)
        serverConnectionRef.current = pc
        
        // Add video track to server
        const videoTrack = canvasStreamRef.current.getVideoTracks()[0]
        if (videoTrack) {
            pc.addTrack(videoTrack, canvasStreamRef.current)
            console.log('📤 Added video track to server connection')
        }
        
        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate && socket) {
                socket.emit('webrtc-ice-candidate-to-server', {
                    candidate: event.candidate
                })
            }
        }

        // Handle connection state changes
        pc.onconnectionstatechange = () => {
            console.log(`🔌 WebRTC connection to server: ${pc.connectionState}`)
        }
        
        // Create offer for server
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        
        console.log(`📤 Sending WebRTC offer to server`)
        socket.emit('webrtc-offer-to-server', {
            offer: offer,
            role: 'player'
        })
        console.log(`✅ WebRTC offer sent to server`)
    }

    useEffect(() => {
        const sock = io("http://localhost:3000")
        setSocket(sock)

        sock.on("connect", () => {
            setMyId(sock.id ?? null)
            // Register as a player
            sock.emit("registerAsPlayer")
            console.log("🎮 Registered as player:", sock.id)
        })

        sock.on("currentPlayers", (all: PlayerState[]) => {
            const map: Players = {}
            all.forEach((p) => (map[p.id] = p))
            setPlayers(map)
        })

        sock.on("newPlayer", (p: PlayerState) => {
            setPlayers((prev) => ({ ...prev, [p.id]: p }))
        })

        sock.on("playerMoved", (p: PlayerState) => {
            setPlayers((prev) => ({ ...prev, [p.id]: p }))
        })

        sock.on("playerRenamed", (p: PlayerState) => {
            setPlayers((prev) => ({ ...prev, [p.id]: p }))
        })

        sock.on("playerDisconnected", (id: string) => {
            setPlayers((prev) => {
                const copy = { ...prev }
                delete copy[id]
                return copy
            })
        })

        // NEW: Handle WebRTC responses from server
        sock.on("webrtc-answer-from-server", async (data: { answer: RTCSessionDescriptionInit }) => {
            if (serverConnectionRef.current) {
                await serverConnectionRef.current.setRemoteDescription(new RTCSessionDescription(data.answer))
                console.log(`📨 Received WebRTC answer from server`)
            }
        })

        sock.on("webrtc-ice-candidate-from-server", (data: { candidate: RTCIceCandidateInit }) => {
            if (serverConnectionRef.current) {
                serverConnectionRef.current.addIceCandidate(new RTCIceCandidate(data.candidate))
                console.log(`🧊 Added ICE candidate from server`)
            }
        })

        return () => {
            // Clean up server connection
            if (serverConnectionRef.current) {
                serverConnectionRef.current.close()
                console.log(`🚫 Closed connection to server`)
                serverConnectionRef.current = null
            }
            
            sock.disconnect()
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
        const sendPosition = () => {
            const cameraEl = document.querySelector("#camera")
            if (cameraEl && socket) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const pos = (cameraEl as any).getAttribute("position")
                socket.emit("playerMovement", pos)
            }
        }
        const interval = setInterval(sendPosition, 50)
        return () => clearInterval(interval)
    }, [socket])

    // Canvas Capture Setup
    useEffect(() => {
        let cleanup: (() => void) | null = null

        const setupCanvasCapture = () => {
            const canvas = document.querySelector('canvas')
            console.log('🔍 Looking for canvas element...', canvas)
            
            if (!canvas) {
                console.error('Kein Canvas-Element gefunden!')
                return
            }

            console.log('📹 Canvas found, dimensions:', canvas.width, 'x', canvas.height)

            try {
                const stream = canvas.captureStream(30) // 30 FPS
                canvasStreamRef.current = stream
                console.log('🎥 Stream created:', stream)
                console.log('📊 Stream tracks:', stream.getTracks())

                const frameInterval: number | null = null

                // NEW: Create WebRTC connection to server instead of notifying for viewers
                if (socket && myId && canvasStreamRef.current) {
                    socket.emit('videoStreamStart', { playerId: myId })
                    console.log('📤 Notified server about video stream start')
                    
                    // Create WebRTC connection to server
                    setTimeout(() => {
                        createServerConnection().catch(console.error)
                    }, 1000) // Small delay to ensure stream is ready
                }

                const video = document.createElement('video')
                video.autoplay = true
                video.muted = true // Important for autoplay
                video.playsInline = true
                video.srcObject = stream
                video.style.position = 'fixed'
                video.style.top = '10px'
                video.style.right = '10px'
                video.style.zIndex = '9999'
                video.style.width = '200px'
                video.style.height = 'auto'
                video.style.border = '2px solid red'
                video.style.backgroundColor = 'black'
                
                // Add event handlers
                video.onloadedmetadata = () => {
                    console.log('✅ Video metadata loaded')
                    video.play().catch(e => console.error('Video play error:', e))
                }
                
                video.onplay = () => {
                    console.log('▶️ Video started playing')
                }
                
                video.onerror = (e) => {
                    console.error('❌ Video error:', e)
                }

                document.body.appendChild(video)
                console.log('✅ Canvas capture preview created and added to DOM')

                cleanup = () => {
                    if (frameInterval) {
                        clearInterval(frameInterval)
                    }
                    if (video.parentNode) {
                        document.body.removeChild(video)
                    }
                    stream.getTracks().forEach(track => track.stop())
                    canvasStreamRef.current = null
                    
                    // Notify server that stream stopped
                    if (socket && myId) {
                        socket.emit('videoStreamStop', { playerId: myId })
                    }
                }
            } catch (error) {
                console.error('Error setting up canvas capture:', error)
            }
        }

        // Use MutationObserver to watch for canvas element
        const observer = new MutationObserver(() => {
            const canvas = document.querySelector('canvas')
            if (canvas && socket && myId) {
                observer.disconnect()
                setupCanvasCapture()
            }
        })

        // Start observing
        observer.observe(document.body, {
            childList: true,
            subtree: true
        })

        // Also check immediately in case canvas already exists
        const canvas = document.querySelector('canvas')
        if (canvas && socket && myId) {
            observer.disconnect()
            setupCanvasCapture()
        }

        return () => {
            observer.disconnect()
            if (cleanup) {
                cleanup()
            }
        }
    }, [socket, myId])

    const handleRename = (nameInput: string, setNameInput: Dispatch<SetStateAction<string>>) => {
        if (nameInput.trim() && socket) {
            socket.emit("playerNameChange", nameInput.trim())
            setNameInput("")
        }
    }

    return (
        <>
            <UiPanel handleRename={handleRename} players={players} myId={myId} />
            <VrScene players={players} myId={myId} />
        </>
    )
}
