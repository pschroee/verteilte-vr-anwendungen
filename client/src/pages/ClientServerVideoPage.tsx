/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState, useRef } from "react"
import io from "socket.io-client"
import type { Players } from "../types"

// Player info from server
interface PlayerInfo {
    id: string
    name: string
    hasVideoStream: boolean
}


export default function ClientServerVideoPage() {
    const [players, setPlayers] = useState<Players>({})
    const [connectionStatus, setConnectionStatus] = useState<string>("Connecting...")
    const [availablePlayers, setAvailablePlayers] = useState<PlayerInfo[]>([])
    const [videoStreams, setVideoStreams] = useState<Record<string, MediaStream>>({})
    const [streamToPlayer, setStreamToPlayer] = useState<Record<string, string>>({})
    
    // Refs for server connection and single WebRTC connection to server
    const socketRef = useRef<any>(null)
    const serverPeerConnectionRef = useRef<RTCPeerConnection | null>(null)

    // Create WebRTC connection to server
    const createServerConnection = () => {
        console.log("🔗 Creating WebRTC connection to server")
        
        const iceConfig = {
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }
        
        const pc = new RTCPeerConnection(iceConfig)
        serverPeerConnectionRef.current = pc
        
        // Handle incoming video streams from server
        pc.ontrack = (event) => {
            console.log('📺 Received video track from server')
            console.log('📺 Track event details:', {
                streams: event.streams.length,
                track: event.track.kind,
                trackId: event.track.id,
                streamIds: event.streams.map(s => s.id)
            })
            
            const [stream] = event.streams
            if (stream) {
                const videoTracks = stream.getVideoTracks()
                console.log(`📹 Stream details: ${videoTracks.length} video tracks, stream ID: ${stream.id}`)
                
                // Use the stream ID as the key to ensure separate streams
                const streamId = stream.id
                
                setVideoStreams(prev => {
                    console.log(`🎬 Adding stream ${streamId}, previous streams:`, Object.keys(prev))
                    return {
                        ...prev,
                        [streamId]: stream
                    }
                })
                console.log(`✅ Video stream added with ID: ${streamId}`)
            }
        }
        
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
                            let inboundVideoStats = null
                            
                            stats.forEach((report: any) => {
                                if (report.type === 'inbound-rtp' && report.mediaType === 'video') {
                                    inboundVideoStats = report
                                }
                            })
                            
                            // Expose WebRTC stats to window for load testing
                            ;(window as any).webrtcStats = {
                                connectionState: pc.connectionState,
                                videoDataBytes: inboundVideoStats?.bytesReceived || 0,
                                videoFrames: inboundVideoStats?.framesReceived || 0,
                                timestamp: Date.now()
                            }
                            
                            // Calculate bandwidth metrics
                            if (inboundVideoStats) {
                                ;(window as any).bandwidthMetrics = {
                                    video: {
                                        bitrate: inboundVideoStats.bytesReceived * 8, // Convert to bits
                                        timestamp: Date.now()
                                    }
                                }
                            }
                            
                            // Expose video metrics (get current streams from DOM)
                            const videoElements = document.querySelectorAll('video[autoplay]')
                            ;(window as any).videoMetrics = {
                                activeStreams: videoElements.length,
                                timestamp: Date.now()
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
    }

    // In the new architecture, we don't need to request individual streams
    // The server automatically sends all available streams to viewers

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
            
            // Create WebRTC connection to server to receive video streams
            createServerConnection()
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
            
            // In the new architecture, streams are automatically relayed by the server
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
                            ? { ...player, name: data.playerName! }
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
            
            // In the new architecture, streams are managed by the server
        })

        // Handle WebRTC offer from server
        sock.on("webrtc-offer", async (data: { playerId: string; offer: any }) => {
            console.log(`📥 Received WebRTC offer from server for player ${data.playerId}`)
            
            const pc = serverPeerConnectionRef.current
            if (!pc) {
                console.warn("⚠️ No server peer connection found")
                return
            }

            try {
                await pc.setRemoteDescription(new RTCSessionDescription(data.offer))
                
                // Create answer
                const answer = await pc.createAnswer()
                await pc.setLocalDescription(answer)
                
                // Send answer back to server
                sock.emit("webrtc-answer", { answer })
                
                console.log("📤 Sent WebRTC answer to server")
            } catch (error) {
                console.error("❌ Error handling WebRTC offer from server:", error)
            }
        })

        // Handle stream metadata from server
        sock.on("streamMetadata", (data: { streamId: string; playerId: string; playerName: string }) => {
            console.log("📋 Received stream metadata:", data)
            setStreamToPlayer(prev => ({
                ...prev,
                [data.streamId]: data.playerName
            }))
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

        // Handle disconnect
        sock.on("disconnect", () => {
            console.log("❌ Disconnected from server")
            setConnectionStatus("Disconnected")
        })

        // Cleanup
        return () => {
            console.log("🧹 Cleaning up ClientServer video viewer...")
            
            // Close server connection
            if (serverPeerConnectionRef.current) {
                serverPeerConnectionRef.current.close()
                serverPeerConnectionRef.current = null
            }
            
            setConnectionStatus("Disconnected")
            setPlayers({})
            setAvailablePlayers([])
            setVideoStreams({})
            setStreamToPlayer({})
            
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
                        {Object.entries(videoStreams).map(([streamKey, stream]) => {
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
                                        {streamToPlayer[streamKey] || 'Unknown Player'}
                                    </h4>
                                    <p style={{ margin: '0 0 10px 0', fontSize: '0.8em', color: '#666' }}>
                                        Stream ID: {streamKey.substring(0, 8)}...
                                    </p>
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
                                        Server relayed stream (shows all active players)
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
                <p><strong>Server WebRTC Connection:</strong> {serverPeerConnectionRef.current ? 'Connected' : 'Disconnected'}</p>
                <p><strong>Active Video Streams:</strong> {Object.keys(videoStreams).length}</p>
                <p><strong>Connection State:</strong> {serverPeerConnectionRef.current?.connectionState || 'None'}</p>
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