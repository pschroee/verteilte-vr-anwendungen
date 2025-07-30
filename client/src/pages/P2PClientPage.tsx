import { useEffect, useState, useRef, useMemo, useCallback, type Dispatch, type SetStateAction } from "react"
import io from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

// A) Interface für A-Frame-Kamera
interface CameraElement {
    getAttribute: <T extends { x: number; y: number; z: number }>(name: string) => T | null
}

// B) Channel-Nachrichten-Typen
type ChannelMessage =
    | { type: "fullState"; players: Players }
    | { type: "newPlayer"; player: PlayerState }
    | { type: "playerMoved"; id: string; position: PlayerState["position"] }
    | { type: "playerNameChange"; id: string; name: string }
    | { type: "playerDisconnected"; id: string }

// C) Payload-Typ für WebRTC-Signaling
interface SignalPayload {
    from: string
    to: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    signal: any
}

export default function P2PClientPage() {
    const [myId, setMyId] = useState<string | null>(null)
    const [players, setPlayers] = useState<Players>({})

    // Refs für alle PeerConnections und DataChannels
    const peersRef = useRef<Record<string, RTCPeerConnection>>({})
    const dataChannelsRef = useRef<Record<string, RTCDataChannel>>({})
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const socketRef = useRef<any>(null)
    // Queue for ICE candidates that arrive before remote description is set
    const iceCandidateQueues = useRef<Record<string, RTCIceCandidateInit[]>>({})
    // Ref to track current player ID for cleanup
    const myIdRef = useRef<string | null>(null)

    // ──────────────────────────────────────────────────────────────────────────
    // 1) ICE-Konfiguration
    const iceConfig = useMemo<RTCConfiguration>(
        () => ({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }),
        []
    )

    // ──────────────────────────────────────────────────────────────────────────
    // 2) Hilfsfunktion: Bestimme wer der "Initiator" ist (kleinere Socket-ID)
    const shouldInitiate = useCallback((mySocketId: string, remoteSocketId: string) => {
        return mySocketId < remoteSocketId
    }, [])

    // ──────────────────────────────────────────────────────────────────────────
    // 2.5) Hilfsfunktion: Verarbeite wartende ICE Candidates
    const processQueuedIceCandidates = useCallback(async (remoteId: string) => {
        const pc = peersRef.current[remoteId]
        const queue = iceCandidateQueues.current[remoteId]
        
        if (!pc || !queue || queue.length === 0) return
        
        console.log(`🧊 Processing ${queue.length} queued ICE candidates for ${remoteId}`)
        
        for (const candidate of queue) {
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate))
                console.log(`✅ Added queued ICE candidate for ${remoteId}`)
            } catch (err) {
                console.error("Error adding queued ICE candidate:", err)
            }
        }
        
        // Clear the queue
        iceCandidateQueues.current[remoteId] = []
    }, [])

    // ──────────────────────────────────────────────────────────────────────────
    // 3) DataChannel-Initialisierung
    const setupDataChannel = useCallback((dc: RTCDataChannel, peerId: string) => {
        dc.onopen = () => {
            console.log("📬 DataChannel open zu Peer", peerId)

            // Sende sofort unseren aktuellen Player-State
            setPlayers((currentPlayers) => {
                const myPlayerId = Object.keys(currentPlayers).find((id) => id !== peerId)
                if (myPlayerId && currentPlayers[myPlayerId]) {
                    const newPlayerMsg: ChannelMessage = {
                        type: "newPlayer",
                        player: currentPlayers[myPlayerId]!,
                    }
                    if (dc.readyState === "open") {
                        console.log("📤 Sending my player info to", peerId, ":", currentPlayers[myPlayerId]!.name)
                        dc.send(JSON.stringify(newPlayerMsg))
                    }
                }
                return currentPlayers
            })
        }

        dc.onmessage = (ev) => {
            try {
                const msg: ChannelMessage = JSON.parse(ev.data)
                console.log("📨 Received message:", msg.type, "from peer:", peerId)

                switch (msg.type) {
                    case "fullState":
                        console.log("🔄 Updating fullState with players:", Object.keys(msg.players))
                        setPlayers((prev) => {
                            const merged: Players = { ...prev }
                            Object.values(msg.players).forEach((p) => {
                                // Nur andere Spieler hinzufügen, nicht uns selbst überschreiben
                                if (!Object.values(prev).some((existingPlayer) => existingPlayer.id === p.id)) {
                                    merged[p.id] = p
                                    console.log("➕ Added player from fullState:", p.name, p.id)
                                }
                            })
                            return merged
                        })
                        break
                    case "newPlayer":
                        console.log("👤 Adding new player:", msg.player.name, msg.player.id)
                        setPlayers((prev) => {
                            if (prev[msg.player.id]) {
                                console.log("⚠️ Player already exists:", msg.player.id)
                                return prev
                            }
                            return {
                                ...prev,
                                [msg.player.id]: msg.player,
                            }
                        })
                        break
                    case "playerMoved":
                        setPlayers((prev) => {
                            if (!prev[msg.id]) {
                                // Unbekannter Spieler - erstelle einen Standard-Spieler
                                console.log("❓ Unknown player moved, creating:", msg.id)
                                return {
                                    ...prev,
                                    [msg.id]: {
                                        id: msg.id,
                                        name: `Spieler-${msg.id.substring(0, 4)}`,
                                        position: msg.position,
                                    },
                                }
                            }
                            return {
                                ...prev,
                                [msg.id]: {
                                    ...prev[msg.id],
                                    position: msg.position,
                                },
                            }
                        })
                        break
                    case "playerNameChange":
                        setPlayers((prev) => {
                            if (!prev[msg.id]) {
                                console.log("❓ Unknown player name change, creating:", msg.id)
                                return {
                                    ...prev,
                                    [msg.id]: {
                                        id: msg.id,
                                        name: msg.name,
                                        position: { x: 0, y: 0, z: 0 },
                                    },
                                }
                            }
                            return {
                                ...prev,
                                [msg.id]: {
                                    ...prev[msg.id],
                                    name: msg.name,
                                },
                            }
                        })
                        break
                    case "playerDisconnected":
                        console.log("👋 Player disconnected:", msg.id)
                        setPlayers((prev) => {
                            const copy = { ...prev }
                            delete copy[msg.id]
                            return copy
                        })
                        break
                    default:
                        console.warn("Unbekannte ChannelMessage:", msg)
                }
            } catch (e) {
                console.warn("Fehler parsing ChannelMessage:", e)
            }
        }

        dc.onerror = (error) => {
            console.error("DataChannel error with peer", peerId, ":", error)
        }

        dc.onclose = () => {
            console.log("📪 DataChannel closed with peer", peerId)
        }
    }, [])

    // ──────────────────────────────────────────────────────────────────────────
    // 4) PeerConnection erstellen
    const createPeerConnection = useCallback(
        (remoteId: string, isInitiator: boolean) => {
            console.log(`🔗 Creating PeerConnection with ${remoteId}, isInitiator: ${isInitiator}`)

            const pc = new RTCPeerConnection(iceConfig)
            peersRef.current[remoteId] = pc
            
            // Initialize ICE candidate queue for this peer
            if (!iceCandidateQueues.current[remoteId]) {
                iceCandidateQueues.current[remoteId] = []
            }

            // ICE Candidate Handler
            pc.onicecandidate = (ev) => {
                if (ev.candidate && socketRef.current) {
                    const payload: SignalPayload = {
                        from: socketRef.current.id,
                        to: remoteId,
                        signal: { candidate: ev.candidate },
                    }
                    socketRef.current.emit("signal", payload)
                }
            }

            pc.onconnectionstatechange = () => {
                console.log(`🔌 Connection state with ${remoteId}: ${pc.connectionState}`)
            }

            // Add canvas stream if available
            if (canvasStreamRef.current) {
                canvasStreamRef.current.getTracks().forEach((track) => {
                    console.log('📤 Adding existing canvas track to new peer:', track.kind)
                    pc.addTrack(track, canvasStreamRef.current!)
                })
            }

            if (isInitiator) {
                // Initiator erstellt DataChannel
                const dc = pc.createDataChannel("game")
                dataChannelsRef.current[remoteId] = dc
                setupDataChannel(dc, remoteId)
            } else {
                // Non-Initiator wartet auf DataChannel
                pc.ondatachannel = (event) => {
                    const dc = event.channel
                    dataChannelsRef.current[remoteId] = dc
                    setupDataChannel(dc, remoteId)
                }
            }

            return pc
        },
        [iceConfig, setupDataChannel]
    )

    // ──────────────────────────────────────────────────────────────────────────
    // 5) Signalisierungs-UseEffect
    useEffect(() => {
        const sock = io("http://localhost:3001")
        socketRef.current = sock

        // 5.1) On Connect
        sock.on("connect", () => {
            const selfId = sock.id
            setMyId(selfId)
            myIdRef.current = selfId
            console.log("✅ Signalisierungs-Socket verbunden, myId =", selfId)

            const defaultName = `Spieler-${selfId.substring(0, 4)}`
            const myPlayer: PlayerState = {
                id: selfId,
                name: defaultName,
                position: { x: 0, y: 0, z: 0 },
            }

            setPlayers(() => ({
                [selfId]: myPlayer,
            }))
        })

        // 5.2) Existing Peers
        sock.on("existingPeers", (peerIds: string[]) => {
            console.log("👥 Existing peers:", peerIds)
            peerIds.forEach((existingId) => {
                if (!sock.id || existingId === sock.id) return

                const isInitiator = shouldInitiate(sock.id, existingId)
                const pc = createPeerConnection(existingId, isInitiator)

                if (isInitiator) {
                    // Nur der Initiator erstellt ein Offer
                    pc.createOffer()
                        .then((offer) => pc.setLocalDescription(offer))
                        .then(() => {
                            if (pc.localDescription) {
                                const payload: SignalPayload = {
                                    from: sock.id,
                                    to: existingId,
                                    signal: { sdp: pc.localDescription },
                                }
                                sock.emit("signal", payload)
                            }
                        })
                        .catch((err) => console.error("Fehler createOffer:", err))
                }
            })
        })

        // 5.3) New Peer Joined
        sock.on("peer-joined", (newPeerId: string) => {
            if (!sock.id || newPeerId === sock.id) return
            console.log("➡️ Neuer Peer ist online:", newPeerId)

            const isInitiator = shouldInitiate(sock.id, newPeerId)
            const pc = createPeerConnection(newPeerId, isInitiator)

            if (isInitiator) {
                pc.createOffer()
                    .then((offer) => pc.setLocalDescription(offer))
                    .then(() => {
                        if (pc.localDescription) {
                            const payload: SignalPayload = {
                                from: sock.id,
                                to: newPeerId,
                                signal: { sdp: pc.localDescription },
                            }
                            sock.emit("signal", payload)
                        }
                    })
                    .catch((err) => console.error("Fehler createOffer:", err))
            }
        })

        // 5.4) Signal Handler
        sock.on("signal", async (payload: SignalPayload) => {
            const { from: remoteId, signal } = payload
            if (!sock.id || remoteId === sock.id) return

            let pc = peersRef.current[remoteId]
            if (!pc) {
                const isInitiator = shouldInitiate(sock.id, remoteId)
                pc = createPeerConnection(remoteId, isInitiator)
            }

            try {
                if (signal.sdp) {
                    const desc = new RTCSessionDescription(signal.sdp)

                    if (desc.type === "offer") {
                        console.log(`📥 Received offer from ${remoteId}, current state: ${pc.signalingState}`)
                        
                        // Handle offer more gracefully
                        if (pc.signalingState === "stable" && !pc.remoteDescription) {
                            // Normal case - we're ready to receive an offer
                            await pc.setRemoteDescription(desc)
                            const answer = await pc.createAnswer()
                            await pc.setLocalDescription(answer)

                            const payload2: SignalPayload = {
                                from: sock.id,
                                to: remoteId,
                                signal: { sdp: pc.localDescription },
                            }
                            sock.emit("signal", payload2)
                            console.log(`📤 Sent answer to ${remoteId}`)
                            
                            // Process any queued ICE candidates
                            await processQueuedIceCandidates(remoteId)
                            
                        } else if (pc.signalingState === "have-local-offer") {
                            // Glare condition - both peers sent offers simultaneously
                            console.log(`⚡ Glare condition with ${remoteId}, resolving...`)
                            
                            // Lower ID wins, higher ID restarts
                            if (sock.id > remoteId) {
                                console.log(`🔄 Restarting connection (we have higher ID)`)
                                pc.close()
                                delete peersRef.current[remoteId]
                                iceCandidateQueues.current[remoteId] = []
                                
                                // Create new connection as non-initiator
                                pc = createPeerConnection(remoteId, false)
                                await pc.setRemoteDescription(desc)
                                const answer = await pc.createAnswer()
                                await pc.setLocalDescription(answer)

                                const payload2: SignalPayload = {
                                    from: sock.id,
                                    to: remoteId,
                                    signal: { sdp: pc.localDescription },
                                }
                                sock.emit("signal", payload2)
                            } else {
                                console.log(`⏳ Ignoring offer (we have lower ID, remote peer should restart)`)
                            }
                        } else {
                            console.log(`⚠️ Ignoring offer - unexpected state: ${pc.signalingState}`)
                        }
                        
                    } else if (desc.type === "answer") {
                        console.log(`📥 Received answer from ${remoteId}, current state: ${pc.signalingState}`)
                        
                        if (pc.signalingState === "have-local-offer") {
                            await pc.setRemoteDescription(desc)
                            console.log(`✅ Connection established with ${remoteId}`)
                            
                            // Process any queued ICE candidates
                            await processQueuedIceCandidates(remoteId)
                        } else {
                            console.log(`⚠️ Ignoring answer - not waiting for one. State: ${pc.signalingState}`)
                        }
                    }
                }

                if (signal.candidate) {
                    // Queue ICE candidates if we don't have remote description yet
                    if (pc.remoteDescription) {
                        try {
                            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate))
                            console.log(`🧊 Added ICE candidate from ${remoteId}`)
                        } catch (err) {
                            console.error("Error adding ICE candidate:", err)
                        }
                    } else {
                        console.log(`📦 Queuing ICE candidate from ${remoteId} - no remote description yet`)
                        if (!iceCandidateQueues.current[remoteId]) {
                            iceCandidateQueues.current[remoteId] = []
                        }
                        iceCandidateQueues.current[remoteId].push(signal.candidate)
                    }
                }
            } catch (err) {
                console.error(`❌ Signal handling error with ${remoteId}:`, err, "- State:", pc.signalingState)
            }
        })

        // 5.5) Peer Left
        sock.on("peer-left", (leftId: string) => {
            console.log("⛔️ Peer hat die Verbindung getrennt:", leftId)

            const dc = dataChannelsRef.current[leftId]
            if (dc) {
                try {
                    dc.close()
                } catch {
                    /* ignore */
                }
                delete dataChannelsRef.current[leftId]
            }

            const pc = peersRef.current[leftId]
            if (pc) {
                try {
                    pc.close()
                } catch {
                    /* ignore */
                }
                delete peersRef.current[leftId]
            }

            // Clear ICE candidate queue
            delete iceCandidateQueues.current[leftId]

            setPlayers((prev) => {
                const copy = { ...prev }
                delete copy[leftId]
                return copy
            })
        })

        // Add beforeunload listener to handle page refresh/close
        const handleBeforeUnload = () => {
            if (myIdRef.current) {
                const disconnectMsg: ChannelMessage = {
                    type: "playerDisconnected",
                    id: myIdRef.current
                }
                Object.values(dataChannelsRef.current).forEach((dc) => {
                    if (dc.readyState === "open") {
                        try {
                            dc.send(JSON.stringify(disconnectMsg))
                        } catch {
                            /* ignore */
                        }
                    }
                })
            }
        }
        
        window.addEventListener('beforeunload', handleBeforeUnload)

        return () => {
            // Remove beforeunload listener
            window.removeEventListener('beforeunload', handleBeforeUnload)
            
            // Send disconnect message to all connected peers before cleanup
            handleBeforeUnload()
            
            sock.disconnect()
            // eslint-disable-next-line react-hooks/exhaustive-deps
            Object.values(dataChannelsRef.current).forEach((dc) => {
                try {
                    dc.close()
                } catch {
                    /* ignore */
                }
            })
            // eslint-disable-next-line react-hooks/exhaustive-deps
            Object.values(peersRef.current).forEach((pc) => {
                try {
                    pc.close()
                } catch {
                    /* ignore */
                }
            })
        }
    }, [shouldInitiate, createPeerConnection])

    // ──────────────────────────────────────────────────────────────────────────
    // 6) Position Broadcasting
    useEffect(() => {
        const interval = setInterval(() => {
            if (!myId) return
            const cameraEl = document.querySelector("#camera")
            if (!cameraEl) return
            const aframeEl = cameraEl as unknown as CameraElement
            const pos = aframeEl.getAttribute("position")
            if (!pos) return

            setPlayers((prev) => ({
                ...prev,
                [myId]: { ...prev[myId], position: pos },
            }))

            const movementMsg: ChannelMessage = {
                type: "playerMoved",
                id: myId,
                position: pos,
            }
            Object.values(dataChannelsRef.current).forEach((dc) => {
                if (dc.readyState === "open") {
                    dc.send(JSON.stringify(movementMsg))
                }
            })
        }, 50)
        return () => clearInterval(interval)
    }, [myId])

    // ──────────────────────────────────────────────────────────────────────────
    // 7) Debug Logging
    // useEffect(() => {
    //     console.log(
    //         "🎮 Players state updated:",
    //         Object.keys(players).map((id) => `${players[id]?.name} (${id.substring(0, 4)})`)
    //     )
    // }, [players])

    // ──────────────────────────────────────────────────────────────────────────
    // 8) Canvas Capture Setup
    const canvasStreamRef = useRef<MediaStream | null>(null)
    
    useEffect(() => {
        let cleanup: (() => void) | null = null

        const setupCanvasCapture = () => {
            const canvas = document.querySelector('canvas')
            console.log('🔍 Looking for canvas element...', canvas)
            
            if (!canvas) {
                console.error('Kein Canvas-Element gefunden!')
                return
            }

            console.log('📹 Canvas found, dimensions:', canvas.width, 'x', canvas.height)

            try {
                const stream = canvas.captureStream(30) // 30 FPS
                canvasStreamRef.current = stream
                console.log('🎥 Stream created:', stream)
                console.log('📊 Stream tracks:', stream.getTracks())

                // Add stream to existing peer connections
                Object.values(peersRef.current).forEach((pc) => {
                    stream.getTracks().forEach((track) => {
                        console.log('📤 Adding track to peer connection:', track.kind)
                        pc.addTrack(track, stream)
                    })
                })

                const video = document.createElement('video')
                video.autoplay = true
                video.muted = true // Important for autoplay
                video.playsInline = true
                video.srcObject = stream
                video.style.position = 'fixed'
                video.style.top = '10px'
                video.style.right = '10px'
                video.style.zIndex = '9999'
                video.style.width = '200px'
                video.style.height = 'auto'
                video.style.border = '2px solid red'
                video.style.backgroundColor = 'black'
                
                // Add event handlers
                video.onloadedmetadata = () => {
                    console.log('✅ Video metadata loaded')
                    video.play().catch(e => console.error('Video play error:', e))
                }
                
                video.onplay = () => {
                    console.log('▶️ Video started playing')
                }
                
                video.onerror = (e) => {
                    console.error('❌ Video error:', e)
                }

                document.body.appendChild(video)
                console.log('✅ Canvas capture preview created and added to DOM')

                cleanup = () => {
                    if (video.parentNode) {
                        document.body.removeChild(video)
                    }
                    stream.getTracks().forEach(track => track.stop())
                    canvasStreamRef.current = null
                }
            } catch (error) {
                console.error('Error setting up canvas capture:', error)
            }
        }

        // Use MutationObserver to watch for canvas element
        const observer = new MutationObserver(() => {
            const canvas = document.querySelector('canvas')
            if (canvas) {
                observer.disconnect()
                setupCanvasCapture()
            }
        })

        // Start observing
        observer.observe(document.body, {
            childList: true,
            subtree: true
        })

        // Also check immediately in case canvas already exists
        const canvas = document.querySelector('canvas')
        if (canvas) {
            observer.disconnect()
            setupCanvasCapture()
        }

        return () => {
            observer.disconnect()
            if (cleanup) {
                cleanup()
            }
        }
    }, [])

    // ──────────────────────────────────────────────────────────────────────────
    // 9) Name Change Handler
    const handleRename = (nameInput: string, setNameInput: Dispatch<SetStateAction<string>>) => {
        if (!nameInput.trim() || !myId) return
        const newName = nameInput.trim()

        setPlayers((prev) => ({
            ...prev,
            [myId]: { ...prev[myId]!, name: newName },
        }))

        const nameMsg: ChannelMessage = {
            type: "playerNameChange",
            id: myId,
            name: newName,
        }
        Object.values(dataChannelsRef.current).forEach((dc) => {
            if (dc.readyState === "open") {
                dc.send(JSON.stringify(nameMsg))
            }
        })

        setNameInput("")
    }

    // ──────────────────────────────────────────────────────────────────────────
    // 10) Render
    return (
        <>
            <UiPanel handleRename={handleRename} players={players} myId={myId} />
            <VrScene players={players} myId={myId} />
        </>
    )
}
