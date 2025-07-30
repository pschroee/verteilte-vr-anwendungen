import { createServer } from "http"
import { Server } from "socket.io"
import { randomUUID } from "crypto"
import { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate, MediaStream } from "@roamhq/wrtc"

interface PlayerState {
    id: string
    name: string
    position: { x: number; y: number; z: number }
}

// Metrics collection system
interface MetricsData {
    timestamp: number
    connectedPlayers: number
    connectedViewers: number
    totalConnections: number
    totalDisconnections: number
    activeStreams: number
    videoFrames: number
    webrtcConnections: number
    playerMovementMessages: number
    bandwidth: {
        bytesIn: number
        bytesOut: number
        videoDataBytes: number
        estimatedWebrtcVideoBytes: number
    }
    serverUptime: number
}

interface MetricsSession {
    id: string
    startTime: number
    isActive: boolean
    data: MetricsData[]
}

const players: Record<string, PlayerState> = {}
const viewers: Set<string> = new Set()
const activeStreams: Set<string> = new Set()

// WebRTC connections - Server acts as relay
const playerWebRTCConnections = new Map<string, RTCPeerConnection>() // playerId -> server connection
const viewerWebRTCConnections = new Map<string, RTCPeerConnection>() // viewerId -> server connection
const serverMediaStreams = new Map<string, MediaStream>() // playerId -> received stream

let totalConnections = 0
let totalDisconnections = 0
let videoFrames = 0
let webrtcConnections = 0
let playerMovementMessages = 0
let bytesIn = 0
let bytesOut = 0
let videoDataBytes = 0
let estimatedWebrtcVideoBytes = 0
const serverStartTime = Date.now()
const activeSessions = new Map<string, MetricsSession>()

// WebRTC video bandwidth estimation (typical VR streaming: ~2 Mbps)
const WEBRTC_VIDEO_BYTES_PER_SECOND = (2 * 1000000) / 8 // 2 Mbps in bytes/second
const activeWebrtcStreams = new Map<string, number>() // playerId -> start timestamp

// Helper function to relay stream to all viewers
async function relayStreamToViewers(playerId: string, stream: MediaStream) {
    console.log(`📡 Relaying stream from player ${playerId} to ${viewerWebRTCConnections.size} viewers`)
    console.log(`📋 Available viewers: ${Array.from(viewerWebRTCConnections.keys()).join(', ')}`)
    
    if (viewerWebRTCConnections.size === 0) {
        console.log(`⚠️ No viewers connected to relay stream to`)
        return
    }
    
    for (const [viewerId, viewerPc] of viewerWebRTCConnections.entries()) {
        try {
            const tracks = stream.getTracks()
            console.log(`🎬 Stream has ${tracks.length} tracks:`, tracks.map(t => `${t.kind}(${t.readyState})`))
            
            tracks.forEach(track => {
                const sender = viewerPc.addTrack(track, stream)
                console.log(`📤 Added ${track.kind} track to viewer ${viewerId}, sender:`, sender.track?.kind)
            })
            console.log(`✅ Added stream from ${players[playerId]?.name || playerId} to viewer ${viewerId}`)
            console.log(`🔍 Viewer connection state: ${viewerPc.connectionState}`)
            
            // Trigger renegotiation after adding tracks
            console.log(`🔄 Triggering renegotiation for viewer ${viewerId}`)
            const offer = await viewerPc.createOffer()
            await viewerPc.setLocalDescription(offer)
            
            const viewerSocket = io.sockets.sockets.get(viewerId)
            if (viewerSocket) {
                viewerSocket.emit('webrtc-renegotiation-needed', {
                    offer: offer
                })
                console.log(`📤 Sent renegotiation offer to viewer ${viewerId}`)
            }
        } catch (error) {
            console.error(`❌ Error adding stream to viewer ${viewerId}:`, error)
        }
    }
}

