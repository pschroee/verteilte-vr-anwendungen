export type PlayerState = {
    id: string
    name: string
    position: { x: number; y: number; z: number }
}

export type Players = Record<string, PlayerState>
