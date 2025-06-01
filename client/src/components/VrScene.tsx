import type { Players } from "../types"

type Props = {
    players: Players
    myId: string | null
}

const colors = ["red", "blue", "green", "orange", "purple", "yellow", "cyan"]
const getColorForId = (id: string) => {
    const hash = Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0)
    return colors[hash % colors.length]
}

export default function VrScene({ players, myId }: Props) {
    return (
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
    )
}
