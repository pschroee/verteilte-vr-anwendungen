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

// Detect if running in automated/headless environment
const isHeadlessEnvironment = () => {
    // Check for common headless indicators
    return (
        typeof window !== 'undefined' && (
            navigator.webdriver === true ||
            window.navigator.userAgent.includes('HeadlessChrome') ||
            window.navigator.userAgent.includes('PhantomJS') ||
            // Check for Puppeteer
            (window as any).chrome?.runtime?.onConnect === undefined &&
            window.navigator.userAgent.includes('Chrome') ||
            // Check if we're in a testing environment
            process.env.NODE_ENV === 'test' ||
            // Look for testing query parameter
            window.location.search.includes('headless=true')
        )
    )
}

export default function App() {
    const useHeadless = isHeadlessEnvironment()
    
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
