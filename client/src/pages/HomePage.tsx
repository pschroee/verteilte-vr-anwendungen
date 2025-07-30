import { Link } from "wouter"

export default function HomePage() {
    return (
        <div style={{ fontSize: 24 }}>
            <h1 style={{ marginTop: 0, marginBottom: 6 }}>Home Page</h1>
            
            <h2 style={{ marginTop: 30, marginBottom: 10 }}>P2P Architecture</h2>
            <div>
                <Link to="/p2p-client">P2P Client</Link>
            </div>
            <div>
                <Link to="/p2p-video">P2P Video - Player List</Link>
            </div>
            
            <h2 style={{ marginTop: 30, marginBottom: 10 }}>Client-Server Architecture</h2>
            <div>
                <Link to="/clientserver-client">ClientServer Client</Link>
            </div>
            <div>
                <Link to="/clientserver-video">ClientServer Video - Player List</Link>
            </div>
        </div>
    )
}
