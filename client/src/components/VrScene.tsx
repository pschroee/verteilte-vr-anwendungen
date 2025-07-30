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
        <a-scene background="color: #AAEEEE">
            {/* Simplified lighting */}
            <a-light type="ambient" color="#808080" />

            {/* Camera with controls */}
            <a-camera 
                id="camera" 
                position="0 1.6 3"
                look-controls="enabled: true"
                wasd-controls="enabled: true"
            />

            {/* Ground plane */}
            <a-plane 
                position="0 0 0" 
                rotation="-90 0 0" 
                width="20" 
                height="20" 
                color="#7BC8A4"
            />

            {/* Welcome text */}
            <a-text 
                value="Welcome to VR World!" 
                position="0 3 -4" 
                align="center" 
                color="#000"
                scale="2 2 2"
            />

            {/* Other players */}
            {Object.values(players)
                .filter((p) => p.id !== myId)
                .map((p) => {
                    const color = getColorForId(p.id)
                    return (
                        <a-entity
                            key={`${p.id}-${p.name}`}
                            position={`${p.position.x} 0.25 ${p.position.z}`}
                        >
                            <a-box 
                                color={color} 
                                depth="0.5" 
                                height="0.5" 
                                width="0.5"
                                position="0 0 0"
                            />
                            <a-text 
                                value={p.name} 
                                align="center" 
                                color="black" 
                                position="0 0.6 0" 
                                scale="1 1 1"
                                billboard="true"
                            />
                        </a-entity>
                    )
                })}
        </a-scene>
    )
}
