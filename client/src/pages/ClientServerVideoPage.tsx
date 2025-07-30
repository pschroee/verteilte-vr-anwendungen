import { useEffect, useState, useRef } from "react"
import io from "socket.io-client"
import type { Players } from "../types"

// Player info from server
interface PlayerInfo {
    id: string
    name: string
    hasVideoStream: boolean
}

// WebRTC signaling payload
interface SignalPayload {
    from: string
    signal: any
    type?: 'offer' | 'answer' | 'ice'
}

export default function ClientServerVideoPage() {
    const [players, setPlayers] = useState<Players>({})
    const [connectionStatus, setConnectionStatus] = useState<string>("Connecting...")
    const [availablePlayers, setAvailablePlayers] = useState<PlayerInfo[]>([])
    const [videoStreams, setVideoStreams] = useState<Record<string, MediaStream>>({})
    
    // Refs for server connection and player WebRTC connections
    const socketRef = useRef<any>(null)
    const playerConnectionsRef = useRef<Record<string, RTCPeerConnection>>({})
    const iceCandidateQueuesRef = useRef<Record<string, RTCIceCandidateInit[]>>({})
    
    // Track which players we've requested streams from
    const requestedStreamsRef = useRef<Set<string>>(new Set())

    // Helper function to process queued ICE candidates
    const processQueuedIceCandidates = async (playerId: string) => {
        const pc = playerConnectionsRef.current[playerId]
        const queue = iceCandidateQueuesRef.current[playerId]
        
        if (!pc || !queue || queue.length === 0) return
        
        console.log(`🧊 Processing ${queue.length} queued ICE candidates for player ${playerId}`)
        
        for (const candidate of queue) {
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate))
                console.log(`✅ Added queued ICE candidate for player ${playerId}`)
            } catch (err) {
                console.error("Error adding queued ICE candidate:", err)
            }
        }
        
        // Clear the queue
        iceCandidateQueuesRef.current[playerId] = []
    }

    // Create WebRTC connection for receiving stream from a player
    const createPlayerConnection = (playerId: string) => {
        console.log(`🔗 Creating WebRTC connection for player: ${playerId}`)
        
        const iceConfig = {
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }
        
        const pc = new RTCPeerConnection(iceConfig)
        playerConnectionsRef.current[playerId] = pc
        
        // Initialize ICE candidate queue
        if (!iceCandidateQueuesRef.current[playerId]) {
            iceCandidateQueuesRef.current[playerId] = []
        }

        // Handle incoming video streams
        pc.ontrack = (event) => {
            console.log('📺 Received video track from player:', playerId)
            const [stream] = event.streams
            if (stream) {
                const videoTracks = stream.getVideoTracks()
                console.log(`📹 Stream details: ${videoTracks.length} video tracks from player ${playerId}`)
                
                setVideoStreams(prev => ({
                    ...prev,
                    [playerId]: stream
                }))
                console.log('✅ Video stream added for player:', playerId)
            }
        }

        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate && socketRef.current) {
                console.log(`🧊 Sending ICE candidate to player ${playerId}`)
                socketRef.current.emit("signal", {
                    to: playerId,
                    signal: { candidate: event.candidate },
                    type: 'ice'
                })
            }
        }

        // Handle connection state changes
        pc.onconnectionstatechange = () => {
            console.log(`🔌 Connection state with player ${playerId}: ${pc.connectionState}`)
            
            if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                console.log(`💥 Connection ${pc.connectionState} with player ${playerId}, cleaning up...`)
                
                // Remove video stream
                setVideoStreams(prev => {
                    const newStreams = { ...prev }
                    if (newStreams[playerId]) {
                        console.log(`🧹 Removing video stream for disconnected player: ${playerId}`)
                        delete newStreams[playerId]
                    }
                    return newStreams
                })
                
                // Clean up connection resources
                delete playerConnectionsRef.current[playerId]
                delete iceCandidateQueuesRef.current[playerId]
                requestedStreamsRef.current.delete(playerId)
            }
        }

        return pc
    }

    // Request stream from a player
    const requestStreamFromPlayer = (playerId: string) => {
        console.log(`📺 Requesting stream from player: ${playerId}`)
        
        if (requestedStreamsRef.current.has(playerId)) {
            console.log(`⚠️ Already requested stream from player ${playerId}`)
            return
        }
        
        requestedStreamsRef.current.add(playerId)
        
        if (socketRef.current) {
            socketRef.current.emit("requestStream", { playerId })
        }
    }

    // Request streams from all available players with video
    const requestAllAvailableStreams = () => {
        console.log(`📺 Requesting streams from all available players`)
        
        availablePlayers.forEach(player => {
            if (player.hasVideoStream && !requestedStreamsRef.current.has(player.id)) {
                requestStreamFromPlayer(player.id)
            }
        })
    }

    useEffect(() => {
        const sock = io("http://localhost:3000")
        socketRef.current = sock
        
        console.log("🔍 ClientServer Video page connecting to server...")

        // Handle connection
        sock.on("connect", () => {
            console.log("📡 Connected to server, ID:", sock.id)
            setConnectionStatus("Connected to server")
            
            // Register as viewer
            console.log("👀 Registering as viewer...")
            sock.emit("registerAsViewer")
        })

        // Handle viewer registration confirmation
        sock.on("viewerRegistered", (data: { viewerId: string }) => {
            console.log("✅ Viewer registration confirmed:", data)
            setConnectionStatus("Registered as viewer")
        })

        // Handle players list updates
        sock.on("playersUpdate", (playerList: PlayerInfo[]) => {
            console.log("📋 Received players update:", playerList)
            setAvailablePlayers(playerList)
            
            // Update players state for display
            const playersState: Players = {}
            playerList.forEach(player => {
                playersState[player.id] = {
                    id: player.id,
                    name: player.name,
                    position: { x: 0, y: 1.6, z: 0 } // Default position
                }
            })
            setPlayers(playersState)
            
            // Request streams from new players with video
            setTimeout(() => {
                playerList.forEach(player => {
                    if (player.hasVideoStream && !requestedStreamsRef.current.has(player.id)) {
                        requestStreamFromPlayer(player.id)
                    }
                })
            }, 500) // Small delay to ensure everything is set up
        })

        // Handle player state updates
        sock.on("playerStateUpdate", (data: { playerId: string; playerName?: string; position?: any }) => {
            console.log("📍 Player state update:", data)
            
            // Update players state for position tracking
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
            
            // Update availablePlayers state for UI display (if name changed)
            if (data.playerName) {
                setAvailablePlayers(prev => {
                    return prev.map(player => 
                        player.id === data.playerId 
                            ? { ...player, name: data.playerName }
                            : player
                    )
                })
            }
        })

        // Handle player disconnection
        sock.on("playerDisconnected", (data: { playerId: string }) => {
            console.log("👋 Player disconnected:", data.playerId)
            
            // Remove from players state
            setPlayers(prev => {
                const newPlayers = { ...prev }
                delete newPlayers[data.playerId]
                return newPlayers
            })
            
            // Remove from available players
            setAvailablePlayers(prev => prev.filter(p => p.id !== data.playerId))
            
            // Clean up video stream and connection
            setVideoStreams(prev => {
                const newStreams = { ...prev }
                if (newStreams[data.playerId]) {
                    delete newStreams[data.playerId]
                }
                return newStreams
            })
            
            if (playerConnectionsRef.current[data.playerId]) {
                playerConnectionsRef.current[data.playerId].close()
                delete playerConnectionsRef.current[data.playerId]
            }
            delete iceCandidateQueuesRef.current[data.playerId]
            requestedStreamsRef.current.delete(data.playerId)
        })

        // Handle WebRTC signaling
        sock.on("signal", async (data: SignalPayload) => {
            const { from: playerId, signal, type } = data
            console.log(`📨 Received ${type || 'signal'} from player ${playerId}`)
            
            try {
                if (signal.sdp) {
                    const desc = new RTCSessionDescription(signal.sdp)
                    
                    if (desc.type === "offer") {
                        console.log(`📥 Received offer from player ${playerId}`)
                        
                        // Create connection if it doesn't exist
                        let pc = playerConnectionsRef.current[playerId]
                        if (!pc) {
                            pc = createPlayerConnection(playerId)
                        }
                        
                        // Handle the offer
                        await pc.setRemoteDescription(desc)
                        
                        // Create answer
                        const answer = await pc.createAnswer()
                        await pc.setLocalDescription(answer)
                        
                        // Send answer back to server for relay to player
                        sock.emit("signal", {
                            to: playerId,
                            signal: { sdp: answer },
                            type: 'answer'
                        })
                        
                        console.log(`📤 Sent answer to player ${playerId}`)
                        
                        // Process any queued ICE candidates
                        await processQueuedIceCandidates(playerId)
                    }
                }

                if (signal.candidate) {
                    const pc = playerConnectionsRef.current[playerId]
                    if (pc) {
                        if (pc.remoteDescription) {
                            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate))
                            console.log(`🧊 Added ICE candidate from player ${playerId}`)
                        } else {
                            console.log(`📦 Queuing ICE candidate from player ${playerId}`)
                            if (!iceCandidateQueuesRef.current[playerId]) {
                                iceCandidateQueuesRef.current[playerId] = []
                            }
                            iceCandidateQueuesRef.current[playerId].push(signal.candidate)
                        }
                    }
                }
            } catch (error) {
                console.error(`❌ Error handling signal from player ${playerId}:`, error)
            }
        })

        // Handle disconnect
        sock.on("disconnect", () => {
            console.log("❌ Disconnected from server")
            setConnectionStatus("Disconnected")
        })

        // Cleanup
        return () => {
            console.log("🧹 Cleaning up ClientServer video viewer...")
            
            // Close all player connections
            Object.values(playerConnectionsRef.current).forEach(pc => pc.close())
            playerConnectionsRef.current = {}
            iceCandidateQueuesRef.current = {}
            requestedStreamsRef.current.clear()
            
            setConnectionStatus("Disconnected")
            setPlayers({})
            setAvailablePlayers([])
            setVideoStreams({})
            
            sock.disconnect()
        }
    }, [])

    return (
        <div style={{ padding: '20px', fontFamily: 'Arial, sans-serif' }}>
            <div data-testid="vr-scene" style={{ display: 'none' }}>VR Scene Loaded</div>
            <h1>ClientServer Video - Player List</h1>
            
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
                <p><strong>Available Players:</strong> {availablePlayers.length}</p>
                <p><strong>Players with Video:</strong> {availablePlayers.filter(p => p.hasVideoStream).length}</p>
                <p><strong>Active Video Streams:</strong> {Object.keys(videoStreams).length}</p>
            </div>

            {/* Players List */}
            <div style={{ marginBottom: '20px' }}>
                <h3>Players in VR World</h3>
                {availablePlayers.length === 0 ? (
                    <p style={{ color: '#666', fontStyle: 'italic' }}>
                        No players found. Make sure ClientServer clients are running and connected.
                    </p>
                ) : (
                    <div style={{ display: 'grid', gap: '10px' }}>
                        {availablePlayers.map((player) => (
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
                                            ID: {player.id.substring(0, 12)}...
                                        </p>
                                        <p style={{ margin: '5px 0 0 0', fontSize: '0.8em' }}>
                                            <span style={{ 
                                                color: player.hasVideoStream ? '#4CAF50' : '#999',
                                                fontWeight: 'bold'
                                            }}>
                                                {player.hasVideoStream ? '📹 Video Available' : '⚪ No Video'}
                                            </span>
                                        </p>
                                    </div>
                                    <div style={{ textAlign: 'right', fontSize: '0.8em', color: '#888' }}>
                                        <div>Position:</div>
                                        <div>
                                            X: {players[player.id]?.position?.x?.toFixed(2) || '0.00'}<br/>
                                            Y: {players[player.id]?.position?.y?.toFixed(2) || '1.60'}<br/>
                                            Z: {players[player.id]?.position?.z?.toFixed(2) || '0.00'}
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
                        No video streams available. Streams will appear when ClientServer players start sharing their VR view.
                    </p>
                ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '15px' }}>
                        {Object.entries(videoStreams).map(([playerId, stream]) => {
                            const player = availablePlayers.find(p => p.id === playerId)
                            return (
                                <div 
                                    key={playerId}
                                    style={{
                                        padding: '15px',
                                        backgroundColor: '#fff',
                                        border: '2px solid #e0e0e0',
                                        borderRadius: '8px',
                                        boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                                    }}
                                >
                                    <h4 style={{ margin: '0 0 10px 0', color: '#333' }}>
                                        {player?.name || `Player ${playerId.substring(0, 8)}`}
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
                                        Player ID: {playerId.substring(0, 12)}...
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
                <p><strong>Server Connection:</strong> {connectionStatus}</p>
                <p><strong>Available Players:</strong> {availablePlayers.length}</p>
                <p><strong>Active WebRTC Connections:</strong> {Object.keys(playerConnectionsRef.current).length}</p>
                <p><strong>Active Video Streams:</strong> {Object.keys(videoStreams).length}</p>
                <p><strong>Requested Streams:</strong> {Array.from(requestedStreamsRef.current).length}</p>
                <div style={{ fontSize: '0.8em', color: '#666', marginTop: '10px' }}>
                    <strong>Player IDs:</strong> {availablePlayers.map(p => p.id.substring(0, 8)).join(', ') || 'None'}
                </div>
                <div style={{ fontSize: '0.8em', color: '#666', marginTop: '5px' }}>
                    <strong>Video Stream IDs:</strong> {Object.keys(videoStreams).map(id => id.substring(0, 8)).join(', ') || 'None'}
                </div>
            </div>
        </div>
    )
}