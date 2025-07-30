import http from "http"
import { Server as IOServer, Socket } from "socket.io"
import { randomUUID } from "crypto"
// @ts-ignore - @koush/wrtc doesn't have proper TypeScript declarations
import { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate, MediaStream } from "@koush/wrtc"

// Metrics collection system
interface MetricsData {
    timestamp: number
    connectedPlayers: number
    connectedViewers: number
    activeStreams: number
    totalConnections: number
    totalDisconnections: number
    signalMessages: number
    videoFrames: number
    webrtcConnections: number
    bandwidth: {
        bytesIn: number
        bytesOut: number
        videoDataBytes: number
    }
    memory: {
        heapUsed: number
        heapTotal: number
        external: number
        rss: number
    }
    serverUptime: number
}

interface MetricsSession {
    id: string
    startTime: number
    isActive: boolean
    data: MetricsData[]
}

// Client management
interface ClientInfo {
    id: string
    type: 'player' | 'viewer'
    socket: Socket
    name?: string
    hasVideoStream?: boolean
    position?: { x: number; y: number; z: number }
    peerConnection?: RTCPeerConnection
    receivedStream?: MediaStream
}

let totalConnections = 0
let totalDisconnections = 0
let signalMessages = 0
let videoFrames = 0
let webrtcConnections = 0
let bytesIn = 0
let bytesOut = 0
let videoDataBytes = 0
const serverStartTime = Date.now()
const activeSessions = new Map<string, MetricsSession>()

// Client registries
const players = new Map<string, ClientInfo>()
const viewers = new Map<string, ClientInfo>()
const allClients = new Map<string, ClientInfo>()

// WebRTC configuration
const rtcConfig = {
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
}

// WebRTC statistics tracking
const webrtcStatsIntervals = new Map<string, any>()

function startWebRTCStatsTracking(clientId: string, pc: RTCPeerConnection) {
    // Clear any existing interval
    const existingInterval = webrtcStatsIntervals.get(clientId)
    if (existingInterval) {
        clearInterval(existingInterval)
    }
    
    // Track WebRTC stats every second
    const interval = setInterval(async () => {
        try {
            const stats = await pc.getStats()
            stats.forEach((report: any) => {
                if (report.type === 'inbound-rtp' && report.mediaType === 'video') {
                    // Track video frames received
                    if (report.framesReceived) {
                        videoFrames = report.framesReceived
                    }
                    if (report.bytesReceived) {
                        videoDataBytes = report.bytesReceived
                    }
                } else if (report.type === 'outbound-rtp' && report.mediaType === 'video') {
                    // Track video frames sent
                    if (report.framesSent) {
                        videoFrames = Math.max(videoFrames, report.framesSent)
                    }
                    if (report.bytesSent) {
                        videoDataBytes = Math.max(videoDataBytes, report.bytesSent)
                    }
                }
            })
        } catch (error) {
            // Ignore errors - connection might be closed
        }
    }, 1000)
    
    webrtcStatsIntervals.set(clientId, interval)
    
    // Clean up when connection closes
    pc.addEventListener('connectionstatechange', () => {
        if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
            const interval = webrtcStatsIntervals.get(clientId)
            if (interval) {
                clearInterval(interval)
                webrtcStatsIntervals.delete(clientId)
            }
        }
    })
}

// Helper function to create WebRTC peer connection for a client
function createPeerConnection(clientId: string, clientType: 'player' | 'viewer'): RTCPeerConnection {
    console.log(`🔗 Creating WebRTC peer connection for ${clientType}: ${clientId}`)
    
    const pc = new RTCPeerConnection(rtcConfig)
    
    pc.onicecandidate = (event: any) => {
        if (event.candidate) {
            const client = allClients.get(clientId)
            if (client) {
                console.log(`🧊 Sending ICE candidate to ${clientType} ${clientId}`)
                client.socket.emit("ice-candidate", {
                    candidate: event.candidate
                })
            }
        }
    }
    
    pc.onconnectionstatechange = () => {
        console.log(`🔌 WebRTC connection state for ${clientType} ${clientId}: ${pc.connectionState}`)
        
        if (pc.connectionState === 'connected') {
            // Track WebRTC connection establishment
            webrtcConnections++
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            console.log(`💥 WebRTC connection ${pc.connectionState} for ${clientType} ${clientId}`)
            // Clean up
            const client = allClients.get(clientId)
            if (client) {
                client.peerConnection = undefined
                client.receivedStream = undefined
            }
        }
    }
    
    // For players: receive their video stream
    if (clientType === 'player') {
        pc.ontrack = (event: any) => {
            console.log(`📺 Received video track from player: ${clientId}`)
            const [stream] = event.streams
            const client = players.get(clientId)
            if (client && stream) {
                client.receivedStream = stream
                client.hasVideoStream = true
                console.log(`✅ Stored video stream for player ${clientId}`)
                
                // Start WebRTC statistics tracking for this player connection
                startWebRTCStatsTracking(clientId, pc)
                
                // Notify all viewers about the stream mapping
                viewers.forEach(viewer => {
                    viewer.socket.emit("streamMetadata", {
                        streamId: stream.id,
                        playerId: clientId,
                        playerName: client.name
                    })
                })
                
                // Add this stream to all existing viewers
                addPlayerStreamToViewers(clientId, stream)
            }
        }
    }
    
    return pc
}

