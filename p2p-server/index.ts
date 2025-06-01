import http from "http"
import { Server as IOServer, Socket } from "socket.io"

const httpServer = http.createServer()
const io = new IOServer(httpServer, {
    cors: { origin: "*" },
})

// Wenn ein neuer Client connectet, benachrichtige alle anderen per "peer-joined".
// Und leite im selben Schritt alle "signal"-Events (SDP/ICE) direkt an den Target-Peer weiter.
io.on("connection", (socket: Socket) => {
    console.log(`▶️ Client verbunden: ${socket.id}`)

    // A) Broadcast "peer-joined" an alle anderen, damit sie direkt mit dem
    //    neuen Socket einen Offer bauen können.
    socket.broadcast.emit("peer-joined", socket.id)

    // B) Wenn ein Client verlassen will, beispielsweise weil er "disconnect" triggert,
    //    informiere alle verbleibenden Clients mit "peer-left".
    socket.on("disconnect", () => {
        console.log(`❌ Client getrennt: ${socket.id}`)
        socket.broadcast.emit("peer-left", socket.id)
    })

    // C) Wenn ein Peer WebRTC-Signalisierungsdaten sendet, z. B.
    //    socket.emit("signal", { from: <me>, to: <ziel>, signal: <SDP/ICE> });
    //    leite das Paket direkt an den Ziel-Peer weiter:
    socket.on("signal", (payload: { from: string; to: string; signal: any }) => {
        const { from, to, signal } = payload
        // Sende an den Socket mit ID = to:
        io.to(to).emit("signal", { from, signal })
    })
})

const PORT = 3001
httpServer.listen(PORT, () => {
    console.log(`🚀 Signalisierungs-Server läuft auf Port ${PORT}`)
})
