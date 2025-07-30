import { useEffect, useState, useRef } from "react"
import io from "socket.io-client"
import type { Players } from "../types"

export default function ClientServerVideoPage() {
    const [players, setPlayers] = useState<Players>({})
    const [connectionStatus, setConnectionStatus] = useState<string>("Connecting...")
    const [videoStreams, setVideoStreams] = useState<Record<string, MediaStream>>({})
    const [bandwidthMetrics, setBandwidthMetrics] = useState<Record<string, {
        bytesReceived: number;
        timestamp: number;
        bitrate: number;
    }>>({})
    const serverConnectionRef = useRef<RTCPeerConnection | null>(null)
    const playersRef = useRef<Players>({})

    // Keep playersRef in sync with players state
    useEffect(() => {
        playersRef.current = players
    }, [players])

    useEffect(() => {
        const sock = io("http://localhost:3000")
        
        console.log("🔍 Client-Server Video page connecting to server...")

        sock.on("connect", () => {
            console.log("📡 Connected to client-server, ID:", sock.id)
            // Register as a viewer only
            sock.emit("registerAsViewer")
            console.log("👁️ Registered as viewer:", sock.id)
            setConnectionStatus("Connected as viewer - Waiting for streams...")
        })

        sock.on("currentPlayers", (all: Array<{ id: string; name: string; position: { x: number; y: number; z: number } }>) => {
            console.log("👥 Received current players:", all.map(p => `${p.name} (${p.id.substring(0, 8)})`))
            const playersMap: Players = {}
            all.forEach(p => {
                playersMap[p.id] = p
            })
            setPlayers(playersMap)
        })

        sock.on("newPlayer", (player: { id: string; name: string; position: { x: number; y: number; z: number } }) => {
            console.log("👤 New player joined:", player.name, player.id.substring(0, 8))
            setPlayers(prev => {
                // Avoid duplicates by checking if player already exists
                if (prev[player.id]) {
                    console.log("⚠️ Player already exists, updating:", player.name)
                }
                return {
                    ...prev,
                    [player.id]: player
                }
            })
        })

        sock.on("playerMoved", (player: { id: string; name: string; position: { x: number; y: number; z: number } }) => {
            setPlayers(prev => {
                // Only update if player exists
                if (!prev[player.id]) {
                    console.log("⚠️ Received movement for unknown player:", player.id.substring(0, 8))
                    return prev
                }
                return {
                    ...prev,
                    [player.id]: player
                }
            })
        })

        sock.on("playerRenamed", (player: { id: string; name: string; position: { x: number; y: number; z: number } }) => {
            console.log("✏️ Player renamed:", player.name, player.id.substring(0, 8))
            setPlayers(prev => {
                // Only update if player exists
                if (!prev[player.id]) {
                    console.log("⚠️ Received rename for unknown player:", player.id.substring(0, 8))
                    return prev
                }
                return {
                    ...prev,
                    [player.id]: player
                }
            })
        })

        sock.on("playerDisconnected", (playerId: string) => {
            console.log("👋 Player disconnected:", playerId.substring(0, 8))
            setPlayers(prev => {
                if (!prev[playerId]) {
                    console.log("⚠️ Attempted to remove unknown player:", playerId.substring(0, 8))
                    return prev
                }
                console.log("🗑️ Removing player:", prev[playerId].name)
                const newPlayers = { ...prev }
                delete newPlayers[playerId]
                return newPlayers
            })
            // Remove video stream
            setVideoStreams(prev => {
                const newStreams = { ...prev }
                if (newStreams[playerId]) {
                    console.log("📺 Removing video stream for:", playerId.substring(0, 8))
                    // Stop all tracks in the stream
                    newStreams[playerId].getTracks().forEach(track => track.stop())
                    delete newStreams[playerId]
                }
                return newStreams
            })
            // Remove bandwidth metrics
            setBandwidthMetrics(prev => {
                const newMetrics = { ...prev }
                if (newMetrics[playerId]) {
                    console.log("📊 Removing bandwidth metrics for:", playerId.substring(0, 8))
                    delete newMetrics[playerId]
                }
                return newMetrics
            })
        })

        // NEW: Create WebRTC connection to server to receive video
        const createServerConnection = async (socket: SocketIOClient.Socket) => {
            // Check if connection already exists
            if (serverConnectionRef.current) {
                console.log('⚠️ Server connection already exists, skipping creation')
                return
            }
            
            console.log('📺 Creating WebRTC connection to server as viewer...')
            
            const iceConfig = {
                iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
            }
            
            const serverConnection = new RTCPeerConnection(iceConfig)
            serverConnectionRef.current = serverConnection
            
            // Handle incoming video streams from server
            serverConnection.ontrack = (event) => {
                console.log(`📺 Received video stream from server!`, event)
                console.log(`📊 Event streams:`, event.streams)
                console.log(`📊 Event track:`, event.track)
                
                const [stream] = event.streams
                if (stream) {
                    console.log(`✅ Stream found:`, stream)
                    console.log(`🎬 Stream tracks:`, stream.getTracks())
                    console.log(`🔍 Stream ID:`, stream.id)
                    
                    // Use stream ID as the key to avoid duplicates
                    const streamKey = stream.id || `stream-${Date.now()}`
                    
                    // Simple approach: just add the stream with a unique key
                    const uniqueKey = `stream-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
                    
                    setVideoStreams(prev => {
                        console.log(`✅ Adding video stream with key: ${uniqueKey}`)
                        console.log(`📊 Total streams after add: ${Object.keys(prev).length + 1}`)
                        return {
                            ...prev,
                            [uniqueKey]: stream
                        }
                    })
                } else {
                    console.error(`❌ No stream in ontrack event`)
                }
            }
            
            // Handle ICE candidates
            serverConnection.onicecandidate = (event) => {
                if (event.candidate) {
                    socket.emit('webrtc-ice-candidate-to-server', {
                        candidate: event.candidate
                    })
                }
            }

            // Handle connection state changes
            serverConnection.onconnectionstatechange = () => {
                console.log(`🔌 WebRTC connection to server: ${serverConnection?.connectionState}`)
            }
            
            // Create offer for server
            const offer = await serverConnection.createOffer()
            await serverConnection.setLocalDescription(offer)
            
            console.log(`📤 Sending WebRTC offer to server as viewer (socket connected: ${socket.connected})`)
            console.log(`🔍 Socket ID: ${socket.id}`)
            socket.emit('webrtc-offer-to-server', {
                offer: offer,
                role: 'viewer'
            })
            console.log(`✅ WebRTC offer sent to server as viewer`)
        }

        // NEW: Handle WebRTC responses from server
        sock.on("webrtc-answer-from-server", async (data: { answer: RTCSessionDescriptionInit }) => {
            console.log(`📨 Received WebRTC answer from server (connection exists: ${!!serverConnectionRef.current})`)
            if (serverConnectionRef.current) {
                try {
                    await serverConnectionRef.current.setRemoteDescription(new RTCSessionDescription(data.answer))
                    console.log(`✅ Successfully set remote description from server`)
                } catch (error) {
                    console.error(`❌ Error setting remote description:`, error)
                }
            } else {
                console.error(`❌ No server connection to set answer on!`)
            }
        })

        sock.on("webrtc-ice-candidate-from-server", (data: { candidate: RTCIceCandidateInit }) => {
            if (serverConnectionRef.current) {
                serverConnectionRef.current.addIceCandidate(new RTCIceCandidate(data.candidate))
                console.log(`🧊 Added ICE candidate from server`)
            }
        })

        // NEW: Handle renegotiation when server adds new tracks
        sock.on("webrtc-renegotiation-needed", async (data: { offer: RTCSessionDescriptionInit }) => {
            if (serverConnectionRef.current) {
                console.log(`🔄 Received renegotiation offer from server`)
                await serverConnectionRef.current.setRemoteDescription(new RTCSessionDescription(data.offer))
                const answer = await serverConnectionRef.current.createAnswer()
                await serverConnectionRef.current.setLocalDescription(answer)
                
                sock.emit('webrtc-renegotiation-answer', {
                    answer: answer
                })
                console.log(`📤 Sent renegotiation answer to server`)
            }
        })

        // Create server connection when viewer registers
        setTimeout(() => {
            console.log(`⏰ Timeout triggered, calling createServerConnection...`)
            createServerConnection(sock).catch(err => {
                console.error(`❌ Error creating server connection:`, err)
            })
        }, 2000) // Give time for registration

        // Handle stream available notifications from server
        sock.on("webrtc-stream-available", (data: { playerId: string; playerName: string }) => {
            console.log(`📺 Server notified that stream is available from: ${data.playerName}`)
        })

        // Handle viewer request stream events
        sock.on("viewer-request-stream", (data: { viewerId: string }) => {
            console.log(`📡 Server requested viewer to connect for stream`)
        })

        // LEGACY: Handle WebRTC offers from players (keeping for compatibility)
        const playerConnections = new Map<string, RTCPeerConnection>()
        
        sock.on("webrtc-offer", async (data: { playerId: string; playerName: string; offer: RTCSessionDescriptionInit }) => {
            console.log(`🤝 Received WebRTC offer from player: ${data.playerName}`)
            
            const iceConfig = {
                iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
            }
            
            const pc = new RTCPeerConnection(iceConfig)
            playerConnections.set(data.playerId, pc)
            
            // Handle incoming MediaStream
            pc.ontrack = (event) => {
                console.log(`📺 Received video track from player: ${data.playerName}`)
                const [stream] = event.streams
                if (stream) {
                    setVideoStreams(prev => ({
                        ...prev,
                        [data.playerId]: stream
                    }))
                    console.log(`✅ Video stream added for player: ${data.playerName}`)
                }
            }
            
            // Handle ICE candidates
            pc.onicecandidate = (event) => {
                if (event.candidate) {
                    sock.emit('webrtc-ice-candidate', {
                        playerId: data.playerId,
                        candidate: event.candidate
                    })
                }
            }
            
            // Handle connection state changes
            pc.onconnectionstatechange = () => {
                console.log(`🔌 WebRTC connection to ${data.playerName}: ${pc.connectionState}`)
            }
            
            // Set remote description and create answer
            await pc.setRemoteDescription(new RTCSessionDescription(data.offer))
            const answer = await pc.createAnswer()
            await pc.setLocalDescription(answer)
            
            // Send answer back to player
            sock.emit('webrtc-answer', {
                playerId: data.playerId,
                answer: answer
            })
            
            console.log(`📤 Sent WebRTC answer to player: ${data.playerName}`)
        })

        // Handle ICE candidates from players
        sock.on("webrtc-ice-candidate", (data: { playerId: string; candidate: RTCIceCandidateInit }) => {
            const pc = playerConnections.get(data.playerId)
            if (pc) {
                pc.addIceCandidate(new RTCIceCandidate(data.candidate))
                console.log(`🧊 Added ICE candidate from player: ${data.playerId.substring(0, 8)}`)
            }
        })

        sock.on("videoStreamUnavailable", (data: { playerId: string }) => {
            console.log("📺 Video stream no longer available from:", data.playerId.substring(0, 8))
            
            // Close WebRTC connection
            const pc = playerConnections.get(data.playerId)
            if (pc) {
                pc.close()
                playerConnections.delete(data.playerId)
                console.log(`🚫 Closed WebRTC connection to player: ${data.playerId.substring(0, 8)}`)
            }
            
            setVideoStreams(prev => {
                const newStreams = { ...prev }
                if (newStreams[data.playerId]) {
                    console.log("📺 Removing video stream for:", data.playerId.substring(0, 8))
                    newStreams[data.playerId].getTracks().forEach(track => track.stop())
                    delete newStreams[data.playerId]
                }
                return newStreams
            })
            setBandwidthMetrics(prev => {
                const newMetrics = { ...prev }
                if (newMetrics[data.playerId]) {
                    console.log("📊 Removing bandwidth metrics for:", data.playerId.substring(0, 8))
                    delete newMetrics[data.playerId]
                }
                return newMetrics
            })
        })

        // Legacy frame-based streaming (keeping for fallback compatibility)
        sock.on("videoStream", (data: { playerId: string; chunk: ArrayBuffer; metadata?: { width: number; height: number; timestamp: number; format: string } }) => {
            // Update bandwidth metrics for legacy streams
            setBandwidthMetrics(prev => {
                const now = Date.now()
                const existing = prev[data.playerId]
                const bytesReceived = data.chunk.byteLength
                
                let bitrate = 0
                if (existing && now - existing.timestamp > 0) {
                    const timeDiff = (now - existing.timestamp) / 1000
                    bitrate = (bytesReceived * 8) / timeDiff
                }
                
                return {
                    ...prev,
                    [data.playerId]: {
                        bytesReceived: (existing?.bytesReceived || 0) + bytesReceived,
                        timestamp: now,
                        bitrate: bitrate
                    }
                }
            })
            
            console.log(`📊 Legacy frame data received from ${data.playerId.substring(0, 8)}: ${data.chunk.byteLength} bytes`)
        })

        sock.on("disconnect", (reason: string) => {
            console.log("❌ Disconnected from client-server, reason:", reason)
            setConnectionStatus(`Disconnected: ${reason}`)
            
            // Clean up server WebRTC connection
            if (serverConnectionRef.current) {
                serverConnectionRef.current.close()
                console.log(`🚫 Closed WebRTC connection to server`)
                serverConnectionRef.current = null
            }
        })

        sock.on("connect_error", (error: Error) => {
            console.error("💥 Connection error:", error)
            setConnectionStatus(`Connection Error: ${error.message}`)
        })

        sock.on("reconnect", (attemptNumber: number) => {
            console.log("🔄 Reconnected after", attemptNumber, "attempts")
            sock.emit("registerAsViewer")
            setConnectionStatus("Reconnected as viewer - Waiting for streams...")
        })

        return () => {
            console.log("🧹 Cleaning up ClientServerVideoPage...")
            
            // Clean up server WebRTC connection
            if (serverConnectionRef.current) {
                serverConnectionRef.current.close()
                console.log(`🚫 Cleaned up WebRTC connection to server`)
                serverConnectionRef.current = null
            }
            
            sock.disconnect()
            setConnectionStatus("Disconnected")
            setPlayers({})
            setVideoStreams({})
            setBandwidthMetrics({})
        }
    }, [])

    return (
        <div style={{ padding: '20px', fontFamily: 'Arial, sans-serif' }}>
            <div data-testid="vr-scene" style={{ display: 'none' }}>VR Scene Loaded</div>
            <h1>Client-Server Video - Player List & Streams</h1>
            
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
                <p><strong>Total Players:</strong> {Object.keys(players).length}</p>
                <p><strong>Active Video Streams:</strong> {Object.keys(videoStreams).length}</p>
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
                        {Object.entries(videoStreams).map(([streamKey, stream], index) => {
                            // Map streams to players by index
                            const playersList = Object.values(players)
                            const player = playersList[index] || playersList[0]
                            return (
                                <div 
                                    key={streamKey}
                                    style={{
                                        padding: '15px',
                                        backgroundColor: '#fff',
                                        border: '2px solid #e0e0e0',
                                        borderRadius: '8px',
                                        boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                                    }}
                                >
                                    <h4 style={{ margin: '0 0 10px 0', color: '#333' }}>
                                        {player?.name || `Player ${streamKey.substring(0, 8)}`}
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
                                        Stream Key: {streamKey.substring(0, 8)}...
                                    </p>
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>

            {/* Bandwidth Metrics */}
            <div style={{ marginBottom: '20px' }}>
                <h3>Bandwidth Metrics</h3>
                {Object.keys(bandwidthMetrics).length === 0 ? (
                    <p style={{ color: '#666', fontStyle: 'italic' }}>
                        No bandwidth data available.
                    </p>
                ) : (
                    <div style={{ display: 'grid', gap: '10px' }}>
                        {Object.entries(bandwidthMetrics).map(([playerId, metrics]) => {
                            const player = Object.values(players).find(p => p.id === playerId)
                            return (
                                <div 
                                    key={playerId}
                                    style={{
                                        padding: '15px',
                                        backgroundColor: '#f8f9fa',
                                        border: '1px solid #dee2e6',
                                        borderRadius: '8px'
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div>
                                            <h4 style={{ margin: '0 0 5px 0', color: '#333' }}>
                                                {player?.name || `Player ${playerId.substring(0, 8)}`}
                                            </h4>
                                            <p style={{ margin: '0', color: '#666', fontSize: '0.9em' }}>
                                                ID: {playerId.substring(0, 8)}...
                                            </p>
                                        </div>
                                        <div style={{ textAlign: 'right', fontSize: '0.9em' }}>
                                            <div><strong>Total Bytes:</strong> {(metrics.bytesReceived / 1024).toFixed(2)} KB</div>
                                            <div><strong>Bitrate:</strong> {(metrics.bitrate / 1000).toFixed(2)} Kbps</div>
                                            <div><strong>Last Update:</strong> {new Date(metrics.timestamp).toLocaleTimeString()}</div>
                                        </div>
                                    </div>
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
                <p><strong>Connected Players:</strong> {Object.keys(players).length}</p>
                <p><strong>Active Video Streams:</strong> {Object.keys(videoStreams).length}</p>
                <p><strong>Bandwidth Metrics:</strong> {Object.keys(bandwidthMetrics).length}</p>
                <div style={{ fontSize: '0.8em', color: '#666', marginTop: '10px' }}>
                    <strong>Player IDs:</strong> {Object.keys(players).map(id => id.substring(0, 8)).join(', ') || 'None'}
                </div>
                <div style={{ fontSize: '0.8em', color: '#666', marginTop: '5px' }}>
                    <strong>Stream Player IDs:</strong> {Object.keys(videoStreams).map(id => id.substring(0, 8)).join(', ') || 'None'}
                </div>
            </div>
        </div>
    )
}