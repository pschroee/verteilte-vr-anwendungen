import { Link } from "wouter"

export default function HomePage() {
    return (
        <div style={{ fontSize: 24 }}>
            <h1 style={{ marginTop: 0, marginBottom: 6 }}>Home Page</h1>
            <Link to="/clientserver-client">Client-Server Client</Link>
        </div>
    )
}
