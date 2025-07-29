import { useEffect, useState, useRef, type Dispatch, type SetStateAction } from "react"
import io from "socket.io-client"
import type { PlayerState, Players } from "../types"
import UiPanel from "../components/UiPanel"
import VrScene from "../components/VrScene"

export default function ClientServerClientPage() {
    const [socket, setSocket] = useState<SocketIOClient.Socket>()
    const [players, setPlayers] = useState<Players>({})
    const [myId, setMyId] = useState<string | null>(null)
    const canvasStreamRef = useRef<MediaStream | null>(null)

    useEffect(() => {
        const sock = io("http://localhost:3000")
        setSocket(sock)

        sock.on("connect", () => {
            setMyId(sock.id ?? null)
            // Register as a player
            sock.emit("registerAsPlayer")
            console.log("🎮 Registered as player:", sock.id)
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

    // Canvas Capture Setup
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

                let frameInterval: number | null = null

                // Send stream data to server via socket (client-server approach)
                if (socket && myId) {
                    socket.emit('videoStreamStart', { playerId: myId })
                    console.log('📤 Notified server about video stream start')
                    
                    // Start capturing and sending frames - FIXED FOR WEBGL
                    const sendFrames = () => {
                        if (!canvasStreamRef.current || !socket) return
                        
                        try {
                            // Get the video track from the canvas stream
                            const videoTrack = canvasStreamRef.current.getVideoTracks()[0]
                            if (!videoTrack) {
                                console.warn('No video track available from canvas stream')
                                return
                            }
                            
                            // Create ImageCapture to get actual frame data
                            // eslint-disable-next-line @typescript-eslint/no-explicit-any
                            const imageCapture = new (window as any).ImageCapture(videoTrack)
                            imageCapture.grabFrame()
                                .then((imageBitmap: ImageBitmap) => {
                                    // Create temporary canvas to convert frame
                                    const tempCanvas = document.createElement('canvas')
                                    const tempCtx = tempCanvas.getContext('2d')
                                    
                                    if (tempCtx) {
                                        tempCanvas.width = Math.min(imageBitmap.width, 640)
                                        tempCanvas.height = Math.min(imageBitmap.height, 480)
                                        
                                        // Draw the actual frame from the video stream
                                        tempCtx.drawImage(imageBitmap, 0, 0, tempCanvas.width, tempCanvas.height)
                                        
                                        // Convert to JPEG data
                                        tempCanvas.toBlob((blob) => {
                                            if (blob && socket && myId) {
                                                blob.arrayBuffer().then(arrayBuffer => {
                                                    socket.emit('videoStreamData', {
                                                        playerId: myId,
                                                        chunk: arrayBuffer,
                                                        metadata: {
                                                            width: tempCanvas.width,
                                                            height: tempCanvas.height,
                                                            timestamp: Date.now(),
                                                            format: 'jpeg'
                                                        }
                                                    })
                                                })
                                            }
                                        }, 'image/jpeg', 0.8)
                                        
                                        // Clean up ImageBitmap
                                        imageBitmap.close()
                                    }
                                })
                                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                .catch((error: any) => {
                                    // Reduce error spam in headless/testing environments
                                    if (Math.random() < 0.01) { // Only log 1% of errors
                                        console.warn('Frame grabbing failed (headless mode):', error.message)
                                    }
                                    // Fallback to canvas drawImage if ImageCapture fails
                                    const tempCanvas = document.createElement('canvas')
                                    const tempCtx = tempCanvas.getContext('2d')
                                    
                                    if (tempCtx && canvas) {
                                        tempCanvas.width = Math.min(canvas.width, 640)
                                        tempCanvas.height = Math.min(canvas.height, 480)
                                        tempCtx.drawImage(canvas, 0, 0, tempCanvas.width, tempCanvas.height)
                                        
                                        tempCanvas.toBlob((blob) => {
                                            if (blob && socket && myId) {
                                                blob.arrayBuffer().then(arrayBuffer => {
                                                    socket.emit('videoStreamData', {
                                                        playerId: myId,
                                                        chunk: arrayBuffer,
                                                        metadata: {
                                                            width: tempCanvas.width,
                                                            height: tempCanvas.height,
                                                            timestamp: Date.now(),
                                                            format: 'jpeg'
                                                        }
                                                    })
                                                })
                                            }
                                        }, 'image/jpeg', 0.8)
                                    }
                                })
                        } catch (error) {
                            console.error('Error capturing frame:', error)
                        }
                    }
                    
                    // Send frames at 30 FPS as requested
                    frameInterval = setInterval(sendFrames, 33) // 30 FPS
                    
                    // Send first frame immediately
                    sendFrames()
                }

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
                    if (frameInterval) {
                        clearInterval(frameInterval)
                    }
                    if (video.parentNode) {
                        document.body.removeChild(video)
                    }
                    stream.getTracks().forEach(track => track.stop())
                    canvasStreamRef.current = null
                    
                    // Notify server that stream stopped
                    if (socket && myId) {
                        socket.emit('videoStreamStop', { playerId: myId })
                    }
                }
            } catch (error) {
                console.error('Error setting up canvas capture:', error)
            }
        }

        // Use MutationObserver to watch for canvas element
        const observer = new MutationObserver(() => {
            const canvas = document.querySelector('canvas')
            if (canvas && socket && myId) {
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
        if (canvas && socket && myId) {
            observer.disconnect()
            setupCanvasCapture()
        }

        return () => {
            observer.disconnect()
            if (cleanup) {
                cleanup()
            }
        }
    }, [socket, myId])

    const handleRename = (nameInput: string, setNameInput: Dispatch<SetStateAction<string>>) => {
        if (nameInput.trim() && socket) {
            socket.emit("playerNameChange", nameInput.trim())
            setNameInput("")
        }
    }

    return (
        <>
            <UiPanel handleRename={handleRename} players={players} myId={myId} />
            <VrScene players={players} myId={myId} />
        </>
    )
}
