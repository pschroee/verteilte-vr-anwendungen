import { Link } from "wouter"

export default function HomePage() {
    return (
        <div style={{ fontSize: 24 }}>
            <h1 style={{ marginTop: 0, marginBottom: 6 }}>Home Page</h1>
            <div>
                <Link to="/p2p-client">P2P Client</Link>
            </div>
            <div>
                <Link to="/p2p-video">P2P Video - Player List</Link>
            </div>
            <div>
                <Link to="/clientserver-client">Client-Server Client</Link>
            </div>
            <div>
                <Link to="/clientserver-video">Client-Server Video - Player List</Link>
            </div>
        </div>
    )
}
