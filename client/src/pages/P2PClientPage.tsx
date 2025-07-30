import { useEffect, useState, useRef, useMemo, useCallback, type Dispatch, type SetStateAction } from "react"
import io from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

// A) Interface für A-Frame-Kamera
interface CameraElement {
    getAttribute: <T extends { x: number; y: number; z: number }>(name: string) => T | null
}

// B) Channel-Nachrichten-Typen
type ChannelMessage =
    | { type: "clientHello"; clientType: "p2p-client" | "p2p-viewer" }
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

export default function P2PClientPage() {
    const [myId, setMyId] = useState<string | null>(null)
    const [players, setPlayers] = useState<Players>({})

    // Refs für alle PeerConnections und DataChannels
    const peersRef = useRef<Record<string, RTCPeerConnection>>({})
    const dataChannelsRef = useRef<Record<string, RTCDataChannel>>({})
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const socketRef = useRef<any>(null)
    // Queue for ICE candidates that arrive before remote description is set
    const iceCandidateQueues = useRef<Record<string, RTCIceCandidateInit[]>>({})
    // Ref to track current player ID for cleanup
    const myIdRef = useRef<string | null>(null)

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
    // 2.5) Hilfsfunktion: Verarbeite wartende ICE Candidates
    const processQueuedIceCandidates = useCallback(async (remoteId: string) => {
        const pc = peersRef.current[remoteId]
        const queue = iceCandidateQueues.current[remoteId]
        
        if (!pc || !queue || queue.length === 0) return
        
        console.log(`🧊 Processing ${queue.length} queued ICE candidates for ${remoteId}`)
        
        for (const candidate of queue) {
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate))
                console.log(`✅ Added queued ICE candidate for ${remoteId}`)
            } catch (err) {
                console.error("Error adding queued ICE candidate:", err)
            }
        }
        
        // Clear the queue
        iceCandidateQueues.current[remoteId] = []
    }, [])

    // ──────────────────────────────────────────────────────────────────────────
    // Track which peers have sent us player data (these are clients, not viewers)
    const clientPeersRef = useRef<Set<string>>(new Set())
    
    // Track which peers have sent clientHello (only process messages from authenticated peers)
    const authenticatedPeersRef = useRef<Set<string>>(new Set())
    
    // Track which peers are viewers (should receive video)
    const viewerPeersRef = useRef<Set<string>>(new Set())
    
    // Track viewers that are waiting for canvas to be ready
    const pendingViewersRef = useRef<Set<string>>(new Set())
    
    
    // Helper function to add video tracks to viewer peer connections
    const addVideoTracksToViewer = useCallback((peerId: string) => {
        const pc = peersRef.current[peerId]
        if (!pc) {
            console.log(`⚠️ No peer connection found for ${peerId}`)
            return
        }
        
        if (!canvasStreamRef.current) {
            console.log(`⚠️ No canvas stream available yet for ${peerId}, will add when canvas is ready`)
            return
        }
        
        console.log(`📤 Adding video tracks to viewer peer: ${peerId}`)
        
        // Check if we already have video senders for this peer
        const senders = pc.getSenders()
        const hasVideoSender = senders.some(sender => 
            sender.track && sender.track.kind === 'video'
        )
        
        if (!hasVideoSender) {
            canvasStreamRef.current.getTracks().forEach((track) => {
                console.log(`📹 Adding ${track.kind} track to viewer connection: ${peerId}`)
                pc.addTrack(track, canvasStreamRef.current!)
            })
            
            // Trigger renegotiation if the connection is already established
            if (pc.connectionState === 'connected') {
                console.log(`🔄 Triggering renegotiation for ${peerId} after adding video tracks`)
                pc.createOffer()
                    .then(offer => pc.setLocalDescription(offer))
                    .then(() => {
                        if (pc.localDescription && socketRef.current) {
                            const payload = {
                                from: socketRef.current.id,
                                to: peerId,
                                signal: { sdp: pc.localDescription }
                            }
                            socketRef.current.emit("signal", payload)
                        }
                    })
                    .catch(err => console.error('Error during renegotiation:', err))
            }
        } else {
            console.log(`✅ Video tracks already present for viewer: ${peerId}`)
        }
    }, [])
    
    // Helper function to remove video tracks from client peer connections
    const removeVideoTracksFromClient = useCallback((peerId: string) => {
        const pc = peersRef.current[peerId]
        if (!pc || !canvasStreamRef.current) return
        
        console.log(`🚫 Removing video tracks from client peer: ${peerId}`)
        
        // Get all senders that are sending our canvas stream tracks
        const senders = pc.getSenders()
        const canvasTracks = canvasStreamRef.current.getTracks()
        
        senders.forEach(sender => {
            if (sender.track && canvasTracks.includes(sender.track)) {
                console.log(`🗑️ Removing ${sender.track.kind} track from client connection`)
                pc.removeTrack(sender)
            }
        })
    }, [])

    // 3) DataChannel-Initialisierung
    const setupDataChannel = useCallback((dc: RTCDataChannel, peerId: string) => {
        dc.onopen = () => {
            console.log("📬 DataChannel open zu Peer", peerId)

            // Send clientHello to identify ourselves as a P2P client
            const helloMsg: ChannelMessage = {
                type: "clientHello",
                clientType: "p2p-client"
            }
            if (dc.readyState === "open") {
                console.log("👋 Sending clientHello to", peerId)
                dc.send(JSON.stringify(helloMsg))
            }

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
                if (msg.type !== "playerMoved") {
                    console.log("📨 Received message:", msg.type, "from peer:", peerId)
                }

                switch (msg.type) {
                    case "clientHello":
                        console.log("👋 Received clientHello from", peerId, "type:", msg.clientType)
                        authenticatedPeersRef.current.add(peerId)
                        
                        if (msg.clientType === "p2p-client") {
                            // This peer is another P2P client, remove video tracks
                            clientPeersRef.current.add(peerId)
                            console.log("🚫 Peer identified as P2P client, removing video tracks")
                            removeVideoTracksFromClient(peerId)
                        } else if (msg.clientType === "p2p-viewer") {
                            // This peer is a viewer, ensure they have video tracks
                            console.log(`👀 Identified ${peerId} as p2p-viewer`)
                            viewerPeersRef.current.add(peerId)
                            
                            // Actively add video tracks if canvas is ready
                            if (canvasStreamRef.current) {
                                const pc = peersRef.current[peerId]
                                if (pc) {
                                    // Check if we already have video senders for this peer
                                    const senders = pc.getSenders()
                                    const hasVideoSender = senders.some(sender => 
                                        sender.track && sender.track.kind === 'video'
                                    )
                                    
                                    if (!hasVideoSender) {
                                        console.log(`📹 Adding video tracks to viewer ${peerId} after identification`)
                                        canvasStreamRef.current.getTracks().forEach((track) => {
                                            pc.addTrack(track, canvasStreamRef.current!)
                                        })
                                        
                                        // Trigger renegotiation if the connection is already established
                                        if (pc.connectionState === 'connected' && pc.signalingState === 'stable') {
                                            console.log(`🔄 Triggering renegotiation for viewer ${peerId}`)
                                            pc.createOffer({ iceRestart: false })
                                                .then(offer => pc.setLocalDescription(offer))
                                                .then(() => {
                                                    if (pc.localDescription && socketRef.current) {
                                                        const payload = {
                                                            from: socketRef.current.id,
                                                            to: peerId,
                                                            signal: { sdp: pc.localDescription }
                                                        }
                                                        socketRef.current.emit("signal", payload)
                                                        console.log(`📤 Sent renegotiation offer to viewer ${peerId}`)
                                                    }
                                                })
                                                .catch(err => console.error('Error during viewer renegotiation:', err))
                                        }
                                    } else {
                                        console.log(`✅ Viewer ${peerId} already has video tracks`)
                                    }
                                } else {
                                    console.log(`⚠️ No peer connection found for viewer ${peerId}`)
                                }
                            } else {
                                console.log(`⚠️ Canvas stream not ready yet for viewer ${peerId}`)
                                pendingViewersRef.current.add(peerId)
                            }
                        }
                        break
                    case "fullState":
                        console.log("🔄 Updating fullState with players:", Object.keys(msg.players))
                        if (!authenticatedPeersRef.current.has(peerId)) {
                            console.log("⚠️ Ignoring fullState from unauthenticated peer:", peerId)
                            break
                        }
                        setPlayers((prev) => {
                            const merged: Players = { ...prev }
                            Object.values(msg.players).forEach((p) => {
                                // Nur andere Spieler hinzufügen, nicht uns selbst überschreiben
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
                        if (!authenticatedPeersRef.current.has(peerId)) {
                            console.log("⚠️ Ignoring newPlayer from unauthenticated peer:", peerId)
                            break
                        }
                        setPlayers((prev) => {
                            if (prev[msg.player.id]) {
                                console.log("⚠️ Player already exists:", msg.player.id)
                                return prev
                            }
                            return {
                                ...prev,
                                [msg.player.id]: msg.player,
                            }
                        })
                        break
                    case "playerMoved":
                        if (!authenticatedPeersRef.current.has(peerId)) {
                            break
                        }
                        setPlayers((prev) => {
                            if (!prev[msg.id]) {
                                // Unbekannter Spieler - erstelle einen Standard-Spieler
                                console.log("❓ Unknown player moved, creating:", msg.id)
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
                        if (!authenticatedPeersRef.current.has(peerId)) {
                            console.log("⚠️ Ignoring playerNameChange from unauthenticated peer:", peerId)
                            break
                        }
                        setPlayers((prev) => {
                            if (!prev[msg.id]) {
                                console.log("❓ Unknown player name change, creating:", msg.id)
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
                        if (!authenticatedPeersRef.current.has(peerId)) {
                            console.log("⚠️ Ignoring playerDisconnected from unauthenticated peer:", peerId)
                            break
                        }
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
        }
    }, [removeVideoTracksFromClient])

    // ──────────────────────────────────────────────────────────────────────────
    // 4) PeerConnection erstellen
    const createPeerConnection = useCallback(
        (remoteId: string, isInitiator: boolean) => {
            console.log(`🔗 Creating PeerConnection with ${remoteId}, isInitiator: ${isInitiator}`)

            const pc = new RTCPeerConnection(iceConfig)
            peersRef.current[remoteId] = pc
            
            // Initialize ICE candidate queue for this peer
            if (!iceCandidateQueues.current[remoteId]) {
                iceCandidateQueues.current[remoteId] = []
            }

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
                
                if (pc.connectionState === 'failed') {
                    console.error(`❌ Connection failed with ${remoteId}`)
                } else if (pc.connectionState === 'disconnected') {
                    console.warn(`⚠️ Connection disconnected with ${remoteId}`)
                } else if (pc.connectionState === 'connected') {
                    console.log(`✅ Connection established with ${remoteId}`)
                    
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
                                
                                if (outboundVideoStats) {
                                    // Update global WebRTC stats for load testing
                                    const currentStats = (window as any).webrtcStats || { videoDataBytes: 0, videoFrames: 0 }
                                    ;(window as any).webrtcStats = {
                                        connectionState: pc.connectionState,
                                        videoDataBytes: (currentStats.videoDataBytes || 0) + ((outboundVideoStats as any).bytesSent || 0),
                                        videoFrames: (currentStats.videoFrames || 0) + ((outboundVideoStats as any).framesSent || 0),
                                        timestamp: Date.now()
                                    }
                                    
                                    // Update bandwidth metrics
                                    const currentBandwidth = (window as any).bandwidthMetrics || {}
                                    ;(window as any).bandwidthMetrics = {
                                        ...currentBandwidth,
                                        [`peer_${remoteId}`]: {
                                            bitrate: ((outboundVideoStats as any).bytesSent || 0) * 8, // Convert to bits
                                            timestamp: Date.now()
                                        }
                                    }
                                }
                                
                            } catch (error) {
                                console.warn("📊 Error collecting P2P WebRTC stats:", error)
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
                    
                    // Log current senders for debugging
                    const senders = pc.getSenders()
                    const videoSenders = senders.filter(s => s.track && s.track.kind === 'video')
                    const totalConnections = Object.keys(peersRef.current).length
                    console.log(`📊 ${remoteId} has ${videoSenders.length} video senders, ${senders.length} total senders`)
                    console.log(`🌐 Total active peer connections: ${totalConnections}`)
                    
                    // Additional debugging for 4+ connections
                    if (totalConnections >= 4) {
                        console.log(`⚠️ WARNING: 4+ connections detected, checking all peer states:`)
                        Object.entries(peersRef.current).forEach(([id, peer]) => {
                            const peerSenders = peer.getSenders()
                            const peerVideoSenders = peerSenders.filter(s => s.track && s.track.kind === 'video')
                            console.log(`  - ${id.substring(0, 8)}: ${peer.connectionState}, ${peerVideoSenders.length} video tracks`)
                        })
                    }
                }
            }

            // Don't add video tracks initially - wait for peer identification
            if (canvasStreamRef.current) {
                console.log(`🔗 Created peer connection with ${remoteId}, canvas ready but waiting for peer identification`)
            } else {
                console.log(`🔗 Created peer connection with ${remoteId}, no canvas stream available yet`)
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
        [iceConfig, setupDataChannel]
    )

    // ──────────────────────────────────────────────────────────────────────────
    // 5) Signalisierungs-UseEffect
    useEffect(() => {
        const sock = io("http://localhost:3001")
        socketRef.current = sock

        // 5.1) On Connect
        sock.on("connect", () => {
            const selfId = sock.id
            setMyId(selfId)
            myIdRef.current = selfId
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
        })

        // 5.2) Existing Peers
        sock.on("existingPeers", (peerIds: string[]) => {
            console.log("👥 Existing peers:", peerIds)
            peerIds.forEach((existingId) => {
                if (!sock.id || existingId === sock.id) return

                const isInitiator = shouldInitiate(sock.id, existingId)
                const pc = createPeerConnection(existingId, isInitiator)

                if (isInitiator) {
                    // Nur der Initiator erstellt ein Offer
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

        // 5.3) New Peer Joined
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

        // 5.4) Signal Handler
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
                        console.log(`📥 Received offer from ${remoteId}, current state: ${pc.signalingState}`)
                        
                        // Handle offer more gracefully
                        if (pc.signalingState === "stable" && !pc.remoteDescription) {
                            // Normal case - we're ready to receive an offer
                            await pc.setRemoteDescription(desc)
                            const answer = await pc.createAnswer()
                            await pc.setLocalDescription(answer)

                            const payload2: SignalPayload = {
                                from: sock.id,
                                to: remoteId,
                                signal: { sdp: pc.localDescription },
                            }
                            sock.emit("signal", payload2)
                            console.log(`📤 Sent answer to ${remoteId}`)
                            
                            // Process any queued ICE candidates
                            await processQueuedIceCandidates(remoteId)
                            
                        } else if (pc.signalingState === "have-local-offer") {
                            // Glare condition - both peers sent offers simultaneously
                            console.log(`⚡ Glare condition with ${remoteId}, resolving...`)
                            
                            // Lower ID wins, higher ID restarts
                            if (sock.id > remoteId) {
                                console.log(`🔄 Restarting connection (we have higher ID)`)
                                pc.close()
                                delete peersRef.current[remoteId]
                                iceCandidateQueues.current[remoteId] = []
                                
                                // Create new connection as non-initiator
                                pc = createPeerConnection(remoteId, false)
                                await pc.setRemoteDescription(desc)
                                const answer = await pc.createAnswer()
                                await pc.setLocalDescription(answer)

                                const payload2: SignalPayload = {
                                    from: sock.id,
                                    to: remoteId,
                                    signal: { sdp: pc.localDescription },
                                }
                                sock.emit("signal", payload2)
                            } else {
                                console.log(`⏳ Ignoring offer (we have lower ID, remote peer should restart)`)
                            }
                        } else {
                            console.log(`⚠️ Ignoring offer - unexpected state: ${pc.signalingState}`)
                        }
                        
                    } else if (desc.type === "answer") {
                        console.log(`📥 Received answer from ${remoteId}, current state: ${pc.signalingState}`)
                        
                        if (pc.signalingState === "have-local-offer") {
                            await pc.setRemoteDescription(desc)
                            console.log(`✅ Connection established with ${remoteId}`)
                            
                            // Process any queued ICE candidates
                            await processQueuedIceCandidates(remoteId)
                        } else {
                            console.log(`⚠️ Ignoring answer - not waiting for one. State: ${pc.signalingState}`)
                        }
                    }
                }

                if (signal.candidate) {
                    // Queue ICE candidates if we don't have remote description yet
                    if (pc.remoteDescription) {
                        try {
                            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate))
                            console.log(`🧊 Added ICE candidate from ${remoteId}`)
                        } catch (err) {
                            console.error("Error adding ICE candidate:", err)
                        }
                    } else {
                        console.log(`📦 Queuing ICE candidate from ${remoteId} - no remote description yet`)
                        if (!iceCandidateQueues.current[remoteId]) {
                            iceCandidateQueues.current[remoteId] = []
                        }
                        iceCandidateQueues.current[remoteId].push(signal.candidate)
                    }
                }
            } catch (err) {
                console.error(`❌ Signal handling error with ${remoteId}:`, err, "- State:", pc.signalingState)
            }
        })

        // 5.5) Peer Left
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

            // Clear ICE candidate queue and peer tracking
            delete iceCandidateQueues.current[leftId]
            clientPeersRef.current.delete(leftId)
            authenticatedPeersRef.current.delete(leftId)
            viewerPeersRef.current.delete(leftId)
            pendingViewersRef.current.delete(leftId)

            setPlayers((prev) => {
                const copy = { ...prev }
                delete copy[leftId]
                return copy
            })
        })

        // Add beforeunload listener to handle page refresh/close
        const handleBeforeUnload = () => {
            if (myIdRef.current) {
                const disconnectMsg: ChannelMessage = {
                    type: "playerDisconnected",
                    id: myIdRef.current
                }
                Object.values(dataChannelsRef.current).forEach((dc) => {
                    if (dc.readyState === "open") {
                        try {
                            dc.send(JSON.stringify(disconnectMsg))
                        } catch {
                            /* ignore */
                        }
                    }
                })
            }
        }
        
        window.addEventListener('beforeunload', handleBeforeUnload)

        return () => {
            // Remove beforeunload listener
            window.removeEventListener('beforeunload', handleBeforeUnload)
            
            // Send disconnect message to all connected peers before cleanup
            handleBeforeUnload()
            
            sock.disconnect()
            // eslint-disable-next-line react-hooks/exhaustive-deps
            Object.values(dataChannelsRef.current).forEach((dc) => {
                try {
                    dc.close()
                } catch {
                    /* ignore */
                }
            })
            // eslint-disable-next-line react-hooks/exhaustive-deps
            Object.values(peersRef.current).forEach((pc) => {
                try {
                    pc.close()
                } catch {
                    /* ignore */
                }
            })
        }
    }, [shouldInitiate, createPeerConnection, processQueuedIceCandidates])

    // ──────────────────────────────────────────────────────────────────────────
    // 6) Position Broadcasting
    useEffect(() => {
        const interval = setInterval(() => {
            if (!myId) return
            const cameraEl = document.querySelector("#camera")
            if (!cameraEl) return
            const aframeEl = cameraEl as unknown as CameraElement
            const pos = aframeEl.getAttribute("position")
            if (!pos) return

            setPlayers((prev) => ({
                ...prev,
                [myId]: { ...prev[myId], position: pos },
            }))

            const movementMsg: ChannelMessage = {
                type: "playerMoved",
                id: myId,
                position: pos,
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
    // 7) Debug Logging
    // useEffect(() => {
    //     console.log(
    //         "🎮 Players state updated:",
    //         Object.keys(players).map((id) => `${players[id]?.name} (${id.substring(0, 4)})`)
    //     )
    // }, [players])

    // ──────────────────────────────────────────────────────────────────────────
    // 8) Canvas Capture Setup
    const canvasStreamRef = useRef<MediaStream | null>(null)
    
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
                
                // Apply resolution constraints to the video track
                const videoTrack = stream.getVideoTracks()[0]
                if (videoTrack) {
                    videoTrack.applyConstraints({
                        width: { max: 640 },
                        height: { max: 480 },
                        frameRate: { max: 30 }
                    }).then(() => {
                        console.log('✅ Applied video constraints: max 640x480 @ 30fps')
                    }).catch(err => {
                        console.warn('⚠️ Could not apply video constraints:', err)
                    })
                }

                // Add stream to ALL existing peer connections (will be removed from clients later)
                const connectionCount = Object.keys(peersRef.current).length
                console.log(`📺 Canvas stream ready, adding to ${connectionCount} existing connections`)
                
                // Check canvas stream health
                const tracks = stream.getTracks()
                const canvasVideoTrack = tracks.find(t => t.kind === 'video')
                if (canvasVideoTrack) {
                    console.log(`📹 Canvas video track state: ${canvasVideoTrack.readyState}, enabled: ${canvasVideoTrack.enabled}`)
                    if (connectionCount >= 4) {
                        console.log(`⚠️ WARNING: Adding canvas stream to ${connectionCount} connections (4+ detected)`)
                    }
                }
                
                // Process pending viewers first
                if (pendingViewersRef.current.size > 0) {
                    console.log(`🎥 Processing ${pendingViewersRef.current.size} pending viewers`)
                    pendingViewersRef.current.forEach(viewerId => {
                        const pc = peersRef.current[viewerId]
                        if (pc) {
                            console.log(`📹 Adding video tracks to pending viewer ${viewerId}`)
                            stream.getTracks().forEach((track) => {
                                pc.addTrack(track, stream)
                            })
                            
                            if (pc.connectionState === 'connected') {
                                console.log(`🔄 Triggering renegotiation for pending viewer ${viewerId}`)
                                pc.createOffer()
                                    .then(offer => pc.setLocalDescription(offer))
                                    .then(() => {
                                        if (pc.localDescription && socketRef.current) {
                                            const payload = {
                                                from: socketRef.current.id,
                                                to: viewerId,
                                                signal: { sdp: pc.localDescription }
                                            }
                                            socketRef.current.emit("signal", payload)
                                        }
                                    })
                                    .catch(err => console.error(`Renegotiation error for pending viewer ${viewerId}:`, err))
                            }
                        }
                    })
                    pendingViewersRef.current.clear()
                }
                
                // Add tracks to connections that haven't been identified yet
                Object.entries(peersRef.current).forEach(([peerId, pc]) => {
                    // Skip if already identified as a client (not a viewer)
                    if (clientPeersRef.current.has(peerId)) {
                        console.log(`⏭️ Skipping ${peerId} - already identified as client`)
                        return
                    }
                    
                    // Check if this connection already has video tracks
                    const senders = pc.getSenders()
                    const hasVideoSender = senders.some(sender => 
                        sender.track && sender.track.kind === 'video'
                    )
                    
                    if (!hasVideoSender) {
                        // Only add tracks to identified viewers
                        const isViewer = viewerPeersRef.current.has(peerId)
                        
                        if (isViewer) {
                            console.log(`📹 Adding video tracks to identified viewer ${peerId}`)
                        } else {
                            // Don't add tracks to unidentified connections anymore
                            console.log(`⏭️ Skipping unidentified connection ${peerId} - waiting for clientHello`)
                            return
                        }
                        
                        stream.getTracks().forEach((track) => {
                            pc.addTrack(track, stream)
                        })
                        
                        // If connection is already established, we need to renegotiate
                        if (pc.connectionState === 'connected') {
                            console.log(`🔄 Triggering renegotiation for ${peerId} after adding tracks`)
                            pc.createOffer()
                                .then(offer => pc.setLocalDescription(offer))
                                .then(() => {
                                    if (pc.localDescription && socketRef.current) {
                                        const payload = {
                                            from: socketRef.current.id,
                                            to: peerId,
                                            signal: { sdp: pc.localDescription }
                                        }
                                        socketRef.current.emit("signal", payload)
                                        console.log(`📤 Sent renegotiation offer to ${peerId}`)
                                    }
                                })
                                .catch(err => console.error(`Renegotiation error for ${peerId}:`, err))
                        }
                    } else {
                        console.log(`✅ Connection ${peerId} already has video tracks`)
                    }
                })

                console.log('✅ Canvas capture setup complete')

                cleanup = () => {
                    stream.getTracks().forEach(track => track.stop())
                    canvasStreamRef.current = null
                }
            } catch (error) {
                console.error('Error setting up canvas capture:', error)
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

        // Start observing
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

        return () => {
            observer.disconnect()
            if (cleanup) {
                cleanup()
            }
        }
    }, [addVideoTracksToViewer])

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
        <>
            <UiPanel handleRename={handleRename} players={players} myId={myId} />
            <VrScene players={players} myId={myId} />
        </>
    )
}