// Helper function to add a player's stream tracks to all viewers
async function addPlayerStreamToViewers(playerId: string, stream: MediaStream) {
    console.log(`📡 Adding stream tracks from player ${playerId} to ${viewers.size} viewers`)
    
    for (const [viewerId, viewer] of viewers) {
        if (viewer.peerConnection) {
            console.log(`📤 Adding stream tracks from player ${playerId} to viewer ${viewerId}`)
            
            // Add all tracks from the player's stream to the viewer's peer connection
            stream.getTracks().forEach((track: any) => {
                viewer.peerConnection!.addTrack(track, stream)
            })
        }
    }
}

// Helper function to establish WebRTC offer-answer for a viewer (called once per viewer)
async function establishViewerConnection(viewerId: string) {
    const viewer = viewers.get(viewerId)
    if (!viewer || !viewer.peerConnection) return
    
    try {
        const offer = await viewer.peerConnection.createOffer()
        await viewer.peerConnection.setLocalDescription(offer)
        
        viewer.socket.emit("webrtc-offer", {
            playerId: "server", // All streams come from server
            offer: offer
        })
        
        console.log(`📤 Sent WebRTC offer to viewer ${viewerId}`)
    } catch (error) {
        console.error(`❌ Error creating offer for viewer ${viewerId}:`, error)
    }
}

const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url || '', `http://${req.headers.host}`)
    
    if (url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ 
            status: 'ok', 
            players: players.size, 
            viewers: viewers.size,
            totalClients: allClients.size
        }))
    } else if (url.pathname === '/metrics/start' && req.method === 'POST') {
        const sessionId = randomUUID()
        const session: MetricsSession = {
            id: sessionId,
            startTime: Date.now(),
            isActive: true,
            data: []
        }
        activeSessions.set(sessionId, session)
        
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ sessionId, message: 'Metrics collection started' }))
        
        console.log(`📊 Started metrics collection session: ${sessionId}`)
    } else if (url.pathname === '/metrics/stop' && req.method === 'POST') {
        const sessionId = url.searchParams.get('sessionId')
        if (!sessionId || !activeSessions.has(sessionId)) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Invalid or missing sessionId' }))
            return
        }
        
        const session = activeSessions.get(sessionId)!
        session.isActive = false
        
        const metricsData = {
            sessionId,
            startTime: session.startTime,
            endTime: Date.now(),
            duration: Date.now() - session.startTime,
            serverType: 'clientserver-server',
            metrics: session.data
        }
        
        activeSessions.delete(sessionId)
        
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(metricsData))
        
        console.log(`📊 Stopped metrics collection session: ${sessionId}, collected ${session.data.length} data points`)
    } else {
        res.writeHead(404)
        res.end('Not Found')
    }
})
const io = new IOServer(httpServer, {
    cors: { origin: "*" },
})


// Helper function to collect metrics
function collectMetrics(): MetricsData {
    const memUsage = process.memoryUsage()
    return {
        timestamp: Date.now(),
        connectedPlayers: players.size,
        connectedViewers: viewers.size,
        activeStreams: Array.from(players.values()).filter(p => p.hasVideoStream).length,
        totalConnections,
        totalDisconnections,
        signalMessages,
        videoFrames,
        webrtcConnections,
        bandwidth: {
            bytesIn,
            bytesOut,
            videoDataBytes
        },
        memory: {
            heapUsed: memUsage.heapUsed,
            heapTotal: memUsage.heapTotal,
            external: memUsage.external,
            rss: memUsage.rss
        },
        serverUptime: Date.now() - serverStartTime
    }
}

// Periodic metrics collection
setInterval(() => {
    activeSessions.forEach(session => {
        if (session.isActive) {
            session.data.push(collectMetrics())
        }
    })
}, 1000) // Collect every second

