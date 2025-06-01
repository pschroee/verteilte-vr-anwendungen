import { Route, Switch } from "wouter"
import HomeRoute from "./routes/HomeRoute"
import ClientServerClientPage from "./routes/ClientServerClientPage"
import "aframe"

export default function App() {
    return (
        <Switch>
            <Route path="/" component={HomeRoute} />
            <Route path="/clientserver-client" component={ClientServerClientPage} />

            {/* Default route in a switch */}
            <Route>404: No such page!</Route>
        </Switch>
    )
}
