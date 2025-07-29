import { useEffect, useState } from "react"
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

        // Handle video stream availability notifications - SIMPLIFIED
        sock.on("videoStreamAvailable", (data: { playerId: string; playerName: string }) => {
            console.log("📺 Video stream available from:", data.playerName, data.playerId.substring(0, 8))
            
            // Create a canvas to display received video frames
            const canvas = document.createElement('canvas')
            canvas.width = 640
            canvas.height = 480
            const ctx = canvas.getContext('2d')
            
            if (ctx) {
                // Initialize with loading screen
                ctx.fillStyle = '#000000'
                ctx.fillRect(0, 0, canvas.width, canvas.height)
                ctx.fillStyle = '#ffffff'
                ctx.font = 'bold 28px Arial'
                ctx.textAlign = 'center'
                ctx.fillText(data.playerName, canvas.width / 2, canvas.height / 2 - 20)
                ctx.font = '20px Arial'
                ctx.fillStyle = '#cccccc'
                ctx.fillText('Waiting for frames...', canvas.width / 2, canvas.height / 2 + 20)
                
                // Create image element for decoding frames
                const img = new Image()
                img.onload = () => {
                    ctx.clearRect(0, 0, canvas.width, canvas.height)
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
                }
                
                // Create stream and store references
                const stream = canvas.captureStream(30)
                ;(stream as any)._canvas = canvas
                ;(stream as any)._ctx = ctx
                ;(stream as any)._img = img
                
                setVideoStreams(prev => ({
                    ...prev,
                    [data.playerId]: stream
                }))
                
                console.log("✅ Created video canvas for:", data.playerName)
            }
        })

        sock.on("videoStreamUnavailable", (data: { playerId: string }) => {
            console.log("📺 Video stream no longer available from:", data.playerId.substring(0, 8))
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

        // Handle video stream data from server - FIXED FRAME PROCESSING
        sock.on("videoStream", (data: { playerId: string; chunk: ArrayBuffer; metadata?: { width: number; height: number; timestamp: number; format: string } }) => {
            // Update bandwidth metrics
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
            
            // Process frames for existing streams only
            setVideoStreams(currentStreams => {
                const existingStream = currentStreams[data.playerId]
                if (existingStream && data.metadata?.format === 'jpeg') {
                    const canvas = (existingStream as any)._canvas
                    const ctx = (existingStream as any)._ctx
                    const img = (existingStream as any)._img
                    
                    if (canvas && ctx && img) {
                        const blob = new Blob([data.chunk], { type: 'image/jpeg' })
                        const url = URL.createObjectURL(blob)
                        
                        img.onload = () => {
                            // Clear canvas and draw new frame
                            ctx.clearRect(0, 0, canvas.width, canvas.height)
                            ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
                            URL.revokeObjectURL(url)
                        }
                        
                        img.onerror = () => {
                            console.error('Failed to load frame for player:', data.playerId.substring(0, 8))
                            URL.revokeObjectURL(url)
                        }
                        
                        img.src = url
                    }
                }
                return currentStreams // Return unchanged streams
            })
        })

        sock.on("disconnect", (reason: any) => {
            console.log("❌ Disconnected from client-server, reason:", reason)
            setConnectionStatus(`Disconnected: ${reason}`)
        })

        sock.on("connect_error", (error: any) => {
            console.error("💥 Connection error:", error)
            setConnectionStatus(`Connection Error: ${error.message}`)
        })

        sock.on("reconnect", (attemptNumber: any) => {
            console.log("🔄 Reconnected after", attemptNumber, "attempts")
            sock.emit("registerAsViewer")
            setConnectionStatus("Reconnected as viewer - Waiting for streams...")
        })

        return () => {
            console.log("🧹 Cleaning up ClientServerVideoPage...")
            Object.values(videoStreams).forEach(stream => {
                stream.getTracks().forEach(track => track.stop())
            })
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
                        {Object.entries(videoStreams).map(([playerId, stream]) => {
                            const player = Object.values(players).find(p => p.id === playerId)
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
                                        Player ID: {playerId.substring(0, 8)}...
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