import { useEffect, useRef, useState } from "react"
import io from "socket.io-client"

interface SignalPayload {
    from: string
    to: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    signal: any
}

export default function P2PVideoPage() {
    const [streams, setStreams] = useState<Record<string, MediaStream>>({})
    const socketRef = useRef<ReturnType<typeof io> | null>(null)
    const peersRef = useRef<Record<string, RTCPeerConnection>>({})

    useEffect(() => {
        let localStream: MediaStream | null = null
        const start = async () => {
            const canvas = document.querySelector(
                "a-scene canvas"
            ) as HTMLCanvasElement | null
            if (canvas && canvas.captureStream) {
                localStream = canvas.captureStream()
                setStreams((prev) => ({ ...prev, local: localStream! }))
            }

            const sock = io("http://localhost:3001")
            socketRef.current = sock

            const iceConfig: RTCConfiguration = {
                iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
            }

            const createPeerConnection = (remoteId: string, initiator: boolean) => {
                const pc = new RTCPeerConnection(iceConfig)
                peersRef.current[remoteId] = pc

                if (localStream) {
                    localStream.getTracks().forEach((t) =>
                        pc.addTrack(t, localStream!)
                    )
                }

                pc.ontrack = (ev) => {
                    const [stream] = ev.streams
                    if (stream) {
                        setStreams((prev) => ({ ...prev, [remoteId]: stream }))
                    }
                }

                pc.onicecandidate = (ev) => {
                    if (ev.candidate && sock.id) {
                        const payload: SignalPayload = {
                            from: sock.id,
                            to: remoteId,
                            signal: { candidate: ev.candidate },
                        }
                        sock.emit("signal", payload)
                    }
                }

                if (initiator) {
                    pc.onnegotiationneeded = async () => {
                        try {
                            const offer = await pc.createOffer()
                            await pc.setLocalDescription(offer)
                            if (pc.localDescription) {
                                const payload: SignalPayload = {
                                    from: sock.id!,
                                    to: remoteId,
                                    signal: { sdp: pc.localDescription },
                                }
                                sock.emit("signal", payload)
                            }
                        } catch (err) {
                            console.error("createOffer error", err)
                        }
                    }
                }

                return pc
            }

            sock.on("connect", () => {
                console.log("connected", sock.id)
            })

            sock.on("existingPeers", (peerIds: string[]) => {
                peerIds.forEach((id) => {
                    if (sock.id && id !== sock.id) {
                        const initiator = sock.id < id
                        const pc = createPeerConnection(id, initiator)
                        if (initiator) {
                            pc
                                .createOffer()
                                .then((offer) => pc.setLocalDescription(offer))
                                .then(() => {
                                    if (pc.localDescription) {
                                        const payload: SignalPayload = {
                                            from: sock.id!,
                                            to: id,
                                            signal: { sdp: pc.localDescription },
                                        }
                                        sock.emit("signal", payload)
                                    }
                                })
                                .catch((err) => console.error("createOffer error", err))
                        }
                    }
                })
            })

            sock.on("peer-joined", (id: string) => {
                if (sock.id && id !== sock.id) {
                    const initiator = sock.id < id
                    const pc = createPeerConnection(id, initiator)
                    if (initiator) {
                        pc
                            .createOffer()
                            .then((offer) => pc.setLocalDescription(offer))
                            .then(() => {
                                if (pc.localDescription) {
                                    const payload: SignalPayload = {
                                        from: sock.id!,
                                        to: id,
                                        signal: { sdp: pc.localDescription },
                                    }
                                    sock.emit("signal", payload)
                                }
                            })
                            .catch((err) => console.error("createOffer error", err))
                    }
                }
            })

            sock.on("signal", async (payload: SignalPayload) => {
                const { from: remoteId, signal } = payload
                if (!sock.id || remoteId === sock.id) return

                let pc = peersRef.current[remoteId]
                if (!pc) {
                    const initiator = sock.id < remoteId
                    pc = createPeerConnection(remoteId, initiator)
                }

                try {
                    if (signal.sdp) {
                        const desc = new RTCSessionDescription(signal.sdp)
                        if (desc.type === "offer") {
                            await pc.setRemoteDescription(desc)
                            const answer = await pc.createAnswer()
                            await pc.setLocalDescription(answer)
                            if (pc.localDescription) {
                                const ansPayload: SignalPayload = {
                                    from: sock.id,
                                    to: remoteId,
                                    signal: { sdp: pc.localDescription },
                                }
                                sock.emit("signal", ansPayload)
                            }
                        } else if (desc.type === "answer") {
                            await pc.setRemoteDescription(desc)
                        }
                    }
                    if (signal.candidate) {
                        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate))
                    }
                } catch (err) {
                    console.error("signal error", err)
                }
            })

            sock.on("peer-left", (id: string) => {
                const pc = peersRef.current[id]
                if (pc) {
                    pc.close()
                    delete peersRef.current[id]
                }
                setStreams((prev) => {
                    const copy = { ...prev }
                    delete copy[id]
                    return copy
                })
            })
        }

        start()

        const pcsAtCleanup = peersRef.current
        return () => {
            const sock = socketRef.current
            if (sock) sock.disconnect()
            Object.values(pcsAtCleanup).forEach((pc) => pc.close())
            localStream?.getTracks().forEach((t) => t.stop())
        }
    }, [])

    return (
        <div>
            <h1>P2P Video Chat</h1>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {Object.entries(streams).map(([id, stream]) => (
                    <video
                        key={id}
                        style={{ width: 240 }}
                        autoPlay
                        playsInline
                        ref={(el) => {
                            if (el && stream) {
                                el.srcObject = stream
                            }
                        }}
                    />
                ))}
            </div>
        </div>
    )
}
