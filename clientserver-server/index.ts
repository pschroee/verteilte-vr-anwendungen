import http from "http"
import { Server as IOServer, Socket } from "socket.io"
import { randomUUID } from "crypto"

// Metrics collection system
interface MetricsData {
    timestamp: number
    connectedPeers: number
    totalConnections: number
    totalDisconnections: number
    signalMessages: number
    bandwidth: {
        bytesIn: number
        bytesOut: number
    }
    serverUptime: number
}

interface MetricsSession {
    id: string
    startTime: number
    isActive: boolean
    data: MetricsData[]
}

let totalConnections = 0
let totalDisconnections = 0
let signalMessages = 0
let bytesIn = 0
let bytesOut = 0
const serverStartTime = Date.now()
const activeSessions = new Map<string, MetricsSession>()

const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url || '', `http://${req.headers.host}`)
    
    if (url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status: 'ok', peers: connectedPeers.length }))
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

// Liste aller aktuell verbundener Socket-IDs
const connectedPeers: string[] = []

// Helper function to collect metrics
function collectMetrics(): MetricsData {
    return {
        timestamp: Date.now(),
        connectedPeers: connectedPeers.length,
        totalConnections,
        totalDisconnections,
        signalMessages,
        bandwidth: {
            bytesIn,
            bytesOut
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
    const newId = socket.id
    console.log(`▶️ Client verbunden: ${newId}`)
    totalConnections++

    // 1) Sage dem neuen Socket, welche Peers schon da sind (ohne ihn selbst)
    const existing = connectedPeers.slice()
    if (existing.length > 0) {
        socket.emit("existingPeers", existing)
        bytesOut += JSON.stringify(existing).length
    }

    // 2) Füge den neuen Socket zu connectedPeers hinzu
    connectedPeers.push(newId)

    // 3) Sage allen anderen (broadcast), dass 'newId' beigetreten ist
    socket.broadcast.emit("peer-joined", newId)
    bytesOut += newId.length * (connectedPeers.length - 1)

    // 4) Weiterleiten aller WebRTC-Signalisierungsdaten
    socket.on("signal", (payload: { from: string; to: string; signal: any }) => {
        const { from, to, signal } = payload
        io.to(to).emit("signal", { from, signal })
        signalMessages++
        
        const messageSize = JSON.stringify(payload).length
        bytesIn += messageSize
        bytesOut += JSON.stringify({ from, signal }).length
    })

    // 5) Beim Disconnect: entferne aus connectedPeers + sende 'peer-left'
    socket.on("disconnect", () => {
        console.log(`❌ Client getrennt: ${newId}`)
        totalDisconnections++
        
        const idx = connectedPeers.indexOf(newId)
        if (idx !== -1) connectedPeers.splice(idx, 1)
        socket.broadcast.emit("peer-left", newId)
        bytesOut += newId.length * connectedPeers.length
    })
})

const PORT = 3000
httpServer.listen(PORT, () => {
    console.log(`🚀 Signalisierungs-Server läuft auf Port ${PORT}`)
})
