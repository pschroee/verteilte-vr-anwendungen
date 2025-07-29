import { Route, Switch } from "wouter"
import HomePage from "./pages/HomePage"
import ClientServerClientPage from "./pages/ClientServerClientPage"
import ClientServerClientPageHeadless from "./pages/ClientServerClientPageHeadless"
import "aframe"
import P2PClientPage from "./pages/P2PClientPage"
import P2PClientPageHeadless from "./pages/P2PClientPageHeadless"
import P2PVideoPage from "./pages/P2PVideoPage"
import P2PVideoPageHeadless from "./pages/P2PVideoPageHeadless"
import ClientServerVideoPage from "./pages/ClientServerVideoPage"
import ClientServerVideoPageHeadless from "./pages/ClientServerVideoPageHeadless"

// Only use headless when explicitly requested via query parameter
const useHeadlessFromQuery = () => {
    return typeof window !== 'undefined' && window.location.search.includes('headless=true')
}

export default function App() {
    const useHeadless = useHeadlessFromQuery()
    
    return (
        <Switch>
            <Route path="/" component={HomePage} />
            <Route 
                path="/clientserver-client" 
                component={useHeadless ? ClientServerClientPageHeadless : ClientServerClientPage} 
            />
            <Route 
                path="/clientserver-video" 
                component={useHeadless ? ClientServerVideoPageHeadless : ClientServerVideoPage} 
            />
            <Route 
                path="/p2p-client" 
                component={useHeadless ? P2PClientPageHeadless : P2PClientPage} 
            />
            <Route 
                path="/p2p-video" 
                component={useHeadless ? P2PVideoPageHeadless : P2PVideoPage} 
            />

            {/* Default route in a switch */}
            <Route>404: No such page!</Route>
        </Switch>
    )
}
