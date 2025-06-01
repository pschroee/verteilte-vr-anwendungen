import { Route, Switch } from "wouter"
import HomePage from "./pages/HomePage"
import ClientServerClientPage from "./pages/ClientServerClientPage"
import "aframe"

export default function App() {
    return (
        <Switch>
            <Route path="/" component={HomePage} />
            <Route path="/clientserver-client" component={ClientServerClientPage} />

            {/* Default route in a switch */}
            <Route>404: No such page!</Route>
        </Switch>
    )
}
