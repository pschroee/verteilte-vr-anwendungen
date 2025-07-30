/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState, useRef, useMemo, useCallback } from "react"
import io from "socket.io-client"
import type { Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

export default function ClientServerClientPage() {
    const [myId, setMyId] = useState<string | null>(null)
    const [myName, setMyName] = useState<string>("")
    const [players, setPlayers] = useState<Players>({})
    const [, setConnectionStatus] = useState<string>("Connecting...")
    
    // Refs for server connection and single WebRTC connection to server
    const socketRef = useRef<any>(null)
    const serverPeerConnectionRef = useRef<RTCPeerConnection | null>(null)
    
    // A-Frame and video streaming refs
    const canvasStreamRef = useRef<MediaStream | null>(null)
    const intervalRef = useRef<number | null>(null)
    
    // Track if we've registered as a player
    const isRegisteredRef = useRef<boolean>(false)

    // ICE configuration
    const iceConfig = useMemo<RTCConfiguration>(
        () => ({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }),
        []
    )

    // Create WebRTC connection to server
    const createServerConnection = useCallback(() => {
        console.log("🔗 Creating WebRTC connection to server")
        
        const pc = new RTCPeerConnection(iceConfig)
        serverPeerConnectionRef.current = pc
        
        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate && socketRef.current) {
                console.log("🧊 Sending ICE candidate to server")
                socketRef.current.emit("ice-candidate", {
                    candidate: event.candidate
                })
            }
        }
        
        // Handle connection state changes
        pc.onconnectionstatechange = () => {
            console.log(`🔌 WebRTC connection state with server: ${pc.connectionState}`)
            
            if (pc.connectionState === 'connected') {
                console.log("✅ WebRTC connection established with server")
                setConnectionStatus("Connected to server (WebRTC)")
                
                // Start WebRTC stats collection for load testing
                const startStatsCollection = () => {
                    const statsInterval = setInterval(async () => {
                        try {
                            const stats = await pc.getStats()
                            let outboundVideoStats = null
                            
                            stats.forEach((report: any) => {
                                if (report.type === 'outbound-rtp' && report.mediaType === 'video') {
                                    outboundVideoStats = report
                                }
                            })
                            
                            // Expose WebRTC stats to window for load testing
                            ;(window as any).webrtcStats = {
                                connectionState: pc.connectionState,
                                videoDataBytes: (outboundVideoStats as any)?.bytesSent || 0,
                                videoFrames: (outboundVideoStats as any)?.framesSent || 0,
                                timestamp: Date.now()
                            }
                            
                            // Calculate bandwidth metrics
                            if (outboundVideoStats) {
                                ;(window as any).bandwidthMetrics = {
                                    video: {
                                        bitrate: (outboundVideoStats as any).bytesSent * 8, // Convert to bits
                                        timestamp: Date.now()
                                    }
                                }
                            }
                            
                        } catch (error) {
                            console.warn("📊 Error collecting WebRTC stats:", error)
                        }
                    }, 1000)
                    
                    // Clean up interval when connection closes
                    pc.addEventListener('connectionstatechange', () => {
                        if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
                            clearInterval(statsInterval)
                        }
                    })
                }
                
                startStatsCollection()
            } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                console.log("💥 WebRTC connection failed/disconnected from server")
                setConnectionStatus("WebRTC connection failed")
            }
            
            // Expose connection status to window for load testing
            ;(window as any).connectionStatus = pc.connectionState
        }
        
        return pc
    }, [iceConfig])

    // Add video tracks to server connection
    const addVideoTracksToServer = useCallback(() => {
        if (!canvasStreamRef.current || !serverPeerConnectionRef.current) return
        
        console.log("📹 Adding video tracks to server connection")
        
        const pc = serverPeerConnectionRef.current
        const senders = pc.getSenders()
        const hasVideoSender = senders.some(sender => 
            sender.track && sender.track.kind === 'video'
        )
        
        if (!hasVideoSender) {
            canvasStreamRef.current.getTracks().forEach((track) => {
                console.log(`📹 Adding ${track.kind} track to server`)
                pc.addTrack(track, canvasStreamRef.current!)
            })
            
            // Create and send offer to server
            pc.createOffer().then(offer => {
                return pc.setLocalDescription(offer)
            }).then(() => {
                if (socketRef.current) {
                    console.log("📤 Sending WebRTC offer to server")
                    socketRef.current.emit("webrtc-offer", {
                        offer: pc.localDescription
                    })
                }
            }).catch(error => {
                console.error("❌ Error creating offer to server:", error)
            })
        }
    }, [])

    // Initialize canvas stream using canvas element from DOM
    const initializeCanvasStream = useCallback(() => {
        console.log("🎥 initializeCanvasStream called")
        console.log("📊 Canvas stream ref:", !!canvasStreamRef.current)
        console.log("📊 Socket ref:", !!socketRef.current)
        console.log("📊 Is registered:", isRegisteredRef.current)
        
        if (canvasStreamRef.current) {
            console.log("⚠️ Canvas stream already exists")
            return
        }

        // Find canvas element in DOM like P2P does
        const canvas = document.querySelector('canvas') as HTMLCanvasElement
        if (!canvas) {
            console.log("❌ Canvas element not found in DOM")
            return
        }
        
        console.log("🎥 Canvas found, initializing stream for video transmission")
        console.log("📏 Canvas dimensions:", canvas.width, 'x', canvas.height)
        
        try {
            const stream = canvas.captureStream(30)
            canvasStreamRef.current = stream
            
            console.log("📹 Canvas stream created with", stream.getTracks().length, "tracks")
            stream.getTracks().forEach(track => {
                console.log(`  📺 Track: ${track.kind} - ${track.label} - readyState: ${track.readyState}`)
            })
            
            // Add tracks to server connection
            addVideoTracksToServer()
            
            // Notify server that we have a video stream
            if (socketRef.current && isRegisteredRef.current) {
                console.log("📡 Notifying server of video stream start")
                socketRef.current.emit("videoStreamStart")
            } else {
                console.log("⚠️ Cannot notify server - socket or registration missing")
            }
            
            console.log("✅ Canvas stream initialized successfully")
        } catch (error) {
            console.error("❌ Error initializing canvas stream:", error)
        }
    }, [addVideoTracksToServer])

    // Handle camera position updates
    const updatePlayerPosition = useCallback(() => {
        if (!myId) return

        // Get camera element from DOM like P2P does
        const cameraEl = document.querySelector('#camera') as any
        if (!cameraEl || !cameraEl.getAttribute) return

        const position = cameraEl.getAttribute("position")
        if (!position) return

        setPlayers((prev) => {
            const currentPlayer = prev[myId]
            if (!currentPlayer) return prev

            const newPosition = { x: position.x, y: position.y, z: position.z }
            const hasChanged = 
                Math.abs(currentPlayer.position.x - newPosition.x) > 0.01 ||
                Math.abs(currentPlayer.position.y - newPosition.y) > 0.01 ||
                Math.abs(currentPlayer.position.z - newPosition.z) > 0.01

            if (hasChanged && socketRef.current) {
                socketRef.current.emit("playerState", { position: newPosition })
                
                return {
                    ...prev,
                    [myId]: { ...currentPlayer, position: newPosition }
                }
            }

            return prev
        })
    }, [myId])

    // Handle name changes
    const handleNameChange = useCallback((newName: string) => {
        if (newName === myName || !socketRef.current) return
        
        console.log(`📝 Changing player name from "${myName}" to "${newName}"`)
        setMyName(newName)
        
        // Update local player state
        setPlayers((prev) => {
            if (myId && prev[myId]) {
                return {
                    ...prev,
                    [myId]: { ...prev[myId], name: newName }
                }
            }
            return prev
        })
        
        // Notify server of name change
        socketRef.current.emit("playerState", { name: newName })
    }, [myName, myId])

    // Handle rename function for UiPanel
    const handleRename = useCallback((nameInput: string, setNameInput: React.Dispatch<React.SetStateAction<string>>) => {
        if (nameInput.trim()) {
            handleNameChange(nameInput.trim())
            setNameInput("")
        }
    }, [handleNameChange])

    // Main effect for server connection and setup
    useEffect(() => {
        const sock = io("http://localhost:3000")
        socketRef.current = sock

        console.log("🔍 ClientServer Client connecting to server...")

        // Handle connection
        sock.on("connect", () => {
            console.log("📡 Connected to server, ID:", sock.id)
            setMyId(sock.id)
            setConnectionStatus("Connected to server")
            
            // Generate player name like P2P does
            const generatedName = `Spieler-${sock.id.substring(0, 4)}`
            setMyName(generatedName)
            
            // Register as player
            console.log("🎮 Registering as player...")
            sock.emit("registerAsPlayer", { name: generatedName })
        })

        // Handle player registration confirmation
        sock.on("playerRegistered", (data: { playerId: string; name: string }) => {
            console.log("✅ Player registration confirmed:", data)
            isRegisteredRef.current = true
            setConnectionStatus("Registered as player")
            
            // Create local player state with default position (like P2P does)
            setPlayers(prev => ({
                ...prev,
                [data.playerId]: {
                    id: data.playerId,
                    name: data.name,
                    position: { x: 0, y: 0, z: 0 } // Default like P2P, real position comes from position update loop
                }
            }))
            
            // Try to initialize canvas stream with retry logic
            const tryInitCanvas = () => {
                const canvas = document.querySelector('canvas')
                if (canvas && !canvasStreamRef.current) {
                    console.log("🎥 Canvas found, attempting to initialize stream...")
                    initializeCanvasStream()
                } else if (!canvas) {
                    console.log("⏳ Canvas not ready yet, retrying in 2 seconds...")
                    setTimeout(tryInitCanvas, 2000)
                }
            }
            
            setTimeout(tryInitCanvas, 1000)
        })

        // Create WebRTC connection to server when player is registered
        if (!serverPeerConnectionRef.current) {
            serverPeerConnectionRef.current = createServerConnection()
        }

        // Handle WebRTC answer from server
        sock.on("webrtc-answer", async (data: { answer: any }) => {
            console.log("📥 Received WebRTC answer from server")
            
            const pc = serverPeerConnectionRef.current
            if (!pc) {
                console.warn("⚠️ No server peer connection found")
                return
            }

            try {
                await pc.setRemoteDescription(new RTCSessionDescription(data.answer))
                console.log("✅ WebRTC connection established with server")
            } catch (error) {
                console.error("❌ Error handling WebRTC answer from server:", error)
            }
        })

        // Handle ICE candidates from server
        sock.on("ice-candidate", async (data: { candidate: any }) => {
            console.log("🧊 Received ICE candidate from server")
            
            const pc = serverPeerConnectionRef.current
            if (!pc) {
                console.warn("⚠️ No server peer connection found for ICE candidate")
                return
            }

            try {
                await pc.addIceCandidate(new RTCIceCandidate(data.candidate))
                console.log("✅ Added ICE candidate from server")
            } catch (error) {
                console.error("❌ Error adding ICE candidate from server:", error)
            }
        })

        // Handle other players list (so players can see each other)
        sock.on("otherPlayers", (otherPlayers: Array<{id: string; name: string; position: any}>) => {
            console.log("👥 Received other players:", otherPlayers)
            setPlayers(prev => {
                const newPlayers = { ...prev }
                otherPlayers.forEach(player => {
                    newPlayers[player.id] = {
                        id: player.id,
                        name: player.name,
                        position: player.position
                    }
                })
                return newPlayers
            })
        })

        // Handle new player joining
        sock.on("newPlayer", (player: {id: string; name: string; position: any}) => {
            console.log("👤 New player joined:", player.name)
            setPlayers(prev => ({
                ...prev,
                [player.id]: {
                    id: player.id,
                    name: player.name,
                    position: player.position
                }
            }))
        })

        // Handle player state updates (position/name changes from other players)
        sock.on("playerStateUpdate", (data: { playerId: string; playerName?: string; position?: any }) => {
            console.log("📍 Player state update:", data)
            
            setPlayers(prev => {
                if (prev[data.playerId]) {
                    return {
                        ...prev,
                        [data.playerId]: {
                            ...prev[data.playerId],
                            ...(data.playerName && { name: data.playerName }),
                            ...(data.position && { position: data.position })
                        }
                    }
                }
                return prev
            })
        })

        // Handle player disconnection
        sock.on("playerDisconnected", (data: { playerId: string }) => {
            console.log("👋 Player disconnected:", data.playerId)
            
            setPlayers(prev => {
                const newPlayers = { ...prev }
                delete newPlayers[data.playerId]
                return newPlayers
            })
        })

        // Handle disconnect
        sock.on("disconnect", () => {
            console.log("❌ Disconnected from server")
            setConnectionStatus("Disconnected")
            setMyId(null)
            isRegisteredRef.current = false
        })

        // Cleanup
        return () => {
            console.log("🧹 Cleaning up ClientServer client...")
            
            // Stop position updates
            if (intervalRef.current) {
                clearInterval(intervalRef.current)
            }
            
            // Close server connection
            if (serverPeerConnectionRef.current) {
                serverPeerConnectionRef.current.close()
                serverPeerConnectionRef.current = null
            }
            
            // Close canvas stream
            if (canvasStreamRef.current) {
                canvasStreamRef.current.getTracks().forEach(track => track.stop())
                canvasStreamRef.current = null
            }
            
            sock.disconnect()
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [createServerConnection])

    // Canvas setup effect with MutationObserver like P2P does
    useEffect(() => {
        let cleanup: (() => void) | null = null
        
        const setupCanvasCapture = () => {
            const canvas = document.querySelector('canvas')
            console.log('🔍 Looking for canvas element...', !!canvas)
            
            if (!canvas) {
                console.log('❌ No canvas element found!')
                return
            }
            
            console.log('📹 Canvas found, dimensions:', canvas.width, 'x', canvas.height)
            
            // Only initialize if we're registered and don't have a stream yet
            if (isRegisteredRef.current && !canvasStreamRef.current) {
                console.log('🎥 Canvas ready and player registered, initializing stream...')
                initializeCanvasStream()
            } else {
                console.log('⏳ Canvas found but waiting for registration or stream already exists')
            }
        }

        // Use MutationObserver to watch for canvas element
        const observer = new MutationObserver(() => {
            const canvas = document.querySelector('canvas')
            if (canvas) {
                observer.disconnect()
                setupCanvasCapture()
            }
        })

        observer.observe(document.body, {
            childList: true,
            subtree: true
        })

        // Also check immediately in case canvas already exists
        const canvas = document.querySelector('canvas')
        if (canvas) {
            observer.disconnect()
            setupCanvasCapture()
        }

        cleanup = () => {
            observer.disconnect()
            if (canvasStreamRef.current) {
                canvasStreamRef.current.getTracks().forEach(track => track.stop())
                canvasStreamRef.current = null
            }
        }

        return cleanup
    }, [initializeCanvasStream]) // Only depend on initializeCanvasStream

    // Start position updates when player is registered (like P2P - every 50ms)
    useEffect(() => {
        if (myId && !intervalRef.current) {
            console.log("🎯 Starting position update interval")
            intervalRef.current = setInterval(updatePlayerPosition, 50) // Match P2P frequency
        }
    }, [myId, updatePlayerPosition])

    return (
        <div>
            <UiPanel 
                handleRename={handleRename}
                players={players}
                myId={myId}
            />
            
            <VrScene 
                players={players}
                myId={myId}
            />
        </div>
    )
}