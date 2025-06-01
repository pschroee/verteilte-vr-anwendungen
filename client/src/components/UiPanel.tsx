import { useState, type Dispatch, type SetStateAction } from "react"
import type { Players } from "../types"

type Props = {
    handleRename: (nameInput: string, setNameInput: Dispatch<SetStateAction<string>>) => void
    players: Players
    myId: string | null
}

export default function UiPanel({ handleRename, players, myId }: Props) {
    const [nameInput, setNameInput] = useState("")
    const myPlayer = myId ? players[myId] : null

    const teleportToPlayer = (id: string) => {
        const target = players[id]
        const camera = document.querySelector("#camera")
        if (camera && target) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ;(camera as any).setAttribute("position", {
                x: target.position.x,
                y: 1.6,
                z: target.position.z + 1,
            })
        }
    }

    return (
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
                <button onClick={() => handleRename(nameInput, setNameInput)} style={{ width: "100%", marginTop: 6 }}>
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
    )
}