const httpServer = createServer((req, res) => {
    const url = new URL(req.url || '', `http://${req.headers.host}`)
    
    if (url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ 
            status: 'ok', 
            players: Object.keys(players).length, 
            viewers: viewers.size,
            activeStreams: activeStreams.size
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
            serverType: 'client-server',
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
const io = new Server(httpServer, {
    cors: { origin: "*" },
})

let playerCounter = 1

// Helper function to collect metrics
function collectMetrics(): MetricsData {
    // Update estimated WebRTC video data based on active streams
    const currentTime = Date.now()
    let totalEstimatedBytes = 0
    
    activeWebrtcStreams.forEach((startTime, playerId) => {
        const durationSeconds = (currentTime - startTime) / 1000
        totalEstimatedBytes += durationSeconds * WEBRTC_VIDEO_BYTES_PER_SECOND
    })
    
    estimatedWebrtcVideoBytes = totalEstimatedBytes

    return {
        timestamp: Date.now(),
        connectedPlayers: Object.keys(players).length,
        connectedViewers: viewers.size,
        totalConnections,
        totalDisconnections,
        activeStreams: activeStreams.size,
        videoFrames,
        webrtcConnections,
        playerMovementMessages,
        bandwidth: {
            bytesIn,
            bytesOut,
            videoDataBytes,
            estimatedWebrtcVideoBytes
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

io.on("connection", (socket) => {
    console.log(`🔌 Client connected: ${socket.id}`)
    totalConnections++
    
    // Wait for client to identify itself as player or viewer
    socket.on("registerAsPlayer", () => {
        const defaultName = `Spieler ${playerCounter++}`
        players[socket.id] = {
            id: socket.id,
            name: defaultName,
            position: { x: 0, y: 1.6, z: 0 },
        }

        // Send current players to the new player
        socket.emit("currentPlayers", Object.values(players))
        // Notify other clients about the new player
        io.emit("newPlayer", players[socket.id])
        
        console.log(`👤 Player registered: ${defaultName} (${socket.id})`)
        console.log(`👥 Total players: ${Object.keys(players).length}, viewers: ${viewers.size}`)
    })

    socket.on("registerAsViewer", () => {
        viewers.add(socket.id)
        
        // Send current players to the viewer
        socket.emit("currentPlayers", Object.values(players))
        
        // Notify viewer about existing active streams and trigger connections
        activeStreams.forEach(playerId => {
            if (players[playerId]) {
                console.log(`📺 Notified new viewer about existing stream: ${players[playerId].name}`)
                socket.emit("webrtc-stream-available", {
                    playerId: playerId,
                    playerName: players[playerId].name
                })
                
                // Trigger the player to create a connection to this viewer
                const playerSocket = io.sockets.sockets.get(playerId)
                if (playerSocket) {
                    playerSocket.emit("viewer-request-stream", { viewerId: socket.id })
                    console.log(`🔗 Requested player ${players[playerId].name} to connect to viewer ${socket.id}`)
                }
            }
        })
        
        console.log(`👁️ Viewer registered: ${socket.id}`)
        console.log(`👥 Total players: ${Object.keys(players).length}, viewers: ${viewers.size}`)
    })

    socket.on("playerMovement", (pos) => {
        if (players[socket.id]) {
            players[socket.id].position = pos
            socket.broadcast.emit("playerMoved", players[socket.id])
            playerMovementMessages++
        }
    })

    socket.on("playerNameChange", (newName: string) => {
        if (players[socket.id]) {
            const oldName = players[socket.id].name
            players[socket.id].name = newName
            console.log(`✏️ Player renamed: ${oldName} -> ${newName} (${socket.id})`)
            io.emit("playerRenamed", players[socket.id])
        }
    })

    // Handle video streaming
    socket.on("videoStreamStart", (data: { playerId: string }) => {
        if (players[socket.id]) {
            activeStreams.add(socket.id)
            // Track WebRTC stream start time for bandwidth estimation
            activeWebrtcStreams.set(socket.id, Date.now())
            console.log(`📹 Video stream started for player: ${players[socket.id].name} (${socket.id})`)
            console.log(`📊 Active streams: ${activeStreams.size}`)
            console.log(`👁️ Current viewers: ${viewers.size}`)
            
            // Check if we already have a media stream from this player
            if (serverMediaStreams.has(socket.id)) {
                console.log(`✅ Server already has media stream from player ${players[socket.id].name}`)
                
                // Relay to any connected viewers
                viewerWebRTCConnections.forEach(async (viewerPc, viewerId) => {
                    const stream = serverMediaStreams.get(socket.id)
                    if (stream) {
                        console.log(`📤 Relaying existing stream to viewer ${viewerId}`)
                        await relayStreamToViewers(socket.id, stream)
                    }
                })
            } else {
                console.log(`⚠️ Server doesn't have media stream from player ${players[socket.id].name} yet`)
            }
            
            // Notify all viewers about the new WebRTC stream and trigger viewer requests
            viewers.forEach(viewerId => {
                const viewerSocket = io.sockets.sockets.get(viewerId)
                if (viewerSocket) {
                    // Notify viewer that stream is available
                    viewerSocket.emit("webrtc-stream-available", {
                        playerId: socket.id,
                        playerName: players[socket.id].name
                    })
                    
                    // Trigger viewer to request stream connection
                    socket.emit("viewer-request-stream", { viewerId })
                }
            })
        }
    })

    socket.on("videoStreamStop", (data: { playerId: string }) => {
        if (activeStreams.has(socket.id)) {
            activeStreams.delete(socket.id)
            // Remove WebRTC stream tracking
            activeWebrtcStreams.delete(socket.id)
            console.log(`📹 Video stream stopped for player: ${socket.id}`)
            
            // Notify all viewers that stream is no longer available
            viewers.forEach(viewerId => {
                const viewerSocket = io.sockets.sockets.get(viewerId)
                if (viewerSocket) {
                    viewerSocket.emit("videoStreamUnavailable", {
                        playerId: socket.id
                    })
                }
            })
        }
    })

    // NEW: WebRTC connection directly to server (true client-server)
    socket.on("webrtc-offer-to-server", async (data: { offer: RTCSessionDescriptionInit; role: 'player' | 'viewer' }) => {
        console.log(`🤝 Received WebRTC offer from ${data.role}: ${socket.id}`)
        
        try {
            const pc = new RTCPeerConnection({
                iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
            })

            if (data.role === 'player') {
                // Player connection - receive video stream
                playerWebRTCConnections.set(socket.id, pc)
                
                pc.ontrack = (event) => {
                    console.log(`📺 Received video stream from player: ${socket.id}`)
                    console.log(`📊 Event details:`, {
                        streams: event.streams.length,
                        track: event.track.kind,
                        trackState: event.track.readyState,
                        trackId: event.track.id
                    })
                    const [stream] = event.streams
                    if (stream) {
                        console.log(`✅ Stream received with ${stream.getTracks().length} tracks`)
                        console.log(`🎬 Stream ID: ${stream.id}`)
                        serverMediaStreams.set(socket.id, stream)
                        console.log(`💾 Stored stream for player ${socket.id}, total streams: ${serverMediaStreams.size}`)
                        
                        // Relay this stream to all viewers
                        console.log(`📡 Attempting to relay stream to ${viewerWebRTCConnections.size} viewers`)
                        relayStreamToViewers(socket.id, stream)
                    } else {
                        console.error(`❌ No stream in ontrack event from player ${socket.id}`)
                    }
                }
            } else {
                // Viewer connection - will receive video streams
                viewerWebRTCConnections.set(socket.id, pc)
                console.log(`📋 Added viewer ${socket.id} to WebRTC connections map`)
                console.log(`📊 Total viewers in WebRTC map: ${viewerWebRTCConnections.size}`)
            }

            // Handle ICE candidates
            pc.onicecandidate = (event) => {
                if (event.candidate) {
                    socket.emit('webrtc-ice-candidate-from-server', {
                        candidate: event.candidate
                    })
                }
            }

            // Set remote description and create answer
            console.log(`📥 Setting remote description for ${data.role}...`)
            await pc.setRemoteDescription(new RTCSessionDescription(data.offer))
            console.log(`✅ Remote description set`)
            
            console.log(`📝 Creating answer for ${data.role}...`)
            const answer = await pc.createAnswer()
            await pc.setLocalDescription(answer)
            console.log(`✅ Local description set`)

            // Send answer back to client
            console.log(`📤 Sending answer back to ${data.role}...`)
            socket.emit('webrtc-answer-from-server', {
                answer: answer
            })
            console.log(`✅ Answer sent to ${data.role}`)

            console.log(`✅ WebRTC connection established with ${data.role}: ${socket.id}`)
            
            // Track connection state
            pc.onconnectionstatechange = () => {
                console.log(`🔌 ${data.role} ${socket.id} connection state: ${pc.connectionState}`)
            }
            
            // If this is a viewer and we have existing streams, relay them after connection
            if (data.role === 'viewer') {
                console.log(`👁️ Viewer connection established, checking for existing streams...`)
                console.log(`📊 Current server media streams: ${serverMediaStreams.size}`)
                console.log(`📋 Current players with streams:`, Array.from(serverMediaStreams.keys()))
                console.log(`📊 Current active streams: ${activeStreams.size}`)
                console.log(`📋 Active stream IDs:`, Array.from(activeStreams))
                
                if (serverMediaStreams.size > 0) {
                    console.log(`🎬 Relaying ${serverMediaStreams.size} existing streams to new viewer`)
                    setTimeout(async () => {
                        const viewerPc = viewerWebRTCConnections.get(socket.id)
                        if (!viewerPc) {
                            console.error(`❌ Viewer connection not found for ${socket.id}`)
                            return
                        }
                        
                        for (const [playerId, stream] of serverMediaStreams.entries()) {
                            if (players[playerId]) {
                                try {
                                    console.log(`📤 Adding existing stream from ${players[playerId].name} to new viewer`)
                                    const tracks = stream.getTracks()
                                    console.log(`🎬 Stream has ${tracks.length} tracks:`, tracks.map(t => `${t.kind}(${t.readyState})`))
                                    
                                    tracks.forEach(track => {
                                        viewerPc.addTrack(track, stream)
                                    })
                                    
                                    // Trigger renegotiation
                                    console.log(`🔄 Creating renegotiation offer...`)
                                    const offer = await viewerPc.createOffer()
                                    await viewerPc.setLocalDescription(offer)
                                    
                                    socket.emit('webrtc-renegotiation-needed', {
                                        offer: offer
                                    })
                                    console.log(`📤 Sent renegotiation offer to new viewer`)
                                } catch (error) {
                                    console.error(`❌ Error adding existing stream to new viewer:`, error)
                                }
                            }
                        }
                    }, 1000) // Small delay to ensure connection is stable
                } else {
                    console.log(`⚠️ No existing streams to relay to viewer`)
                }
            }
            
        } catch (error) {
            console.error(`❌ WebRTC error with ${data.role} ${socket.id}:`, error)
        }
    })

    socket.on("webrtc-ice-candidate-to-server", (data: { candidate: RTCIceCandidateInit }) => {
        const playerPc = playerWebRTCConnections.get(socket.id)
        const viewerPc = viewerWebRTCConnections.get(socket.id)
        
        if (playerPc) {
            playerPc.addIceCandidate(new RTCIceCandidate(data.candidate))
            console.log(`🧊 Added ICE candidate from player: ${socket.id}`)
        } else if (viewerPc) {
            viewerPc.addIceCandidate(new RTCIceCandidate(data.candidate))
            console.log(`🧊 Added ICE candidate from viewer: ${socket.id}`)
        }
    })

    // NEW: Handle renegotiation answer from viewer
    socket.on("webrtc-renegotiation-answer", async (data: { answer: RTCSessionDescriptionInit }) => {
        const viewerPc = viewerWebRTCConnections.get(socket.id)
        if (viewerPc) {
            await viewerPc.setRemoteDescription(new RTCSessionDescription(data.answer))
            console.log(`✅ Completed renegotiation with viewer: ${socket.id}`)
        }
    })

    // LEGACY: WebRTC signaling relay - Server acts as signaling hub between players and viewers
    socket.on("webrtc-offer", (data: { playerId: string; offer: RTCSessionDescriptionInit; targetViewerId?: string }) => {
        console.log(`🤝 Received WebRTC offer from player: ${players[socket.id]?.name} (${socket.id})`)
        webrtcConnections++
        
        const offerSize = JSON.stringify(data).length
        bytesIn += offerSize
        
        if (data.targetViewerId) {
            // Direct offer to specific viewer
            const viewerSocket = io.sockets.sockets.get(data.targetViewerId)
            if (viewerSocket) {
                const message = {
                    playerId: socket.id,
                    PlayerName: players[socket.id]?.name,
                    offer: data.offer
                }
                viewerSocket.emit("webrtc-offer", message)
                bytesOut += JSON.stringify(message).length
                console.log(`📤 Relayed WebRTC offer to viewer: ${data.targetViewerId}`)
            }
        } else {
            // Broadcast offer to all viewers (they can choose to accept)
            const message = {
                playerId: socket.id,
                playerName: players[socket.id]?.name,
                offer: data.offer
            }
            const messageSize = JSON.stringify(message).length
            
            viewers.forEach(viewerId => {
                const viewerSocket = io.sockets.sockets.get(viewerId)
                if (viewerSocket) {
                    viewerSocket.emit("webrtc-offer", message)
                    bytesOut += messageSize
                }
            })
            console.log(`📡 Broadcasted WebRTC offer to ${viewers.size} viewers`)
        }
    })

    socket.on("webrtc-answer", (data: { playerId: string; answer: RTCSessionDescriptionInit }) => {
        console.log(`📨 Received WebRTC answer from viewer: ${socket.id}`)
        const playerSocket = io.sockets.sockets.get(data.playerId)
        if (playerSocket) {
            playerSocket.emit("webrtc-answer", { 
                viewerId: socket.id,
                answer: data.answer 
            })
            console.log(`📤 Relayed WebRTC answer to player: ${data.playerId}`)
        }
    })

    socket.on("webrtc-ice-candidate", (data: { playerId?: string; viewerId?: string; candidate: RTCIceCandidateInit }) => {
        console.log(`🧊 Received ICE candidate from: ${socket.id}`)
        
        if (data.playerId) {
            // ICE candidate from viewer to player
            const playerSocket = io.sockets.sockets.get(data.playerId)
            if (playerSocket) {
                playerSocket.emit("webrtc-ice-candidate", { 
                    viewerId: socket.id, 
                    candidate: data.candidate 
                })
            }
        } else if (data.viewerId) {
            // ICE candidate from player to viewer
            const viewerSocket = io.sockets.sockets.get(data.viewerId)
            if (viewerSocket) {
                viewerSocket.emit("webrtc-ice-candidate", { 
                    playerId: socket.id, 
                    candidate: data.candidate 
                })
            }
        }
    })

    // Legacy frame-based video streaming (keeping for fallback)
    socket.on("videoStreamData", (data: { chunk: ArrayBuffer; metadata?: any }) => {
        if (players[socket.id] && activeStreams.has(socket.id)) {
            const bytesReceived = data.chunk.byteLength
            console.log(`📊 Received ${bytesReceived} bytes from player ${players[socket.id].name}`)
            
            bytesIn += bytesReceived
            videoDataBytes += bytesReceived
            videoFrames++
            
            // Relay to all viewers with bandwidth tracking
            viewers.forEach(viewerId => {
                const viewerSocket = io.sockets.sockets.get(viewerId)
                if (viewerSocket) {
                    const message = {
                        playerId: socket.id,
                        chunk: data.chunk,
                        metadata: data.metadata
                    }
                    viewerSocket.emit("videoStream", message)
                    bytesOut += bytesReceived // Video chunk size
                }
            })
        }
    })

    socket.on("disconnect", (reason) => {
        console.log(`❌ Client disconnected: ${socket.id}, reason: ${reason}`)
        totalDisconnections++
        
        if (players[socket.id]) {
            const playerName = players[socket.id].name
            delete players[socket.id]
            console.log(`🗑️ Removed player: ${playerName} (${socket.id})`)
            io.emit("playerDisconnected", socket.id)
            
            // Clean up video stream if active
            if (activeStreams.has(socket.id)) {
                activeStreams.delete(socket.id)
                // Remove WebRTC stream tracking
                activeWebrtcStreams.delete(socket.id)
                console.log(`📹 Cleaned up video stream for disconnected player: ${socket.id}`)
                
                // Notify viewers that stream is no longer available
                viewers.forEach(viewerId => {
                    const viewerSocket = io.sockets.sockets.get(viewerId)
                    if (viewerSocket) {
                        viewerSocket.emit("videoStreamUnavailable", {
                            playerId: socket.id
                        })
                    }
                })
            }
        } else if (viewers.has(socket.id)) {
            viewers.delete(socket.id)
            console.log(`👁️ Removed viewer: ${socket.id}`)
        }

        // Clean up WebRTC connections
        const playerPc = playerWebRTCConnections.get(socket.id)
        if (playerPc) {
            playerPc.close()
            playerWebRTCConnections.delete(socket.id)
            serverMediaStreams.delete(socket.id)
            console.log(`🔌 Cleaned up player WebRTC connection: ${socket.id}`)
        }
        
        const viewerPc = viewerWebRTCConnections.get(socket.id)
        if (viewerPc) {
            viewerPc.close()
            viewerWebRTCConnections.delete(socket.id)
            console.log(`🔌 Cleaned up viewer WebRTC connection: ${socket.id}`)
        }
        
        console.log(`👥 Remaining players: ${Object.keys(players).length}, viewers: ${viewers.size}, active streams: ${activeStreams.size}`)
    })

    // Handle client errors
    socket.on("error", (error) => {
        console.error(`💥 Socket error for ${socket.id}:`, error)
    })
})

httpServer.listen(3000, () => console.log("Server listening on port 3000"))
