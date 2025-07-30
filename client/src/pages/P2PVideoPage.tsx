/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState, useRef } from "react"
import io from "socket.io-client"
import type { Players } from "../types"

// Channel message types for communication with P2P clients
type ChannelMessage =
    | { type: "clientHello"; clientType: "p2p-client" | "p2p-viewer" }
    | { type: "fullState"; players: Players }
    | { type: "newPlayer"; player: { id: string; name: string; position: { x: number; y: number; z: number } } }
    | { type: "playerMoved"; id: string; position: { x: number; y: number; z: number } }
    | { type: "playerNameChange"; id: string; name: string }
    | { type: "playerDisconnected"; id: string }

// Signal payload for WebRTC signaling
interface SignalPayload {
    from: string
    to: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    signal: any
}

export default function P2PVideoPage() {
    const [players, setPlayers] = useState<Players>({})
    const [connectionStatus, setConnectionStatus] = useState<string>("Connecting...")
    const [connectedPeers, setConnectedPeers] = useState<string[]>([])
    const [videoStreams, setVideoStreams] = useState<Record<string, MediaStream>>({})
    
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const socketRef = useRef<any>(null)
    const peersRef = useRef<Record<string, RTCPeerConnection>>({})
    const dataChannelsRef = useRef<Record<string, RTCDataChannel>>({})
    // Queue for ICE candidates that arrive before remote description is set
    const iceCandidateQueues = useRef<Record<string, RTCIceCandidateInit[]>>({})
    // Track which peers have sent us player data to avoid duplicates
    const playerSourcesRef = useRef<Record<string, string>>({})

    // Helper function to process queued ICE candidates
    const processQueuedIceCandidates = async (remoteId: string) => {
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
    }

    useEffect(() => {
        // Capture ref values at effect start to avoid stale closure warnings
        const peers = peersRef.current
        
        const start = async () => {
            const sock = io("http://localhost:3001")
            socketRef.current = sock
            
            console.log("🔍 P2P Video page connecting to server...")

            const iceConfig = {
                iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
            }

            const createPeerConnection = (remoteId: string, isInitiator: boolean) => {
                console.log(`🔗 Creating PeerConnection with ${remoteId}, isInitiator: ${isInitiator}`)
                const pc = new RTCPeerConnection(iceConfig)
                peersRef.current[remoteId] = pc
                
                // Initialize ICE candidate queue for this peer
                if (!iceCandidateQueues.current[remoteId]) {
                    iceCandidateQueues.current[remoteId] = []
                }

                // Create data channel for receiving player data
                if (isInitiator) {
                    const dataChannel = pc.createDataChannel("game", { ordered: true })
                    dataChannelsRef.current[remoteId] = dataChannel

                    dataChannel.onopen = () => {
                        console.log("📬 Data channel opened with:", remoteId)
                        
                        // Send clientHello to identify ourselves as a P2P viewer
                        const helloMsg: ChannelMessage = {
                            type: "clientHello",
                            clientType: "p2p-viewer"
                        }
                        if (dataChannel.readyState === "open") {
                            console.log("👋 Sending clientHello to", remoteId, "as p2p-viewer")
                            dataChannel.send(JSON.stringify(helloMsg))
                        }
                        
                        setConnectedPeers(prev => {
                            const newPeers = [...prev.filter(id => id !== remoteId), remoteId]
                            setConnectionStatus(`Connected to ${newPeers.length} peer(s)`)
                            return newPeers
                        })
                    }

                    dataChannel.onclose = () => {
                        console.log("📪 Data channel closed with:", remoteId)
                        setConnectedPeers(prev => {
                            const newPeers = prev.filter(id => id !== remoteId)
                            setConnectionStatus(newPeers.length > 0 ? `Connected to ${newPeers.length} peer(s)` : "Disconnected")
                            return newPeers
                        })
                    }

                    dataChannel.onmessage = (event) => {
                        try {
                            const message: ChannelMessage = JSON.parse(event.data)
                            handleChannelMessage(message, remoteId)
                        } catch (error) {
                            console.error("Error parsing message:", error)
                        }
                    }
                }

                // Handle incoming data channels
                pc.ondatachannel = (event) => {
                    const dataChannel = event.channel
                    dataChannelsRef.current[remoteId] = dataChannel
                    console.log("📨 Received data channel from:", remoteId)

                    dataChannel.onopen = () => {
                        console.log("📬 Incoming data channel opened with:", remoteId)
                        
                        // Send clientHello to identify ourselves as a P2P viewer
                        const helloMsg: ChannelMessage = {
                            type: "clientHello",
                            clientType: "p2p-viewer"
                        }
                        if (dataChannel.readyState === "open") {
                            console.log("👋 Sending clientHello to", remoteId, "as p2p-viewer")
                            dataChannel.send(JSON.stringify(helloMsg))
                        }
                        
                        setConnectedPeers(prev => {
                            const newPeers = [...prev.filter(id => id !== remoteId), remoteId]
                            setConnectionStatus(`Connected to ${newPeers.length} peer(s)`)
                            return newPeers
                        })
                    }

                    dataChannel.onclose = () => {
                        console.log("📪 Incoming data channel closed with:", remoteId)
                        setConnectedPeers(prev => {
                            const newPeers = prev.filter(id => id !== remoteId)
                            setConnectionStatus(newPeers.length > 0 ? `Connected to ${newPeers.length} peer(s)` : "Disconnected")
                            return newPeers
                        })
                    }

                    dataChannel.onmessage = (event) => {
                        try {
                            const message: ChannelMessage = JSON.parse(event.data)
                            handleChannelMessage(message, remoteId)
                        } catch (error) {
                            console.error("Error parsing message:", error)
                        }
                    }
                }

                pc.onicecandidate = (ev) => {
                    if (ev.candidate) {
                        const payload: SignalPayload = {
                            from: sock.id,
                            to: remoteId,
                            signal: { candidate: ev.candidate },
                        }
                        sock.emit("signal", payload)
                    }
                }

                pc.onconnectionstatechange = () => {
                    console.log(`🔌 Connection state with ${remoteId}: ${pc.connectionState}`)
                    
                    if (pc.connectionState === 'connected') {
                        console.log(`✅ P2P connection established with ${remoteId}`)
                        
                        // Start WebRTC stats collection for load testing
                        const startStatsCollection = () => {
                            const statsInterval = setInterval(async () => {
                                try {
                                    const stats = await pc.getStats()
                                    let inboundVideoStats = null
                                    
                                    stats.forEach((report: any) => {
                                        if (report.type === 'inbound-rtp' && report.mediaType === 'video') {
                                            inboundVideoStats = report
                                        }
                                    })
                                    
                                    if (inboundVideoStats) {
                                        // Update global WebRTC stats for load testing
                                        const currentStats = (window as any).webrtcStats || { videoDataBytes: 0, videoFrames: 0 }
                                        ;(window as any).webrtcStats = {
                                            connectionState: pc.connectionState,
                                            videoDataBytes: (currentStats.videoDataBytes || 0) + ((inboundVideoStats as any).bytesReceived || 0),
                                            videoFrames: (currentStats.videoFrames || 0) + ((inboundVideoStats as any).framesReceived || 0),
                                            timestamp: Date.now()
                                        }
                                        
                                        // Update bandwidth metrics
                                        const currentBandwidth = (window as any).bandwidthMetrics || {}
                                        ;(window as any).bandwidthMetrics = {
                                            ...currentBandwidth,
                                            [`peer_${remoteId}`]: {
                                                bitrate: ((inboundVideoStats as any).bytesReceived || 0) * 8, // Convert to bits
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
                    }
                    
                    if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                        console.log(`💥 Connection ${pc.connectionState} with ${remoteId}, cleaning up...`)
                        
                        // Clean up failed/disconnected connection
                        setConnectedPeers(prev => {
                            const newPeers = prev.filter(id => id !== remoteId)
                            setConnectionStatus(newPeers.length > 0 ? `Connected to ${newPeers.length} peer(s)` : "Disconnected")
                            return newPeers
                        })
                        
                        // Remove video stream
                        setVideoStreams(prev => {
                            const newStreams = { ...prev }
                            if (newStreams[remoteId]) {
                                console.log(`🧹 Removing video stream for disconnected peer: ${remoteId}`)
                                delete newStreams[remoteId]
                            }
                            return newStreams
                        })
                        
                        // Remove players from this peer
                        setPlayers(prev => {
                            const newPlayers = { ...prev }
                            Object.keys(playerSourcesRef.current).forEach(playerId => {
                                if (playerSourcesRef.current[playerId] === remoteId) {
                                    console.log(`🧹 Removing player ${playerId} from failed connection ${remoteId}`)
                                    delete newPlayers[playerId]
                                    delete playerSourcesRef.current[playerId]
                                }
                            })
                            return newPlayers
                        })
                        
                        // Clean up connection resources
                        if (peersRef.current[remoteId]) {
                            peersRef.current[remoteId].close()
                            delete peersRef.current[remoteId]
                        }
                        if (dataChannelsRef.current[remoteId]) {
                            delete dataChannelsRef.current[remoteId]
                        }
                        delete iceCandidateQueues.current[remoteId]
                    }
                }

                // Handle incoming video streams
                pc.ontrack = (event) => {
                    console.log('📺 Received video track from:', remoteId)
                    const [stream] = event.streams
                    if (stream) {
                        const videoTracks = stream.getVideoTracks()
                        const totalStreams = Object.keys(videoStreams).length
                        console.log(`📹 Stream details: ${videoTracks.length} video tracks, total streams will be: ${totalStreams + 1}`)
                        
                        if (totalStreams >= 3) {
                            console.log(`⚠️ WARNING: Receiving 4+ video streams, this might cause issues`)
                            console.log(`📊 Current streams:`, Object.keys(videoStreams))
                        }
                        
                        setVideoStreams(prev => ({
                            ...prev,
                            [remoteId]: stream
                        }))
                        console.log('✅ Video stream added for peer:', remoteId)
                    }
                }

                return pc
            }

            const handleChannelMessage = (message: ChannelMessage, fromPeer: string) => {
                if (message.type !== "playerMoved") {
                    console.log("📨 Received message:", message.type, "from peer:", fromPeer)
                }
                
                switch (message.type) {
                    case "clientHello":
                        console.log("👋 Received clientHello from", fromPeer, "type:", message.clientType)
                        // P2P-Video doesn't need to do anything special with clientHello
                        break
                    case "fullState":
                        console.log("🔄 Received fullState from peer:", fromPeer, "with players:", Object.keys(message.players))
                        // Replace all players from this peer, but keep players from other peers
                        setPlayers(prev => {
                            const newPlayers = { ...prev }
                            
                            // Remove players that came from this peer previously
                            Object.keys(playerSourcesRef.current).forEach(playerId => {
                                if (playerSourcesRef.current[playerId] === fromPeer) {
                                    delete newPlayers[playerId]
                                    delete playerSourcesRef.current[playerId]
                                }
                            })
                            
                            // Add new players from this peer
                            Object.values(message.players).forEach(player => {
                                if (player && player.id) {
                                    newPlayers[player.id] = player
                                    playerSourcesRef.current[player.id] = fromPeer
                                }
                            })
                            
                            return newPlayers
                        })
                        break
                    case "newPlayer":
                        console.log("👤 New player:", message.player.name, "from peer:", fromPeer)
                        setPlayers(prev => {
                            // Validate player data
                            if (!message.player || !message.player.id) {
                                console.warn("⚠️ Received invalid player data:", message.player)
                                return prev
                            }
                            
                            // Check if this player already exists from a different peer
                            const existingSource = playerSourcesRef.current[message.player.id]
                            if (existingSource && existingSource !== fromPeer) {
                                console.log(`⚠️ Player ${message.player.id} already exists from peer ${existingSource}, ignoring duplicate from ${fromPeer}`)
                                return prev
                            }
                            
                            playerSourcesRef.current[message.player.id] = fromPeer
                            return {
                                ...prev,
                                [message.player.id]: message.player
                            }
                        })
                        break
                    case "playerMoved":
                        setPlayers(prev => ({
                            ...prev,
                            [message.id]: prev[message.id] ? {
                                ...prev[message.id],
                                position: message.position
                            } : prev[message.id]
                        }))
                        break
                    case "playerNameChange":
                        setPlayers(prev => ({
                            ...prev,
                            [message.id]: prev[message.id] ? {
                                ...prev[message.id],
                                name: message.name
                            } : prev[message.id]
                        }))
                        break
                    case "playerDisconnected":
                        console.log("👋 Player disconnected:", message.id, "from peer:", fromPeer)
                        setPlayers(prev => {
                            const newPlayers = { ...prev }
                            delete newPlayers[message.id]
                            delete playerSourcesRef.current[message.id]
                            return newPlayers
                        })
                        break
                }
            }

            sock.on("connect", () => {
                console.log("📡 Connected to signaling server, ID:", sock.id)
                setConnectionStatus("Connected - Waiting for peers...")
            })

            sock.on("existingPeers", (peerIds: string[]) => {
                console.log("👥 Existing peers:", peerIds)
                peerIds.forEach((existingId) => {
                    if (sock.id && existingId !== sock.id) {
                        const shouldInitiate = sock.id < existingId
                        const pc = createPeerConnection(existingId, shouldInitiate)
                        
                        if (shouldInitiate) {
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
                                .catch((err) => console.error("createOffer error", err))
                        }
                    }
                })
            })

            sock.on("peer-joined", (newPeerId: string) => {
                console.log("➕ New peer joined:", newPeerId)
                if (sock.id && newPeerId !== sock.id) {
                    const shouldInitiate = sock.id < newPeerId
                    const pc = createPeerConnection(newPeerId, shouldInitiate)

                    if (shouldInitiate) {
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
                            .catch((err) => console.error("createOffer error", err))
                    }
                }
            })

            sock.on("signal", async (payload: SignalPayload) => {
                const { from: remoteId, signal } = payload
                if (!sock.id || remoteId === sock.id) return

                let pc = peersRef.current[remoteId]
                if (!pc) {
                    const shouldInitiate = sock.id < remoteId
                    pc = createPeerConnection(remoteId, shouldInitiate)
                }

                try {
                    if (signal.sdp) {
                        const desc = new RTCSessionDescription(signal.sdp)
                        console.log(`📨 Received ${desc.type} from ${remoteId}`)

                        if (desc.type === "offer") {
                            console.log(`📥 Received offer from ${remoteId}, current state: ${pc.signalingState}`)
                            
                            // Handle offer more gracefully
                            if (pc.signalingState === "stable") {
                                // Check if this is a renegotiation offer (we already have a remote description)
                                const isRenegotiation = pc.remoteDescription !== null
                                if (isRenegotiation) {
                                    console.log(`🔄 Handling renegotiation offer from ${remoteId}`)
                                }
                                
                                await pc.setRemoteDescription(desc)
                                const answer = await pc.createAnswer()
                                await pc.setLocalDescription(answer)

                                const payload2: SignalPayload = {
                                    from: sock.id,
                                    to: remoteId,
                                    signal: { sdp: pc.localDescription },
                                }
                                sock.emit("signal", payload2)
                                console.log(`📤 Sent ${isRenegotiation ? 'renegotiation ' : ''}answer to ${remoteId}`)
                                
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

            sock.on("peer-left", (peerId: string) => {
                console.log("➖ Peer left:", peerId)
                const pc = peersRef.current[peerId]
                if (pc) {
                    pc.close()
                    delete peersRef.current[peerId]
                    delete dataChannelsRef.current[peerId]
                }
                
                // Clear ICE candidate queue
                delete iceCandidateQueues.current[peerId]
                
                setConnectedPeers(prev => {
                    const newPeers = prev.filter(id => id !== peerId)
                    setConnectionStatus(newPeers.length > 0 ? `Connected to ${newPeers.length} peer(s)` : "Disconnected")
                    return newPeers
                })
                
                // Remove video stream
                setVideoStreams(prev => {
                    const newStreams = { ...prev }
                    if (newStreams[peerId]) {
                        console.log(`🧹 Removing video stream for peer that left: ${peerId}`)
                        delete newStreams[peerId]
                    }
                    return newStreams
                })
                
                // Remove players that came from this peer
                setPlayers(prev => {
                    const newPlayers = { ...prev }
                    Object.keys(playerSourcesRef.current).forEach(playerId => {
                        if (playerSourcesRef.current[playerId] === peerId) {
                            console.log(`🧹 Removing player ${playerId} from disconnected peer ${peerId}`)
                            delete newPlayers[playerId]
                            delete playerSourcesRef.current[playerId]
                        }
                    })
                    return newPlayers
                })
            })
        }

        start()

        return () => {
            const sock = socketRef.current
            if (sock) {
                sock.disconnect()
                console.log("Disconnected from signaling server")
            }
            
            // Use captured peers value to avoid stale closure warning
            Object.values(peers).forEach((pc) => pc.close())
            
            setConnectionStatus("Disconnected")
            setPlayers({})
            setConnectedPeers([])
            setVideoStreams({})
        }
    }, [])

    return (
        <div style={{ padding: '20px', fontFamily: 'Arial, sans-serif' }}>
            <div data-testid="vr-scene" style={{ display: 'none' }}>VR Scene Loaded</div>
            <h1>P2P Video - Player List</h1>
            
            {/* Connection Status */}
            <div 
                data-testid="connection-status"
                style={{ 
                    marginBottom: '20px', 
                    padding: '15px', 
                    backgroundColor: '#f0f0f0', 
                    borderRadius: '8px',
                    border: '1px solid #ddd'
                }}
            >
                <h3>Connection Status</h3>
                <p><strong>Status:</strong> {connectionStatus}</p>
                <p><strong>Connected Peers:</strong> {connectedPeers.length}</p>
                <p><strong>Total Players:</strong> {Object.values(players).filter(player => player).length}</p>
            </div>

            {/* Players List */}
            <div style={{ marginBottom: '20px' }}>
                <h3>Players in VR World</h3>
                {Object.values(players).filter(player => player).length === 0 ? (
                    <p style={{ color: '#666', fontStyle: 'italic' }}>
                        No players found. Make sure P2P clients are running and connected.
                    </p>
                ) : (
                    <div style={{ display: 'grid', gap: '10px' }}>
                        {Object.values(players).filter(player => player).map((player) => (
                            <div 
                                key={player.id}
                                style={{
                                    padding: '15px',
                                    backgroundColor: '#fff',
                                    border: '2px solid #e0e0e0',
                                    borderRadius: '8px',
                                    boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                                }}
                            >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div>
                                        <h4 style={{ margin: '0 0 5px 0', color: '#333' }}>
                                            {player?.name || 'Unknown Player'}
                                        </h4>
                                        <p style={{ margin: '0', color: '#666', fontSize: '0.9em' }}>
                                            ID: {player?.id || 'Unknown ID'}
                                        </p>
                                    </div>
                                    <div style={{ textAlign: 'right', fontSize: '0.8em', color: '#888' }}>
                                        <div>Position:</div>
                                        <div>
                                            X: {player?.position?.x?.toFixed(2) || '0.00'}<br/>
                                            Y: {player?.position?.y?.toFixed(2) || '0.00'}<br/>
                                            Z: {player?.position?.z?.toFixed(2) || '0.00'}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Video Streams */}
            <div style={{ marginBottom: '20px' }}>
                <h3>Live VR Streams</h3>
                {Object.keys(videoStreams).length === 0 ? (
                    <p style={{ color: '#666', fontStyle: 'italic' }}>
                        No video streams available. Streams will appear when P2P clients start sharing their VR view.
                    </p>
                ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '15px' }}>
                        {Object.entries(videoStreams).map(([peerId, stream]) => {
                            const player = Object.values(players).filter(p => p).find(p => p.id === peerId)
                            return (
                                <div 
                                    key={peerId}
                                    style={{
                                        padding: '15px',
                                        backgroundColor: '#fff',
                                        border: '2px solid #e0e0e0',
                                        borderRadius: '8px',
                                        boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                                    }}
                                >
                                    <h4 style={{ margin: '0 0 10px 0', color: '#333' }}>
                                        {player?.name || `Player ${peerId.substring(0, 8)}`}
                                    </h4>
                                    <video
                                        autoPlay
                                        muted
                                        playsInline
                                        ref={(video) => {
                                            if (video && video.srcObject !== stream) {
                                                video.srcObject = stream
                                            }
                                        }}
                                        style={{
                                            width: '100%',
                                            height: 'auto',
                                            backgroundColor: '#000',
                                            borderRadius: '4px'
                                        }}
                                        onLoadedMetadata={(e) => {
                                            const video = e.target as HTMLVideoElement
                                            video.play().catch(console.error)
                                        }}
                                    />
                                    <p style={{ margin: '5px 0 0 0', fontSize: '0.8em', color: '#666' }}>
                                        Peer ID: {peerId.substring(0, 8)}...
                                    </p>
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>

            {/* Debug Info */}
            <div style={{ 
                marginTop: '30px',
                padding: '15px',
                backgroundColor: '#f9f9f9',
                borderRadius: '8px',
                border: '1px solid #e0e0e0'
            }}>
                <h4>Debug Information</h4>
                <p><strong>Active Peer Connections:</strong> {Object.keys(peersRef.current).length}</p>
                <p><strong>Active Data Channels:</strong> {Object.keys(dataChannelsRef.current).length}</p>
                <p><strong>Active Video Streams:</strong> {Object.keys(videoStreams).length}</p>
                <div style={{ fontSize: '0.8em', color: '#666', marginTop: '10px' }}>
                    <strong>Connected Peer IDs:</strong> {connectedPeers.join(', ') || 'None'}
                </div>
                <div style={{ fontSize: '0.8em', color: '#666', marginTop: '5px' }}>
                    <strong>Video Stream Peer IDs:</strong> {Object.keys(videoStreams).map(id => id.substring(0, 8)).join(', ') || 'None'}
                </div>
            </div>
        </div>
    )
}