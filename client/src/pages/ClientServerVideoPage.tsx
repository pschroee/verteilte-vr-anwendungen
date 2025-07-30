import { useEffect, useState, useRef } from "react"
import io from "socket.io-client"
import type { Players } from "../types"

// Channel message types for communication with P2P clients
type ChannelMessage =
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

export default function ClientServerVideoPage() {
    const [players, setPlayers] = useState<Players>({})
    const [connectionStatus, setConnectionStatus] = useState<string>("Connecting...")
    const [connectedPeers, setConnectedPeers] = useState<string[]>([])
    const [videoStreams, setVideoStreams] = useState<Record<string, MediaStream>>({})
    
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const socketRef = useRef<any>(null)
    const peersRef = useRef<Record<string, RTCPeerConnection>>({})
    const dataChannelsRef = useRef<Record<string, RTCDataChannel>>({})

    useEffect(() => {
        // Capture ref values at effect start to avoid stale closure warnings
        const peers = peersRef.current
        
        const start = async () => {
            const sock = io("http://localhost:3000")
            socketRef.current = sock
            
            console.log("🔍 Client-Server Video page connecting to server...")

            const iceConfig = {
                iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
            }

            const createPeerConnection = (remoteId: string, isInitiator: boolean) => {
                const pc = new RTCPeerConnection(iceConfig)
                peersRef.current[remoteId] = pc

                // Create data channel for receiving player data
                if (isInitiator) {
                    const dataChannel = pc.createDataChannel("players", { ordered: true })
                    dataChannelsRef.current[remoteId] = dataChannel

                    dataChannel.onopen = () => {
                        console.log("📬 Data channel opened with:", remoteId)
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
                    if (pc.connectionState === 'failed') {
                        setConnectionStatus('Connection failed')
                    }
                }

                // Handle incoming video streams
                pc.ontrack = (event) => {
                    console.log('📺 Received video track from:', remoteId)
                    const [stream] = event.streams
                    if (stream) {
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
                console.log("📨 Received message:", message.type, "from peer:", fromPeer)
                
                switch (message.type) {
                    case "fullState":
                        setPlayers(message.players)
                        break
                    case "newPlayer":
                        setPlayers(prev => ({
                            ...prev,
                            [message.player.id]: message.player
                        }))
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
                        setPlayers(prev => {
                            const newPlayers = { ...prev }
                            delete newPlayers[message.id]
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

                        if (desc.type === "offer") {
                            await pc.setRemoteDescription(desc)
                            const answer = await pc.createAnswer()
                            await pc.setLocalDescription(answer)

                            const payload2: SignalPayload = {
                                from: sock.id,
                                to: remoteId,
                                signal: { sdp: pc.localDescription },
                            }
                            sock.emit("signal", payload2)
                        } else if (desc.type === "answer") {
                            await pc.setRemoteDescription(desc)
                        }
                    }
                    if (signal.candidate) {
                        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate))
                    }
                } catch (err) {
                    console.error("signal error", err)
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
                setConnectedPeers(prev => {
                    const newPeers = prev.filter(id => id !== peerId)
                    setConnectionStatus(newPeers.length > 0 ? `Connected to ${newPeers.length} peer(s)` : "Disconnected")
                    return newPeers
                })
                // Remove video stream
                setVideoStreams(prev => {
                    const newStreams = { ...prev }
                    delete newStreams[peerId]
                    return newStreams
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
            <h1>Client-Server Video - Player List</h1>
            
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
                <p><strong>Total Players:</strong> {Object.keys(players).length}</p>
            </div>

            {/* Players List */}
            <div style={{ marginBottom: '20px' }}>
                <h3>Players in VR World</h3>
                {Object.keys(players).length === 0 ? (
                    <p style={{ color: '#666', fontStyle: 'italic' }}>
                        No players found. Make sure client-server clients are running and connected.
                    </p>
                ) : (
                    <div style={{ display: 'grid', gap: '10px' }}>
                        {Object.values(players).map((player) => (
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
                                            {player.name}
                                        </h4>
                                        <p style={{ margin: '0', color: '#666', fontSize: '0.9em' }}>
                                            ID: {player.id}
                                        </p>
                                    </div>
                                    <div style={{ textAlign: 'right', fontSize: '0.8em', color: '#888' }}>
                                        <div>Position:</div>
                                        <div>
                                            X: {player.position.x.toFixed(2)}<br/>
                                            Y: {player.position.y.toFixed(2)}<br/>
                                            Z: {player.position.z.toFixed(2)}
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
                        No video streams available. Streams will appear when client-server clients start sharing their VR view.
                    </p>
                ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '15px' }}>
                        {Object.entries(videoStreams).map(([peerId, stream]) => {
                            const player = Object.values(players).find(p => p.id === peerId)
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