import { useEffect, useState, useRef, useMemo, useCallback, type Dispatch, type SetStateAction } from "react"
import io from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrSceneHeadless from "../components/VrSceneHeadless"

// For automated testing metrics
declare global {
    interface Window {
        connectionStatus: string;
        videoMetrics: {
            frameRate: number;
            activeStreams: number;
        };
        bandwidthMetrics: Record<string, {
            bitrate: number;
            timestamp: number;
        }>;
    }
}

// A) Interface für A-Frame-Kamera
interface CameraElement {
    getAttribute: <T extends { x: number; y: number; z: number }>(name: string) => T | null
}

// B) Channel-Nachrichten-Typen
type ChannelMessage =
    | { type: "fullState"; players: Players }
    | { type: "newPlayer"; player: PlayerState }
    | { type: "playerMoved"; id: string; position: PlayerState["position"] }
    | { type: "playerNameChange"; id: string; name: string }
    | { type: "playerDisconnected"; id: string }

// C) Payload-Typ für WebRTC-Signaling
interface SignalPayload {
    from: string
    to: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    signal: any
}

export default function P2PClientPageHeadless() {
    const [myId, setMyId] = useState<string | null>(null)
    const [players, setPlayers] = useState<Players>({})

    // Refs für alle PeerConnections und DataChannels
    const peersRef = useRef<Record<string, RTCPeerConnection>>({})
    const dataChannelsRef = useRef<Record<string, RTCDataChannel>>({})
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const socketRef = useRef<any>(null)

    // Testing metrics
    const metricsRef = useRef({
        connectionCount: 0,
        streamCount: 0,
        lastUpdate: Date.now()
    })

    // ──────────────────────────────────────────────────────────────────────────
    // 1) ICE-Konfiguration
    const iceConfig = useMemo<RTCConfiguration>(
        () => ({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }),
        []
    )

    // ──────────────────────────────────────────────────────────────────────────
    // 2) Hilfsfunktion: Bestimme wer der "Initiator" ist (kleinere Socket-ID)
    const shouldInitiate = useCallback((mySocketId: string, remoteSocketId: string) => {
        return mySocketId < remoteSocketId
    }, [])

    // ──────────────────────────────────────────────────────────────────────────
    // 3) Testing Metrics Updates
    const updateMetrics = useCallback(() => {
        const connectionCount = Object.keys(peersRef.current).length
        const activeStreams = Object.values(peersRef.current).reduce((count, pc) => {
            return count + pc.getLocalStreams?.().length || 0
        }, 0)

        metricsRef.current = {
            connectionCount,
            streamCount: activeStreams,
            lastUpdate: Date.now()
        }

        // Update global metrics for testing framework
        window.connectionStatus = myId ? 'connected' : 'connecting'
        window.videoMetrics = {
            frameRate: 30, // Simulated frame rate
            activeStreams
        }
        window.bandwidthMetrics = Object.keys(peersRef.current).reduce((metrics, peerId) => {
            metrics[peerId] = {
                bitrate: 1000000, // 1 Mbps simulated
                timestamp: Date.now()
            }
            return metrics
        }, {} as Record<string, { bitrate: number; timestamp: number }>)

        console.log(`📊 Metrics: ${connectionCount} connections, ${activeStreams} streams`)
    }, [myId])

    // ──────────────────────────────────────────────────────────────────────────
    // 4) DataChannel-Initialisierung
    const setupDataChannel = useCallback((dc: RTCDataChannel, peerId: string) => {
        dc.onopen = () => {
            console.log("📬 DataChannel open zu Peer", peerId)
            updateMetrics()

            // Sende sofort unseren aktuellen Player-State
            setPlayers((currentPlayers) => {
                const myPlayerId = Object.keys(currentPlayers).find((id) => id !== peerId)
                if (myPlayerId && currentPlayers[myPlayerId]) {
                    const newPlayerMsg: ChannelMessage = {
                        type: "newPlayer",
                        player: currentPlayers[myPlayerId]!,
                    }
                    if (dc.readyState === "open") {
                        console.log("📤 Sending my player info to", peerId, ":", currentPlayers[myPlayerId]!.name)
                        dc.send(JSON.stringify(newPlayerMsg))
                    }
                }
                return currentPlayers
            })
        }

        dc.onmessage = (ev) => {
            try {
                const msg: ChannelMessage = JSON.parse(ev.data)
                // Don't log every playerMoved message for cleaner testing output
                if (msg.type !== 'playerMoved') {
                    console.log("📨 Received message:", msg.type, "from peer:", peerId)
                }

                switch (msg.type) {
                    case "fullState":
                        console.log("🔄 Updating fullState with players:", Object.keys(msg.players))
                        setPlayers((prev) => {
                            const merged: Players = { ...prev }
                            Object.values(msg.players).forEach((p) => {
                                if (!Object.values(prev).some((existingPlayer) => existingPlayer.id === p.id)) {
                                    merged[p.id] = p
                                    console.log("➕ Added player from fullState:", p.name, p.id)
                                }
                            })
                            return merged
                        })
                        break
                    case "newPlayer":
                        console.log("👤 Adding new player:", msg.player.name, msg.player.id)
                        setPlayers((prev) => {
                            if (prev[msg.player.id]) {
                                return prev
                            }
                            return {
                                ...prev,
                                [msg.player.id]: msg.player,
                            }
                        })
                        break
                    case "playerMoved":
                        setPlayers((prev) => {
                            if (!prev[msg.id]) {
                                return {
                                    ...prev,
                                    [msg.id]: {
                                        id: msg.id,
                                        name: `Spieler-${msg.id.substring(0, 4)}`,
                                        position: msg.position,
                                    },
                                }
                            }
                            return {
                                ...prev,
                                [msg.id]: {
                                    ...prev[msg.id],
                                    position: msg.position,
                                },
                            }
                        })
                        break
                    case "playerNameChange":
                        setPlayers((prev) => {
                            if (!prev[msg.id]) {
                                return {
                                    ...prev,
                                    [msg.id]: {
                                        id: msg.id,
                                        name: msg.name,
                                        position: { x: 0, y: 0, z: 0 },
                                    },
                                }
                            }
                            return {
                                ...prev,
                                [msg.id]: {
                                    ...prev[msg.id],
                                    name: msg.name,
                                },
                            }
                        })
                        break
                    case "playerDisconnected":
                        console.log("👋 Player disconnected:", msg.id)
                        setPlayers((prev) => {
                            const copy = { ...prev }
                            delete copy[msg.id]
                            return copy
                        })
                        break
                    default:
                        console.warn("Unbekannte ChannelMessage:", msg)
                }
            } catch (e) {
                console.warn("Fehler parsing ChannelMessage:", e)
            }
        }

        dc.onerror = (error) => {
            console.error("DataChannel error with peer", peerId, ":", error)
        }

        dc.onclose = () => {
            console.log("📪 DataChannel closed with peer", peerId)
            updateMetrics()
        }
    }, [updateMetrics])

    // ──────────────────────────────────────────────────────────────────────────
    // 5) PeerConnection erstellen
    const createPeerConnection = useCallback(
        (remoteId: string, isInitiator: boolean) => {
            console.log(`🔗 Creating PeerConnection with ${remoteId}, isInitiator: ${isInitiator}`)

            const pc = new RTCPeerConnection(iceConfig)
            peersRef.current[remoteId] = pc

            // ICE Candidate Handler
            pc.onicecandidate = (ev) => {
                if (ev.candidate && socketRef.current) {
                    const payload: SignalPayload = {
                        from: socketRef.current.id,
                        to: remoteId,
                        signal: { candidate: ev.candidate },
                    }
                    socketRef.current.emit("signal", payload)
                }
            }

            pc.onconnectionstatechange = () => {
                console.log(`🔌 Connection state with ${remoteId}: ${pc.connectionState}`)
                updateMetrics()
            }

            // Add canvas stream if available
            if (canvasStreamRef.current) {
                canvasStreamRef.current.getTracks().forEach((track) => {
                    console.log('📤 Adding existing canvas track to new peer:', track.kind)
                    pc.addTrack(track, canvasStreamRef.current!)
                })
            }

            if (isInitiator) {
                // Initiator erstellt DataChannel
                const dc = pc.createDataChannel("game")
                dataChannelsRef.current[remoteId] = dc
                setupDataChannel(dc, remoteId)
            } else {
                // Non-Initiator wartet auf DataChannel
                pc.ondatachannel = (event) => {
                    const dc = event.channel
                    dataChannelsRef.current[remoteId] = dc
                    setupDataChannel(dc, remoteId)
                }
            }

            return pc
        },
        [iceConfig, setupDataChannel, updateMetrics]
    )

    // ──────────────────────────────────────────────────────────────────────────
    // 6) Signalisierungs-UseEffect
    useEffect(() => {
        const sock = io("http://localhost:3001")
        socketRef.current = sock

        // 6.1) On Connect
        sock.on("connect", () => {
            const selfId = sock.id
            setMyId(selfId)
            console.log("✅ Signalisierungs-Socket verbunden, myId =", selfId)

            const defaultName = `Spieler-${selfId.substring(0, 4)}`
            const myPlayer: PlayerState = {
                id: selfId,
                name: defaultName,
                position: { x: 0, y: 0, z: 0 },
            }

            setPlayers(() => ({
                [selfId]: myPlayer,
            }))

            updateMetrics()
        })

        // 6.2) Existing Peers
        sock.on("existingPeers", (peerIds: string[]) => {
            console.log("👥 Existing peers:", peerIds)
            peerIds.forEach((existingId) => {
                if (!sock.id || existingId === sock.id) return

                const isInitiator = shouldInitiate(sock.id, existingId)
                const pc = createPeerConnection(existingId, isInitiator)

                if (isInitiator) {
                    pc.createOffer()
                        .then((offer) => pc.setLocalDescription(offer))
                        .then(() => {
                            if (pc.localDescription) {
                                const payload: SignalPayload = {
                                    from: sock.id,
                                    to: existingId,
                                    signal: { sdp: pc.localDescription },
                                }
                                sock.emit("signal", payload)
                            }
                        })
                        .catch((err) => console.error("Fehler createOffer:", err))
                }
            })
        })

        // 6.3) New Peer Joined
        sock.on("peer-joined", (newPeerId: string) => {
            if (!sock.id || newPeerId === sock.id) return
            console.log("➡️ Neuer Peer ist online:", newPeerId)

            const isInitiator = shouldInitiate(sock.id, newPeerId)
            const pc = createPeerConnection(newPeerId, isInitiator)

            if (isInitiator) {
                pc.createOffer()
                    .then((offer) => pc.setLocalDescription(offer))
                    .then(() => {
                        if (pc.localDescription) {
                            const payload: SignalPayload = {
                                from: sock.id,
                                to: newPeerId,
                                signal: { sdp: pc.localDescription },
                            }
                            sock.emit("signal", payload)
                        }
                    })
                    .catch((err) => console.error("Fehler createOffer:", err))
            }
        })

        // 6.4) Signal Handler
        sock.on("signal", async (payload: SignalPayload) => {
            const { from: remoteId, signal } = payload
            if (!sock.id || remoteId === sock.id) return

            let pc = peersRef.current[remoteId]
            if (!pc) {
                const isInitiator = shouldInitiate(sock.id, remoteId)
                pc = createPeerConnection(remoteId, isInitiator)
            }

            try {
                if (signal.sdp) {
                    const desc = new RTCSessionDescription(signal.sdp)

                    if (desc.type === "offer") {
                        if (pc.signalingState !== "stable" || !pc.remoteDescription) {
                            await pc.setRemoteDescription(desc)
                            const answer = await pc.createAnswer()
                            await pc.setLocalDescription(answer)

                            const payload2: SignalPayload = {
                                from: sock.id,
                                to: remoteId,
                                signal: { sdp: pc.localDescription },
                            }
                            sock.emit("signal", payload2)
                        }
                    } else if (desc.type === "answer") {
                        if (pc.signalingState === "have-local-offer") {
                            await pc.setRemoteDescription(desc)
                        }
                    }
                }

                if (signal.candidate) {
                    if (pc.remoteDescription) {
                        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate))
                    }
                }
            } catch (err) {
                console.error("Fehler bei signal handling:", err)
            }
        })

        // 6.5) Peer Left
        sock.on("peer-left", (leftId: string) => {
            console.log("⛔️ Peer hat die Verbindung getrennt:", leftId)

            const dc = dataChannelsRef.current[leftId]
            if (dc) {
                try {
                    dc.close()
                } catch {
                    /* ignore */
                }
                delete dataChannelsRef.current[leftId]
            }

            const pc = peersRef.current[leftId]
            if (pc) {
                try {
                    pc.close()
                } catch {
                    /* ignore */
                }
                delete peersRef.current[leftId]
            }

            setPlayers((prev) => {
                const copy = { ...prev }
                delete copy[leftId]
                return copy
            })

            updateMetrics()
        })

        return () => {
            sock.disconnect()
            Object.values(dataChannelsRef.current).forEach((dc) => {
                try {
                    dc.close()
                } catch {
                    /* ignore */
                }
            })
            Object.values(peersRef.current).forEach((pc) => {
                try {
                    pc.close()
                } catch {
                    /* ignore */
                }
            })
        }
    }, [shouldInitiate, createPeerConnection, updateMetrics])

    // ──────────────────────────────────────────────────────────────────────────
    // 7) Position Broadcasting (simplified for headless)
    useEffect(() => {
        const interval = setInterval(() => {
            if (!myId) return
            
            // Simulate camera movement for testing
            const time = Date.now() / 1000
            const simulatedPos = {
                x: Math.sin(time * 0.1) * 2,
                y: 1.6,
                z: Math.cos(time * 0.1) * 2
            }

            setPlayers((prev) => ({
                ...prev,
                [myId]: { ...prev[myId], position: simulatedPos },
            }))

            const movementMsg: ChannelMessage = {
                type: "playerMoved",
                id: myId,
                position: simulatedPos,
            }
            Object.values(dataChannelsRef.current).forEach((dc) => {
                if (dc.readyState === "open") {
                    dc.send(JSON.stringify(movementMsg))
                }
            })
        }, 50)
        return () => clearInterval(interval)
    }, [myId])

    // ──────────────────────────────────────────────────────────────────────────
    // 8) Canvas Capture Setup (with headless fallback)
    const canvasStreamRef = useRef<MediaStream | null>(null)
    
    useEffect(() => {
        let cleanup: (() => void) | null = null

        const setupCanvasCapture = () => {
            // Try to find A-Frame canvas first
            let canvas = document.querySelector('canvas')
            
            if (!canvas) {
                // Create fallback canvas for headless environments
                canvas = document.createElement('canvas')
                canvas.width = 300
                canvas.height = 150
                
                const ctx = canvas.getContext('2d')
                if (ctx) {
                    // Draw simple test pattern
                    ctx.fillStyle = '#AAEEEE'
                    ctx.fillRect(0, 0, canvas.width, canvas.height)
                    ctx.fillStyle = '#000'
                    ctx.fillText('VR Test Scene', 10, 30)
                }
                
                document.body.appendChild(canvas)
                console.log('📹 Created fallback canvas for headless environment')
            }

            console.log('📹 Canvas found, dimensions:', canvas.width, 'x', canvas.height)

            try {
                const stream = canvas.captureStream(30) // 30 FPS
                canvasStreamRef.current = stream
                console.log('🎥 Stream created:', stream)
                console.log('📊 Stream tracks:', stream.getTracks())

                // Add stream to existing peer connections
                Object.values(peersRef.current).forEach((pc) => {
                    stream.getTracks().forEach((track) => {
                        console.log('📤 Adding track to peer connection:', track.kind)
                        pc.addTrack(track, stream)
                    })
                })

                const video = document.createElement('video')
                video.autoplay = true
                video.muted = true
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
                
                video.onloadedmetadata = () => {
                    console.log('✅ Video metadata loaded')
                    video.play().catch(e => console.error('Video play error:', e))
                }
                
                video.onplay = () => {
                    console.log('▶️ Video started playing')
                }

                document.body.appendChild(video)
                console.log('✅ Canvas capture preview created and added to DOM')

                cleanup = () => {
                    if (video.parentNode) {
                        document.body.removeChild(video)
                    }
                    if (canvas && canvas.parentNode && canvas !== document.querySelector('canvas')) {
                        document.body.removeChild(canvas)
                    }
                    stream.getTracks().forEach(track => track.stop())
                    canvasStreamRef.current = null
                }
            } catch (error) {
                console.error('Error setting up canvas capture:', error)
            }
        }

        // Delay setup to allow A-Frame to initialize
        const timer = setTimeout(() => {
            setupCanvasCapture()
        }, 2000)

        return () => {
            clearTimeout(timer)
            if (cleanup) {
                cleanup()
            }
        }
    }, [])

    // ──────────────────────────────────────────────────────────────────────────
    // 9) Name Change Handler
    const handleRename = (nameInput: string, setNameInput: Dispatch<SetStateAction<string>>) => {
        if (!nameInput.trim() || !myId) return
        const newName = nameInput.trim()

        setPlayers((prev) => ({
            ...prev,
            [myId]: { ...prev[myId]!, name: newName },
        }))

        const nameMsg: ChannelMessage = {
            type: "playerNameChange",
            id: myId,
            name: newName,
        }
        Object.values(dataChannelsRef.current).forEach((dc) => {
            if (dc.readyState === "open") {
                dc.send(JSON.stringify(nameMsg))
            }
        })

        setNameInput("")
    }

    // ──────────────────────────────────────────────────────────────────────────
    // 10) Render
    return (
        <div data-testid="p2p-client-page">
            <UiPanel handleRename={handleRename} players={players} myId={myId} />
            <VrSceneHeadless players={players} myId={myId} />
            
            {/* Testing information panel */}
            <div style={{ 
                position: 'fixed', 
                bottom: '10px', 
                left: '10px', 
                background: 'rgba(0,0,0,0.8)', 
                color: 'white', 
                padding: '10px',
                fontSize: '12px',
                borderRadius: '5px'
            }}>
                <div>P2P Status: {myId ? 'Connected' : 'Connecting'}</div>
                <div>Peers: {Object.keys(peersRef.current).length}</div>
                <div>Players: {Object.keys(players).length}</div>
                <div>My ID: {myId?.substring(0, 8) || 'N/A'}</div>
            </div>
        </div>
    )
}