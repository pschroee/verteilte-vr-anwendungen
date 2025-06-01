import { Route, Switch } from "wouter"
import HomePage from "./pages/HomePage"
import ClientServerClientPage from "./pages/ClientServerClientPage"
import "aframe"
import P2PClientPage from "./pages/P2PClientPage"

export default function App() {
    return (
        <Switch>
            <Route path="/" component={HomePage} />
            <Route path="/clientserver-client" component={ClientServerClientPage} />
            <Route path="/p2p-client" component={P2PClientPage} />

            {/* Default route in a switch */}
            <Route>404: No such page!</Route>
        </Switch>
    )
}
