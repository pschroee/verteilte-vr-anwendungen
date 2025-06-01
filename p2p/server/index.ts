// server.js
import express from "express"
import http from "http"
import { Server } from "socket.io"

const app = express()
const server = http.createServer(app)
const io = new Server(server, {
    cors: { origin: "*" },
})

// Typ für Signalisierungsnachrichten
// {
//   to: "Socket-ID des Ziel-Peers",
//   from: "Socket-ID des sendenden Peers",
//   signal: <SDP-Offer/Answer oder ICE-Kandidat>
// }

io.on("connection", (socket) => {
    console.log(`Client verbunden: ${socket.id}`)

    // 1) Sende dem neuen Client die Liste aller bereits verbundenen Peers
    const existingPeers = Array.from(io.sockets.sockets.keys()).filter((id) => id !== socket.id)
    socket.emit("existingPeers", existingPeers)

    // 2) Informiere alle anderen, dass ein neuer Peer da ist
    socket.broadcast.emit("newPeer", socket.id)

    // 3) Signalisierungsnachrichten weiterleiten
    socket.on("signal", (data) => {
        // data = { to: Ziel-ID, from: eigene-ID, signal: SDP/ICE }
        const targetSocket = io.sockets.sockets.get(data.to)
        if (targetSocket) {
            targetSocket.emit("signal", { from: data.from, signal: data.signal })
        }
    })

    // 4) Wenn Client disconnectet, informiere alle anderen
    socket.on("disconnect", () => {
        console.log(`Client getrennt: ${socket.id}`)
        socket.broadcast.emit("peerDisconnected", socket.id)
    })
})

const PORT = 3000
server.listen(PORT, () => {
    console.log(`Signalisierungs-Server läuft auf http://localhost:${PORT}`)
})
