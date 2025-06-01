// server/src/index.ts

import http from "http"
import { Server as IOServer, Socket } from "socket.io"

const httpServer = http.createServer()
const io = new IOServer(httpServer, {
    cors: { origin: "*" },
})

// Hinweis: Wir verwenden hier **kein** socket.io-p2p-server.
// Socket.IO leitet automatisch alle benutzerdefinierten Events
// (z.B. "signal"-Nachrichten) unverändert weiter.

io.on("connection", (socket: Socket) => {
    console.log(`▶️ Client verbunden: ${socket.id}`)

    // Wir lauschen hier nur auf Disconnect; alle P2P-Signalisierungsnachrichten
    // (SDP-Offer/Answer, ICE) gehen direkt über den Socket, ohne Middleware.
    socket.on("disconnect", () => {
        console.log(`❌ Client getrennt: ${socket.id}`)
    })
})

const PORT = 3001
httpServer.listen(PORT, () => {
    console.log(`🚀 Signalisierungs-Server läuft auf Port ${PORT}`)
})
