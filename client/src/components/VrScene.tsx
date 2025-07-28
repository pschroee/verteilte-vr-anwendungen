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
            {/* Lighting */}
            <a-light type="ambient" color="#404040" />
            <a-light type="point" position="0 10 0" color="#FFF" intensity="2" />
            <a-light type="directional" position="-1 1 1" color="#FFF" intensity="1" />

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
                shadow="receive: true"
            />

            {/* Example scene objects */}
            <a-box 
                position="-1 0.5 -3" 
                rotation="0 45 0" 
                color="#4CC3D9"
                shadow="cast: true; receive: true"
            />
            
            <a-sphere 
                position="0 1.25 -5" 
                radius="1.25" 
                color="#EF2D5E"
                shadow="cast: true; receive: true"
            />
            
            <a-cylinder 
                position="1 0.75 -3" 
                radius="0.5" 
                height="1.5" 
                color="#FFC65D"
                shadow="cast: true; receive: true"
            />
            
            <a-cone 
                position="-2 1 -5" 
                radius-bottom="1" 
                radius-top="0.1" 
                height="2" 
                color="#FF6B6B"
                shadow="cast: true; receive: true"
            />

            {/* Decorative objects */}
            <a-torus 
                position="2 1 -4" 
                color="#43A047" 
                radius="0.3" 
                radius-tubular="0.1"
                shadow="cast: true; receive: true"
            />

            <a-dodecahedron 
                position="-3 1.5 -4" 
                radius="0.5" 
                color="#9C27B0"
                shadow="cast: true; receive: true"
            />

            {/* Text labels */}
            <a-text 
                value="Welcome to VR World!" 
                position="0 3 -4" 
                align="center" 
                color="#000"
                scale="2 2 2"
            />

            <a-text 
                value="Move around with WASD keys" 
                position="0 0.1 -2" 
                align="center" 
                color="#333"
                scale="0.8 0.8 0.8"
            />

            {/* Animated ring */}
            <a-ring
                position="0 2 -6"
                radius-inner="0.5"
                radius-outer="1"
                color="#FF9800"
                animation="property: rotation; to: 0 360 0; loop: true; dur: 10000"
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
                                shadow="cast: true; receive: true"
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
