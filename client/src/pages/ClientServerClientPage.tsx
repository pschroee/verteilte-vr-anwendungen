import { useEffect, useState, useRef, useMemo, useCallback } from "react"
import io from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

// Interface for A-Frame camera
interface CameraElement {
    getAttribute: <T extends { x: number; y: number; z: number }>(name: string) => T | null
}

// WebRTC signaling payload
interface SignalPayload {
    from: string
    to: string
    signal: any
    type?: 'offer' | 'answer' | 'ice'
}

export default function ClientServerClientPage() {
    const [myId, setMyId] = useState<string | null>(null)
    const [myName, setMyName] = useState<string>("")
    const [players, setPlayers] = useState<Players>({})
    const [connectionStatus, setConnectionStatus] = useState<string>("Connecting...")
    
    // Refs for server connection and viewer WebRTC connections
    const socketRef = useRef<any>(null)
    const viewerConnectionsRef = useRef<Record<string, RTCPeerConnection>>({})
    const iceCandidateQueuesRef = useRef<Record<string, RTCIceCandidateInit[]>>({})
    
    // A-Frame and video streaming refs
    const canvasStreamRef = useRef<MediaStream | null>(null)
    const intervalRef = useRef<NodeJS.Timeout | null>(null)
    
    // Track if we've registered as a player
    const isRegisteredRef = useRef<boolean>(false)

    // ICE configuration
    const iceConfig = useMemo<RTCConfiguration>(
        () => ({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }),
        []
    )

    // Helper function to process queued ICE candidates
    const processQueuedIceCandidates = useCallback(async (viewerId: string) => {
        const pc = viewerConnectionsRef.current[viewerId]
        const queue = iceCandidateQueuesRef.current[viewerId]
        
        if (!pc || !queue || queue.length === 0) return
        
        console.log(`🧊 Processing ${queue.length} queued ICE candidates for viewer ${viewerId}`)
        
        for (const candidate of queue) {
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate))
                console.log(`✅ Added queued ICE candidate for viewer ${viewerId}`)
            } catch (err) {
                console.error("Error adding queued ICE candidate:", err)
            }
        }
        
        // Clear the queue
        iceCandidateQueuesRef.current[viewerId] = []
    }, [])

    // Create WebRTC connection for a viewer
    const createViewerConnection = useCallback((viewerId: string) => {
        console.log(`🔗 Creating WebRTC connection for viewer: ${viewerId}`)
        
        const pc = new RTCPeerConnection(iceConfig)
        viewerConnectionsRef.current[viewerId] = pc
        
        // Initialize ICE candidate queue
        if (!iceCandidateQueuesRef.current[viewerId]) {
            iceCandidateQueuesRef.current[viewerId] = []
        }

        // Add video tracks if canvas stream is ready
        if (canvasStreamRef.current) {
            console.log(`📹 Adding video tracks to viewer connection: ${viewerId}`)
            canvasStreamRef.current.getTracks().forEach((track) => {
                pc.addTrack(track, canvasStreamRef.current!)
            })
        } else {
            console.log(`⚠️ Canvas stream not ready for viewer ${viewerId}, will add tracks later`)
        }

        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate && socketRef.current) {
                console.log(`🧊 Sending ICE candidate to viewer ${viewerId}`)
                socketRef.current.emit("signal", {
                    to: viewerId,
                    signal: { candidate: event.candidate },
                    type: 'ice'
                })
            }
        }

        // Handle connection state changes
        pc.onconnectionstatechange = () => {
            console.log(`🔌 Connection state with viewer ${viewerId}: ${pc.connectionState}`)
            
            if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                console.log(`💥 Connection ${pc.connectionState} with viewer ${viewerId}, cleaning up...`)
                delete viewerConnectionsRef.current[viewerId]
                delete iceCandidateQueuesRef.current[viewerId]
            }
        }

        return pc
    }, [iceConfig])

    // Add video tracks to all viewer connections
    const addVideoTracksToAllViewers = useCallback(() => {
        if (!canvasStreamRef.current) return
        
        console.log(`📹 Adding video tracks to ${Object.keys(viewerConnectionsRef.current).length} viewer connections`)
        
        Object.entries(viewerConnectionsRef.current).forEach(([viewerId, pc]) => {
            const senders = pc.getSenders()
            const hasVideoSender = senders.some(sender => 
                sender.track && sender.track.kind === 'video'
            )
            
            if (!hasVideoSender) {
                canvasStreamRef.current!.getTracks().forEach((track) => {
                    console.log(`📹 Adding ${track.kind} track to viewer ${viewerId}`)
                    pc.addTrack(track, canvasStreamRef.current!)
                })
            }
        })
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
            
            // Add tracks to existing viewer connections
            addVideoTracksToAllViewers()
            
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
    }, [addVideoTracksToAllViewers])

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

        // Handle viewer requesting stream
        sock.on("viewer-request-stream", async (data: { viewerId: string; viewerInfo: any }) => {
            const { viewerId } = data
            console.log(`📺 Viewer ${viewerId} requesting stream`)
            
            try {
                // Create WebRTC connection for this viewer
                const pc = createViewerConnection(viewerId)
                
                // Create offer
                const offer = await pc.createOffer()
                await pc.setLocalDescription(offer)
                
                // Send offer to server for relay to viewer
                sock.emit("signal", {
                    to: viewerId,
                    signal: { sdp: offer },
                    type: 'offer'
                })
                
                console.log(`📤 Sent WebRTC offer to viewer ${viewerId}`)
            } catch (error) {
                console.error(`❌ Error creating offer for viewer ${viewerId}:`, error)
            }
        })

        // Handle WebRTC signaling
        sock.on("signal", async (data: { from: string; signal: any; type?: string }) => {
            const { from: viewerId, signal, type } = data
            console.log(`📨 Received ${type || 'signal'} from viewer ${viewerId}`)
            
            const pc = viewerConnectionsRef.current[viewerId]
            if (!pc) {
                console.warn(`⚠️ No peer connection found for viewer ${viewerId}`)
                return
            }

            try {
                if (signal.sdp) {
                    const desc = new RTCSessionDescription(signal.sdp)
                    
                    if (desc.type === "answer") {
                        console.log(`📥 Received answer from viewer ${viewerId}`)
                        await pc.setRemoteDescription(desc)
                        
                        // Process queued ICE candidates
                        await processQueuedIceCandidates(viewerId)
                        
                        console.log(`✅ WebRTC connection established with viewer ${viewerId}`)
                    }
                }

                if (signal.candidate) {
                    if (pc.remoteDescription) {
                        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate))
                        console.log(`🧊 Added ICE candidate from viewer ${viewerId}`)
                    } else {
                        console.log(`📦 Queuing ICE candidate from viewer ${viewerId}`)
                        if (!iceCandidateQueuesRef.current[viewerId]) {
                            iceCandidateQueuesRef.current[viewerId] = []
                        }
                        iceCandidateQueuesRef.current[viewerId].push(signal.candidate)
                    }
                }
            } catch (error) {
                console.error(`❌ Error handling signal from viewer ${viewerId}:`, error)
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
            
            // Close all viewer connections
            Object.values(viewerConnectionsRef.current).forEach(pc => pc.close())
            viewerConnectionsRef.current = {}
            iceCandidateQueuesRef.current = {}
            
            // Close canvas stream
            if (canvasStreamRef.current) {
                canvasStreamRef.current.getTracks().forEach(track => track.stop())
                canvasStreamRef.current = null
            }
            
            sock.disconnect()
        }
    }, [])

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