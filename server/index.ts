import { createServer } from "http"
import { Server } from "socket.io"

interface PlayerState {
    id: string
    name: string
    position: { x: number; y: number; z: number }
}

const players: Record<string, PlayerState> = {}
const viewers: Set<string> = new Set()
const activeStreams: Set<string> = new Set()

const httpServer = createServer((req, res) => {
    if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ 
            status: 'ok', 
            players: Object.keys(players).length, 
            viewers: viewers.size,
            activeStreams: activeStreams.size
        }))
    } else {
        res.writeHead(404)
        res.end('Not Found')
    }
})
const io = new Server(httpServer, {
    cors: { origin: "*" },
})

let playerCounter = 1

io.on("connection", (socket) => {
    console.log(`🔌 Client connected: ${socket.id}`)
    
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
            console.log(`📹 Video stream started for player: ${players[socket.id].name} (${socket.id})`)
            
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

    // WebRTC signaling relay - Server acts as signaling hub between players and viewers
    socket.on("webrtc-offer", (data: { playerId: string; offer: RTCSessionDescriptionInit; targetViewerId?: string }) => {
        console.log(`🤝 Received WebRTC offer from player: ${players[socket.id]?.name} (${socket.id})`)
        
        if (data.targetViewerId) {
            // Direct offer to specific viewer
            const viewerSocket = io.sockets.sockets.get(data.targetViewerId)
            if (viewerSocket) {
                viewerSocket.emit("webrtc-offer", {
                    playerId: socket.id,
                    PlayerName: players[socket.id]?.name,
                    offer: data.offer
                })
                console.log(`📤 Relayed WebRTC offer to viewer: ${data.targetViewerId}`)
            }
        } else {
            // Broadcast offer to all viewers (they can choose to accept)
            viewers.forEach(viewerId => {
                const viewerSocket = io.sockets.sockets.get(viewerId)
                if (viewerSocket) {
                    viewerSocket.emit("webrtc-offer", {
                        playerId: socket.id,
                        playerName: players[socket.id]?.name,
                        offer: data.offer
                    })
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
            
            // Relay to all viewers with bandwidth tracking
            viewers.forEach(viewerId => {
                const viewerSocket = io.sockets.sockets.get(viewerId)
                if (viewerSocket) {
                    viewerSocket.emit("videoStream", {
                        playerId: socket.id,
                        chunk: data.chunk,
                        metadata: data.metadata
                    })
                }
            })
        }
    })

    socket.on("disconnect", (reason) => {
        console.log(`❌ Client disconnected: ${socket.id}, reason: ${reason}`)
        
        if (players[socket.id]) {
            const playerName = players[socket.id].name
            delete players[socket.id]
            console.log(`🗑️ Removed player: ${playerName} (${socket.id})`)
            io.emit("playerDisconnected", socket.id)
            
            // Clean up video stream if active
            if (activeStreams.has(socket.id)) {
                activeStreams.delete(socket.id)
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
        
        console.log(`👥 Remaining players: ${Object.keys(players).length}, viewers: ${viewers.size}, active streams: ${activeStreams.size}`)
    })

    // Handle client errors
    socket.on("error", (error) => {
        console.error(`💥 Socket error for ${socket.id}:`, error)
    })
})

httpServer.listen(3000, () => console.log("Server listening on port 3000"))
