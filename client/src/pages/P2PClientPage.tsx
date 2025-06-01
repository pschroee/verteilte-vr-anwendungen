// src/pages/ClientP2PClientPage.tsx
import { useEffect, useState, useRef, useMemo, useCallback, type Dispatch, type SetStateAction } from "react"
import io from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

// A) Interface für A-Frame-Kamera
interface CameraElement {
    getAttribute: <T extends { x: number; y: number; z: number }>(name: string) => T | null
}

// B) Eure Channel-Nachrichten-Typen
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

    // ──────────────────────────────────────────────────────────────────────────
    // 1) ICE-Konfiguration einmalig mit useMemo
    const iceConfig = useMemo<RTCConfiguration>(
        () => ({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }),
        []
    )

    // ──────────────────────────────────────────────────────────────────────────
    // 2) DataChannel-Initialisierung (useCallback, Referenz bleibt stabil)
    const setupDataChannel = useCallback(
        (dc: RTCDataChannel, peerId: string) => {
            dc.onopen = () => {
                console.log("📬 DataChannel open zu Peer", peerId)
                // Sobald offen: kompletten State senden
                const fullStateMsg: ChannelMessage = {
                    type: "fullState",
                    players: players,
                }
                dc.send(JSON.stringify(fullStateMsg))

                // Darüber hinaus melden wir uns selbst als "newPlayer", damit
                // der neue Peer direkt weiß, dass wir existieren.
                if (myId && players[myId]) {
                    const newPlayerMsg: ChannelMessage = {
                        type: "newPlayer",
                        player: players[myId]!,
                    }
                    dc.send(JSON.stringify(newPlayerMsg))
                }
            }
            dc.onmessage = (ev) => {
                try {
                    const msg: ChannelMessage = JSON.parse(ev.data)
                    switch (msg.type) {
                        case "fullState":
                            setPlayers((prev) => {
                                const merged: Players = { ...prev }
                                Object.values(msg.players).forEach((p) => {
                                    merged[p.id] = p
                                })
                                return merged
                            })
                            break
                        case "newPlayer":
                            setPlayers((prev) => ({
                                ...prev,
                                [msg.player.id]: msg.player,
                            }))
                            break
                        case "playerMoved":
                            setPlayers((prev) => ({
                                ...prev,
                                [msg.id]: {
                                    ...prev[msg.id],
                                    position: msg.position,
                                },
                            }))
                            break
                        case "playerNameChange":
                            setPlayers((prev) => ({
                                ...prev,
                                [msg.id]: {
                                    ...prev[msg.id],
                                    name: msg.name,
                                },
                            }))
                            break
                        case "playerDisconnected":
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
                    console.warn("Fehler beim Parsen der Channel-Message:", e)
                }
            }
        },
        [players, myId]
    )

    // ──────────────────────────────────────────────────────────────────────────
    // 3) Signalisierungs-UseEffect → **nur einmal** ausführen
    useEffect(() => {
        const sock = io("http://localhost:3001") // Signal-Server

        sock.on("connect", () => {
            const id = sock.id
            console.log("✅ Signalisierungs-Socket verbunden, myId =", id)
            setMyId(id)

            // Default-Namen anhand der ID setzen, z.B. "Spieler-xxxx"
            const defaultName = `Spieler-${id.substring(0, 4)}`

            // Default-Eintrag für uns selbst mit korrektem Namen
            setPlayers((prev) => ({
                ...prev,
                [id]: {
                    id,
                    name: defaultName,
                    position: { x: 0, y: 0, z: 0 },
                },
            }))

            // Sobald wir unserem eigenen Eintrag haben, teilen wir ihn über alle
            // bestehenden DataChannels (falls schon welche existieren).
            const newPlayerMsg: ChannelMessage = {
                type: "newPlayer",
                player: { id, name: defaultName, position: { x: 0, y: 0, z: 0 } },
            }
            Object.values(dataChannelsRef.current).forEach((dc) => {
                if (dc.readyState === "open") {
                    dc.send(JSON.stringify(newPlayerMsg))
                }
            })
        })

        // 3.1) Ein neuer Peer beigetreten
        sock.on("peer-joined", (newPeerId: string) => {
            if (!myId || newPeerId === myId) return
            console.log("➡️ Neuer Peer ist online:", newPeerId)

            // a) Neue RTCPeerConnection erstellen
            const pc = new RTCPeerConnection(iceConfig)
            peersRef.current[newPeerId] = pc

            // b) DataChannel erstellen und einrichten
            const dc = pc.createDataChannel("game")
            dataChannelsRef.current[newPeerId] = dc
            setupDataChannel(dc, newPeerId)

            // c) ICE-Candidate-Handler: Candidate an Peer schicken
            pc.onicecandidate = (ev) => {
                if (ev.candidate && myId) {
                    const payload: SignalPayload = {
                        from: myId,
                        to: newPeerId,
                        signal: { candidate: ev.candidate },
                    }
                    sock.emit("signal", payload)
                }
            }

            // d) Offer erstellen und senden
            pc.createOffer()
                .then((offer) => pc.setLocalDescription(offer))
                .then(() => {
                    if (pc.localDescription && myId) {
                        const payload: SignalPayload = {
                            from: myId,
                            to: newPeerId,
                            signal: { sdp: pc.localDescription },
                        }
                        sock.emit("signal", payload)
                    }
                })
                .catch((err) => console.error("Fehler createOffer:", err))
        })

        // 3.2) Empfang von Signalisierungsnachrichten (SDP/ICE)
        sock.on("signal", (payload: SignalPayload) => {
            const { from: remoteId, signal } = payload
            if (!myId || remoteId === myId) return

            let pc = peersRef.current[remoteId]
            if (!pc) {
                // a) Neue PeerConnection erstellen (Antwortseite)
                pc = new RTCPeerConnection(iceConfig)
                peersRef.current[remoteId] = pc

                // b) Wenn der Remote-Peer uns einen DataChannel gibt, einrichten
                pc.ondatachannel = (event) => {
                    const dc = event.channel
                    dataChannelsRef.current[remoteId] = dc
                    setupDataChannel(dc, remoteId)
                }

                // c) ICE-Candidate-Handler (Antwortseite)
                pc.onicecandidate = (ev) => {
                    if (ev.candidate && myId) {
                        const payload2: SignalPayload = {
                            from: myId,
                            to: remoteId,
                            signal: { candidate: ev.candidate },
                        }
                        sock.emit("signal", payload2)
                    }
                }
            }

            // d) SDP (Offer/Answer) verarbeiten
            if (signal.sdp) {
                const desc = new RTCSessionDescription(signal.sdp)
                pc.setRemoteDescription(desc).then(() => {
                    if (desc.type === "offer" && myId) {
                        // Wenn es ein Offer ist, erzeugen wir hier die Answer
                        pc.createAnswer()
                            .then((answer) => pc.setLocalDescription(answer))
                            .then(() => {
                                if (pc.localDescription) {
                                    const payload2: SignalPayload = {
                                        from: myId,
                                        to: remoteId,
                                        signal: { sdp: pc.localDescription },
                                    }
                                    sock.emit("signal", payload2)
                                }
                            })
                            .catch((err) => console.error("Fehler createAnswer:", err))
                    }
                })
            }

            // e) ICE-Candidate hinzufügen
            if (signal.candidate) {
                pc.addIceCandidate(new RTCIceCandidate(signal.candidate)).catch((e) =>
                    console.warn("addIceCandidate fehlgeschlagen:", e)
                )
            }
        })

        // 3.3) Peer hat die Verbindung getrennt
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
            const pcLeft = peersRef.current[leftId]
            if (pcLeft) {
                try {
                    pcLeft.close()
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

        // Cachen für Cleanup
        const dataChannelsSnapshot = dataChannelsRef.current
        const peersSnapshot = peersRef.current

        return () => {
            sock.disconnect()
            Object.values(dataChannelsSnapshot).forEach((dc) => {
                try {
                    dc.close()
                } catch {
                    /* ignore */
                }
            })
            Object.values(peersSnapshot).forEach((pc) => {
                try {
                    pc.close()
                } catch {
                    /* ignore */
                }
            })
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []) // **nur einmal beim Mount aufrufen**

    // ──────────────────────────────────────────────────────────────────────────
    // 4) Alle 50 ms eigenen Standort via DataChannel schicken
    useEffect(() => {
        const interval = setInterval(() => {
            if (!myId) return
            const cameraEl = document.querySelector("#camera")
            if (!cameraEl) return
            const aframeEl = cameraEl as unknown as CameraElement
            const pos = aframeEl.getAttribute("position")
            if (!pos) return

            // Lokalen State optimieren
            setPlayers((prev) => ({
                ...prev,
                [myId]: { ...prev[myId], position: pos },
            }))

            // Nachricht bauen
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
    // 5) Namensänderung via UiPanel
    const handleRename = (nameInput: string, setNameInput: Dispatch<SetStateAction<string>>) => {
        if (!nameInput.trim() || !myId) return
        const newName = nameInput.trim()
        // Lokalen State updaten
        setPlayers((prev) => ({
            ...prev,
            [myId]: { ...prev[myId]!, name: newName },
        }))
        // Nachricht bauen
        const nameMsg: ChannelMessage = {
            type: "playerNameChange",
            id: myId,
            name: newName,
        }
        // An alle offenen DataChannels versenden
        Object.values(dataChannelsRef.current).forEach((dc) => {
            if (dc.readyState === "open") dc.send(JSON.stringify(nameMsg))
        })
        setNameInput("")
    }

    // ──────────────────────────────────────────────────────────────────────────
    // 6) Rendern
    return (
        <>
            <UiPanel handleRename={handleRename} players={players} myId={myId} />
            <VrScene players={players} myId={myId} />
        </>
    )
}
