import { useEffect, useState } from "react"
import { io, Socket } from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

export default function ClientServerClientPage() {
    const [socket, setSocket] = useState<Socket>()
    const [players, setPlayers] = useState<Players>({})
    const [myId, setMyId] = useState<string | null>(null)
    const [nameInput, setNameInput] = useState("")

    useEffect(() => {
        const sock = io("http://localhost:3000")
        setSocket(sock)

        sock.on("connect", () => {
            setMyId(sock.id ?? null)
        })

        sock.on("currentPlayers", (all: PlayerState[]) => {
            const map: Players = {}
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
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const pos = (cameraEl as any).getAttribute("position")
                socket.emit("playerMovement", pos)
            }
        }
        const interval = setInterval(sendPosition, 50)
        return () => clearInterval(interval)
    }, [socket])

    const handleRename = () => {
        if (nameInput.trim() && socket) {
            socket.emit("playerNameChange", nameInput.trim())
            setNameInput("")
        }
    }

    return (
        <>
            <UiPanel
                handleRename={handleRename}
                players={players}
                myId={myId}
                nameInput={nameInput}
                setNameInput={setNameInput}
            />

            <VrScene players={players} myId={myId} />
        </>
    )
}
