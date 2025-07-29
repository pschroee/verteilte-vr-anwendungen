import http from "http"
import { Server as IOServer, Socket } from "socket.io"

const httpServer = http.createServer((req, res) => {
    if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status: 'ok', peers: connectedPeers.length }))
    } else {
        res.writeHead(404)
        res.end('Not Found')
    }
})
const io = new IOServer(httpServer, {
    cors: { origin: "*" },
})

// Liste aller aktuell verbundener Socket-IDs
const connectedPeers: string[] = []

io.on("connection", (socket: Socket) => {
    const newId = socket.id
    console.log(`▶️ Client verbunden: ${newId}`)

    // 1) Sage dem neuen Socket, welche Peers schon da sind (ohne ihn selbst)
    const existing = connectedPeers.slice()
    if (existing.length > 0) {
        socket.emit("existingPeers", existing)
    }

    // 2) Füge den neuen Socket zu connectedPeers hinzu
    connectedPeers.push(newId)

    // 3) Sage allen anderen (broadcast), dass 'newId' beigetreten ist
    socket.broadcast.emit("peer-joined", newId)

    // 4) Weiterleiten aller WebRTC-Signalisierungsdaten
    socket.on("signal", (payload: { from: string; to: string; signal: any }) => {
        const { from, to, signal } = payload
        io.to(to).emit("signal", { from, signal })
    })

    // 5) Beim Disconnect: entferne aus connectedPeers + sende 'peer-left'
    socket.on("disconnect", () => {
        console.log(`❌ Client getrennt: ${newId}`)
        const idx = connectedPeers.indexOf(newId)
        if (idx !== -1) connectedPeers.splice(idx, 1)
        socket.broadcast.emit("peer-left", newId)
    })
})

const PORT = 3001
httpServer.listen(PORT, () => {
    console.log(`🚀 Signalisierungs-Server läuft auf Port ${PORT}`)
})
