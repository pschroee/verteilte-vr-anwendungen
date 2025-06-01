/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from "react"
import { io, Socket } from "socket.io-client"
import "aframe"

type PlayerState = {
    id: string
    name: string
    position: { x: number; y: number; z: number }
}

const colors = ["red", "blue", "green", "orange", "purple", "yellow", "cyan"]
const getColorForId = (id: string) => {
    const hash = Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0)
    return colors[hash % colors.length]
}

const ClientServerClientPage: React.FC = () => {
    const [socket, setSocket] = useState<Socket>()
    const [players, setPlayers] = useState<Record<string, PlayerState>>({})
    const [myId, setMyId] = useState<string | null>(null)
    const [nameInput, setNameInput] = useState("")

    useEffect(() => {
        const sock = io("http://localhost:3000")
        setSocket(sock)

        sock.on("connect", () => {
            setMyId(sock.id ?? null)
        })

        sock.on("currentPlayers", (all: PlayerState[]) => {
            const map: Record<string, PlayerState> = {}
            all.forEach((p) => (map[p.id] = p))
            setPlayers(map)
        })

        sock.on("newPlayer", (p: PlayerState) => {
            setPlayers((prev) => ({ ...prev, [p.id]: p }))
        })

        sock.on("playerMoved", (p: PlayerState) => {
            setPlayers((prev) => ({ ...prev, [p.id]: p }))
        })

        sock.on("playerRenamed", (p: PlayerState) => {
            setPlayers((prev) => ({ ...prev, [p.id]: p }))
        })

        sock.on("playerDisconnected", (id: string) => {
            setPlayers((prev) => {
                const copy = { ...prev }
                delete copy[id]
                return copy
            })
        })

        return () => {
            sock.disconnect()
        }
    }, [])

    useEffect(() => {
        const sendPosition = () => {
            const cameraEl = document.querySelector("#camera")
            if (cameraEl && socket) {
                const pos = (cameraEl as any).getAttribute("position")
                socket.emit("playerMovement", pos)
            }
        }
        const interval = setInterval(sendPosition, 50)
        return () => clearInterval(interval)
    }, [socket])

    const teleportToPlayer = (id: string) => {
        const target = players[id]
        const camera = document.querySelector("#camera")
        if (camera && target) {
            ;(camera as any).setAttribute("position", {
                x: target.position.x,
                y: 1.6,
                z: target.position.z + 1,
            })
        }
    }

    const handleRename = () => {
        if (nameInput.trim() && socket) {
            socket.emit("playerNameChange", nameInput.trim())
            setNameInput("")
        }
    }

    const myPlayer = myId ? players[myId] : null

    return (
        <>
            {/* UI Panel */}
            <div
                style={{
                    position: "absolute",
                    top: 10,
                    left: 10,
                    background: "rgba(255,255,255,0.95)",
                    padding: "12px",
                    borderRadius: "8px",
                    zIndex: 1000,
                    width: "240px",
                    fontFamily: "sans-serif",
                }}
            >
                <div style={{ marginBottom: "10px" }}>
                    <strong>Dein Name:</strong>
                    <br />
                    <span>{myPlayer?.name ?? "..."}</span>
                </div>

                <div style={{ marginBottom: "10px" }}>
                    <strong>Name ändern:</strong>
                    <input
                        type="text"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        placeholder="Neuer Name"
                        style={{ width: "100%", marginTop: 4 }}
                    />
                    <button onClick={handleRename} style={{ width: "100%", marginTop: 6 }}>
                        Speichern
                    </button>
                </div>

                <hr />

                <strong>Teleport zu:</strong>
                <ul style={{ listStyle: "none", padding: 0 }}>
                    {Object.values(players)
                        .filter((p) => p.id !== myId)
                        .map((p) => (
                            <li key={p.id}>
                                <button onClick={() => teleportToPlayer(p.id)} style={{ width: "100%" }}>
                                    {p.name}
                                </button>
                            </li>
                        ))}
                </ul>
            </div>

            {/* VR Szene */}
            <a-scene>
                <a-sky color="#ECECEC" />
                <a-camera id="camera" position="0 1.6 0" />

                {/* Andere Spieler */}
                {Object.values(players)
                    .filter((p) => p.id !== myId)
                    .map((p) => {
                        const color = getColorForId(p.id)
                        return (
                            <a-entity
                                key={`${p.id}-${p.name}`}
                                position={`${p.position.x} ${p.position.y} ${p.position.z}`}
                            >
                                <a-box color={color} depth="0.5" height="0.5" width="0.5" />
                                <a-text value={p.name} align="center" color="black" position="0 0.6 0" scale="1 1 1" />
                            </a-entity>
                        )
                    })}
            </a-scene>
        </>
    )
}

export default ClientServerClientPage
