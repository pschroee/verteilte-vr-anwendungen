import { useEffect, useState, useRef, useMemo, useCallback, type Dispatch, type SetStateAction } from "react"
import io from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

// A) Interface für A-Frame-Kamera
interface CameraElement {
    getAttribute: <T extends { x: number; y: number; z: number }>(name: string) => T | null
}

interface AFrameSceneEl extends HTMLElement {
    hasLoaded: boolean
    canvas: HTMLCanvasElement | null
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
    const canvasStreamRef = useRef<MediaStream | null>(null)

    // Capture the A-Frame canvas stream once the scene is loaded
    useEffect(() => {
        const scene = document.querySelector('a-scene') as AFrameSceneEl | null
        if (!scene) return

        const handleLoaded = () => {
            const canvas: HTMLCanvasElement | null = scene.canvas
            if (canvas && canvas.captureStream) {
                canvasStreamRef.current = canvas.captureStream()
            }
        }

        if (scene.hasLoaded) {
            handleLoaded()
        } else {
            scene.addEventListener('loaded', handleLoaded)
        }

        return () => {
            scene.removeEventListener('loaded', handleLoaded)
            canvasStreamRef.current?.getTracks().forEach((t) => t.stop())
        }
    }, [])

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

            // Add canvas stream tracks if available
            const canvasStream = canvasStreamRef.current
            if (canvasStream) {
                canvasStream.getTracks().forEach((t) => pc.addTrack(t, canvasStream))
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
                        // Nur setzen wenn wir noch nicht im stable state sind oder kein remote description haben
                        if (pc.signalingState !== "stable" || !pc.remoteDescription) {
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
                            console.log("⚠️ Ignoring offer - already in stable state with", remoteId)
                        }
                    } else if (desc.type === "answer") {
                        // Nur setzen wenn wir auf eine Answer warten (have-local-offer state)
                        if (pc.signalingState === "have-local-offer") {
                            await pc.setRemoteDescription(desc)
                        } else {
                            console.log(
                                "⚠️ Ignoring answer - not in have-local-offer state with",
                                remoteId,
                                "current state:",
                                pc.signalingState
                            )
                        }
                    }
                }

                if (signal.candidate) {
                    // ICE Candidates nur hinzufügen wenn wir eine remote description haben
                    if (pc.remoteDescription) {
                        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate))
                    } else {
                        console.log("⚠️ Queuing ICE candidate - no remote description yet")
                        // Für bessere Stabilität könnten wir die candidates queuen und später hinzufügen
                    }
                }
            } catch (err) {
                console.error("Fehler bei signal handling:", err, "- Signaling state:", pc.signalingState)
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

            setPlayers((prev) => {
                const copy = { ...prev }
                delete copy[leftId]
                return copy
            })
        })

        return () => {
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
            canvasStreamRef.current?.getTracks().forEach((t) => t.stop())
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
    // 8) Name Change Handler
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
    // 9) Render
    return (
        <>
            <UiPanel handleRename={handleRename} players={players} myId={myId} />
            <VrScene players={players} myId={myId} />
        </>
    )
}
