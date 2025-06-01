import { createServer } from "http"
import { Server } from "socket.io"

const httpServer = createServer()
const io = new Server(httpServer, {
    cors: { origin: "*" },
})

interface PlayerState {
    id: string
    name: string
    position: { x: number; y: number; z: number }
}

const players: Record<string, PlayerState> = {}

let playerCounter = 1

io.on("connection", (socket) => {
    const defaultName = `Spieler ${playerCounter++}`
    players[socket.id] = {
        id: socket.id,
        name: defaultName,
        position: { x: 0, y: 1.6, z: 0 },
    }

    socket.emit("currentPlayers", Object.values(players))
    socket.broadcast.emit("newPlayer", players[socket.id])

    socket.on("playerMovement", (pos) => {
        if (players[socket.id]) {
            players[socket.id].position = pos
            socket.broadcast.emit("playerMoved", players[socket.id])
        }
    })

    socket.on("playerNameChange", (newName: string) => {
        if (players[socket.id]) {
            players[socket.id].name = newName
            io.emit("playerRenamed", players[socket.id])
        }
    })

    socket.on("disconnect", () => {
        delete players[socket.id]
        socket.broadcast.emit("playerDisconnected", socket.id)
    })
})

httpServer.listen(3000, () => console.log("Server listening on port 3000"))
