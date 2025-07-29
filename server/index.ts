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
        
        // Notify viewer about existing active streams
        activeStreams.forEach(playerId => {
            if (players[playerId]) {
                socket.emit("videoStreamAvailable", {
                    playerId: playerId,
                    playerName: players[playerId].name
                })
                console.log(`📺 Notified new viewer about existing stream: ${players[playerId].name}`)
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
            
            // Notify all viewers about the new stream
            viewers.forEach(viewerId => {
                const viewerSocket = io.sockets.sockets.get(viewerId)
                if (viewerSocket) {
                    viewerSocket.emit("videoStreamAvailable", {
                        playerId: socket.id,
                        playerName: players[socket.id].name
                    })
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

    // Handle video stream data (simplified - in reality you'd need proper encoding/decoding)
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