io.on("connection", (socket: Socket) => {
    const clientId = socket.id
    console.log(`▶️ Client connected: ${clientId}`)
    totalConnections++

    // Register client in general registry
    const clientInfo: ClientInfo = {
        id: clientId,
        type: 'player', // Default, will be updated on registration
        socket: socket
    }
    allClients.set(clientId, clientInfo)

    // Handle player registration
    socket.on("registerAsPlayer", (data: { name?: string }) => {
        console.log(`🎮 Registering player: ${clientId}`, data?.name || 'Anonymous')
        
        clientInfo.type = 'player'
        clientInfo.name = data?.name || `Player-${clientId.substring(0, 8)}`
        players.set(clientId, clientInfo)
        
        // Notify all viewers about new player availability
        const playerList = Array.from(players.values()).map(p => ({
            id: p.id,
            name: p.name,
            hasVideoStream: p.hasVideoStream || false
        }))
        
        viewers.forEach(viewer => {
            viewer.socket.emit("playersUpdate", playerList)
        })
        
        // Send other players to the new player (so players can see each other)
        const otherPlayers = Array.from(players.values())
            .filter(p => p.id !== clientId)
            .map(p => ({
                id: p.id,
                name: p.name,
                position: p.position || { x: 0, y: 0, z: 0 } // Use stored position or default like P2P
            }))
        
        if (otherPlayers.length > 0) {
            socket.emit("otherPlayers", otherPlayers)
        }
        
        // Tell existing players about the new player with default position (like P2P)
        players.forEach(existingPlayer => {
            if (existingPlayer.id !== clientId) {
                existingPlayer.socket.emit("newPlayer", {
                    id: clientId,
                    name: clientInfo.name,
                    position: { x: 0, y: 0, z: 0 } // Default like P2P
                })
            }
        })
        
        socket.emit("playerRegistered", { playerId: clientId, name: clientInfo.name })
        bytesOut += JSON.stringify(playerList).length * viewers.size
    })

    // Handle viewer registration
    socket.on("registerAsViewer", () => {
        console.log(`👀 Registering viewer: ${clientId}`)
        
        clientInfo.type = 'viewer'
        viewers.set(clientId, clientInfo)
        
        // Create WebRTC peer connection for this viewer
        clientInfo.peerConnection = createPeerConnection(clientId, 'viewer')
        
        // Send current player list to the new viewer
        const playerList = Array.from(players.values()).map(p => ({
            id: p.id,
            name: p.name,
            hasVideoStream: p.hasVideoStream || false
        }))
        
        socket.emit("viewerRegistered", { viewerId: clientId })
        socket.emit("playersUpdate", playerList)
        bytesOut += JSON.stringify(playerList).length
        
        // Add streams from all active players to this new viewer
        for (const [playerId, player] of players) {
            if (player.receivedStream) {
                console.log(`📡 Adding existing stream from player ${playerId} to new viewer ${clientId}`)
                // Each player's stream should be sent as a separate stream to the viewer
                // This ensures the viewer receives separate ontrack events for each player
                player.receivedStream.getTracks().forEach((track: any) => {
                    // Use the original stream so the viewer gets separate streams per player
                    clientInfo.peerConnection!.addTrack(track, player.receivedStream!)
                })
                
                // Send stream metadata to this new viewer
                socket.emit("streamMetadata", {
                    streamId: player.receivedStream.id,
                    playerId: playerId,
                    playerName: player.name
                })
            }
        }
        
        // Now establish the connection with all tracks added
        establishViewerConnection(clientId)
    })

    // Handle video stream start notification from players
    socket.on("videoStreamStart", () => {
        const player = players.get(clientId)
        if (player) {
            console.log(`📹 Player ${clientId} started video stream`)
            player.hasVideoStream = true
            
            // Notify all viewers about stream availability
            const playerList = Array.from(players.values()).map(p => ({
                id: p.id,
                name: p.name,
                hasVideoStream: p.hasVideoStream || false
            }))
            
            viewers.forEach(viewer => {
                viewer.socket.emit("playersUpdate", playerList)
            })
            bytesOut += JSON.stringify(playerList).length * viewers.size
        }
    })

    // Handle video stream stop notification from players
    socket.on("videoStreamStop", () => {
        const player = players.get(clientId)
        if (player) {
            console.log(`📹 Player ${clientId} stopped video stream`)
            player.hasVideoStream = false
            
            // Notify all viewers about stream unavailability
            const playerList = Array.from(players.values()).map(p => ({
                id: p.id,
                name: p.name,
                hasVideoStream: p.hasVideoStream || false
            }))
            
            viewers.forEach(viewer => {
                viewer.socket.emit("playersUpdate", playerList)
            })
            bytesOut += JSON.stringify(playerList).length * viewers.size
        }
    })

    // Handle viewer requesting stream from specific player
    socket.on("requestStream", (data: { playerId: string }) => {
        const { playerId } = data
        const player = players.get(playerId)
        const viewer = viewers.get(clientId)
        
        if (player && viewer) {
            console.log(`📺 Viewer ${clientId} requesting stream from player ${playerId}`)
            
            // Notify player that a viewer wants their stream
            player.socket.emit("viewer-request-stream", {
                viewerId: clientId,
                viewerInfo: { id: clientId }
            })
            bytesOut += JSON.stringify({ viewerId: clientId }).length
        }
    })

    // Handle WebRTC connection setup for players (players connect to server)
    socket.on("webrtc-offer", async (data: { offer: any }) => {
        const client = allClients.get(clientId)
        if (!client) return
        
        console.log(`📥 Received WebRTC offer from ${client.type} ${clientId}`)
        
        // Create peer connection if not exists
        if (!client.peerConnection) {
            client.peerConnection = createPeerConnection(clientId, client.type)
        }
        
        try {
            // Set remote description from client's offer
            await client.peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer))
            
            // Create answer
            const answer = await client.peerConnection.createAnswer()
            await client.peerConnection.setLocalDescription(answer)
            
            // Send answer back to client
            socket.emit("webrtc-answer", { answer })
            
            console.log(`📤 Sent WebRTC answer to ${client.type} ${clientId}`)
            signalMessages++
        } catch (error) {
            console.error(`❌ Error handling WebRTC offer from ${clientId}:`, error)
        }
    })
    
    // Handle WebRTC answers from viewers
    socket.on("webrtc-answer", async (data: { answer: any }) => {
        const client = allClients.get(clientId)
        if (!client || !client.peerConnection) return
        
        console.log(`📥 Received WebRTC answer from viewer ${clientId}`)
        
        try {
            await client.peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer))
            console.log(`✅ WebRTC connection established with viewer ${clientId}`)
        } catch (error) {
            console.error(`❌ Error handling WebRTC answer from ${clientId}:`, error)
        }
    })
    
    // Handle ICE candidates
    socket.on("ice-candidate", async (data: { candidate: any }) => {
        const client = allClients.get(clientId)
        if (!client || !client.peerConnection) return
        
        try {
            await client.peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate))
            console.log(`🧊 Added ICE candidate from ${client.type} ${clientId}`)
        } catch (error) {
            console.error(`❌ Error adding ICE candidate from ${clientId}:`, error)
        }
    })

    // Handle player state updates (position, name changes)
    socket.on("playerState", (data: { position?: any; name?: string }) => {
        const player = players.get(clientId)
        if (player) {
            if (data.name && data.name !== player.name) {
                player.name = data.name
                console.log(`📝 Player ${clientId} changed name to: ${data.name}`)
            }
            
            // Update stored position (like P2P does)
            if (data.position) {
                player.position = data.position
            }
            
            // Broadcast state update to all viewers
            viewers.forEach(viewer => {
                viewer.socket.emit("playerStateUpdate", {
                    playerId: clientId,
                    playerName: player.name,
                    ...data
                })
            })
            
            // IMPORTANT: Also broadcast to other players so they can see each other move
            players.forEach(otherPlayer => {
                if (otherPlayer.id !== clientId) {
                    otherPlayer.socket.emit("playerStateUpdate", {
                        playerId: clientId,
                        playerName: player.name,
                        ...data
                    })
                }
            })
            
            bytesOut += JSON.stringify(data).length * (viewers.size + players.size - 1)
        }
    })

    // Note: Video frame tracking is now handled via WebRTC statistics in startWebRTCStatsTracking()

    // Handle disconnect
    socket.on("disconnect", () => {
        console.log(`❌ Client disconnected: ${clientId}`)
        totalDisconnections++
        
        const client = allClients.get(clientId)
        if (client) {
            if (client.type === 'player') {
                players.delete(clientId)
                console.log(`🎮 Player ${clientId} removed`)
                
                // Notify all viewers about player removal
                const playerList = Array.from(players.values()).map(p => ({
                    id: p.id,
                    name: p.name,
                    hasVideoStream: p.hasVideoStream || false
                }))
                
                viewers.forEach(viewer => {
                    viewer.socket.emit("playersUpdate", playerList)
                    viewer.socket.emit("playerDisconnected", { playerId: clientId })
                })
                
                // IMPORTANT: Also notify other players about player removal
                players.forEach(otherPlayer => {
                    otherPlayer.socket.emit("playerDisconnected", { playerId: clientId })
                })
                
                bytesOut += JSON.stringify(playerList).length * viewers.size
                
            } else if (client.type === 'viewer') {
                viewers.delete(clientId)
                console.log(`👀 Viewer ${clientId} removed`)
            }
            
            allClients.delete(clientId)
        }
    })
})

const PORT = 3000
httpServer.listen(PORT, () => {
    console.log(`🚀 ClientServer relay server running on port ${PORT}`)
})
