import { Route, Switch } from "wouter"
import HomePage from "./pages/HomePage"
import "aframe"
import P2PClientPage from "./pages/P2PClientPage"
import P2PVideoPage from "./pages/P2PVideoPage"
import ClientServerClientPage from "./pages/ClientServerClientPage"
import ClientServerVideoPage from "./pages/ClientServerVideoPage"

export default function App() {
    return (
        <Switch>
            <Route path="/" component={HomePage} />
            <Route path="/p2p-client" component={P2PClientPage} />
            <Route path="/p2p-video" component={P2PVideoPage} />
            <Route path="/clientserver-client" component={ClientServerClientPage} />
            <Route path="/clientserver-video" component={ClientServerVideoPage} />

            {/* Default route in a switch */}
            <Route>404: No such page!</Route>
        </Switch>
    )
}
