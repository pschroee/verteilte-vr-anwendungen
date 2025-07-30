"""
Browser Management for VR Load Testing
Uses Playwright for reliable browser automation
"""

import asyncio
import logging
from typing import Dict, List, Optional, Callable, Any
from playwright.async_api import (
    async_playwright,
    Browser,
    BrowserContext,
    Page,
    PlaywrightContextManager,
)
import json
import time
from pathlib import Path

from .models import (
    BrowserConfig,
    ClientMetrics,
    Architecture,
    ClientType,
    ConnectionStatus,
)

logger = logging.getLogger(__name__)


class BrowserManager:
    """Manages Playwright browser instances for load testing"""

    def __init__(self, config: BrowserConfig):
        self.config = config
        self.playwright: Optional[PlaywrightContextManager] = None
        self.browsers: Dict[str, Browser] = {}  # Separate browser per client
        self.contexts: Dict[str, BrowserContext] = {}
        self.pages: Dict[str, Page] = {}
        self.metrics_callbacks: List[Callable[[ClientMetrics], None]] = []
        self.is_shutting_down: bool = False

    async def start(self):
        """Initialize Playwright"""
        logger.info("🚀 Starting browser manager with Playwright")

        self.playwright = async_playwright()
        self.playwright_instance = await self.playwright.start()
        logger.info("✅ Playwright started successfully")

    async def stop(self):
        """Clean up browser resources"""
        logger.info("🛑 Stopping browser manager")
        
        # Set shutdown flag to stop metrics collection
        self.is_shutting_down = True
        
        # Give metrics collection tasks a moment to stop cleanly
        await asyncio.sleep(0.5)

        # Close all pages and contexts
        for page in self.pages.values():
            try:
                await page.close()
            except Exception as e:
                logger.warning(f"Error closing page: {e}")

        for context in self.contexts.values():
            try:
                await context.close()
            except Exception as e:
                logger.warning(f"Error closing context: {e}")

        # Close all browsers
        for client_id, browser in self.browsers.items():
            try:
                await browser.close()
                logger.info(f"🚫 Closed browser for {client_id}")
            except Exception as e:
                logger.warning(f"Error closing browser for {client_id}: {e}")

        # Stop playwright
        if self.playwright:
            try:
                await self.playwright.__aexit__(None, None, None)
            except Exception as e:
                logger.warning(f"Error stopping playwright: {e}")

        logger.info("✅ Browser manager stopped")

    def add_metrics_callback(self, callback: Callable[[ClientMetrics], None]):
        """Add callback for metrics collection"""
        self.metrics_callbacks.append(callback)

    def _emit_metrics(self, metrics: ClientMetrics):
        """Emit metrics to all registered callbacks"""
        for callback in self.metrics_callbacks:
            try:
                callback(metrics)
            except Exception as e:
                logger.error(f"Error in metrics callback: {e}")

    async def create_client(
        self,
        client_id: str,
        url: str,
        architecture: Architecture,
        client_type: ClientType,
    ) -> bool:
        """Create a new client browser context and page"""
        try:
            logger.info(
                f"🔧 Creating client {client_id} for {architecture.value} ({client_type.value})"
            )

            # Create separate browser instance for this client
            logger.info(f"🌐 Launching separate browser for {client_id}...")
            launch_options = self.config.get_launch_options()
            browser = await self.playwright_instance.chromium.launch(**launch_options)
            self.browsers[client_id] = browser
            logger.info(f"✅ Browser launched for {client_id}")
            
            # Create browser context
            logger.info(f"🔄 Creating browser context for {client_id}...")
            context = await browser.new_context(
                viewport={
                    "width": self.config.viewport_width,
                    "height": self.config.viewport_height,
                },
                ignore_https_errors=True,
                java_script_enabled=True,
            )

            # Create page
            logger.info(f"📄 Creating page for {client_id}...")
            page = await context.new_page()
            logger.info(f"✅ Page created for {client_id}")

            # Set up console logging
            page.on(
                "console",
                lambda msg: logger.debug(f"[{client_id}] Console: {msg.text}"),
            )
            page.on(
                "pageerror",
                lambda error: logger.warning(f"[{client_id}] Page Error: {error}"),
            )

            # Store references
            self.contexts[client_id] = context
            self.pages[client_id] = page

            # Navigate to URL without extra parameters for normal VR experience
            logger.info(f"📍 Navigating {client_id} to {url}")

            # Use different navigation strategies based on page type
            # Video pages establish Socket.IO connections that prevent networkidle
            if "video" in url:
                wait_until = (
                    "domcontentloaded"  # Don't wait for network idle on video pages
                )
                nav_timeout = 10000  # Shorter timeout for video pages (10s)
            else:
                wait_until = "networkidle"
                nav_timeout = self.config.timeout

            try:
                await page.goto(url, wait_until=wait_until, timeout=nav_timeout)
                logger.info(f"✅ {client_id} successfully navigated to {url}")
            except Exception as nav_error:
                logger.error(f"❌ Navigation failed for {client_id}: {nav_error}")
                # Try with the most lenient wait condition and short timeout
                logger.info(
                    f"🔄 Retrying {client_id} navigation with domcontentloaded..."
                )
                await page.goto(url, wait_until="domcontentloaded", timeout=10000)

            # Wait for page to be ready (different timeouts for different roles)
            # Video pages need less time since they just need to render HTML, not establish connections
            if "video" in url:
                max_wait = 2  # Video pages just need to render HTML
            else:
                max_wait = 5 if client_type == ClientType.PLAYER else 8
            await self._wait_for_page_ready(page, client_id, max_wait)

            # Start metrics collection
            await self._start_metrics_collection(client_id, architecture, client_type)

            logger.info(f"✅ Client {client_id} created successfully")
            return True

        except Exception as e:
            logger.error(f"❌ Failed to create client {client_id}: {e}")
            await self._cleanup_client(client_id)
            return False

    async def _wait_for_page_ready(self, page: Page, client_id: str, max_wait: int):
        """Wait for page to be ready for testing"""
        page_url = page.url if hasattr(page, "url") else "unknown"
        is_video_page = "video" in page_url
        role = (
            "video-viewer"
            if is_video_page
            else ("player" if max_wait <= 5 else "viewer")
        )
        logger.info(
            f"⏳ Waiting for {client_id} ({role}) page to be ready (max {max_wait}s)..."
        )

        start_time = time.time()
        while time.time() - start_time < max_wait:
            try:
                # For video pages, just check if the basic HTML structure is ready
                # Don't wait for Socket.IO connections - they can happen in background
                if is_video_page:
                    # Check if page has loaded the basic structure
                    page_title = await page.query_selector("h1")
                    if page_title:
                        title_text = await page_title.inner_text()
                        if title_text and (
                            "Video" in title_text or "Player List" in title_text
                        ):
                            logger.info(
                                f"✅ {client_id} video page HTML loaded - ready for testing"
                            )
                            return True

                # For regular pages, check connection status
                connection_status = await page.query_selector(
                    '[data-testid="connection-status"]'
                )
                if connection_status:
                    status_text = await connection_status.inner_text()
                    if (
                        "Connected" in status_text
                        or "connected" in status_text
                        or "Waiting" in status_text
                        or "Connecting" in status_text
                    ):
                        logger.info(f"✅ {client_id} is connected and ready")
                        return True

                # Alternative: Check for VR scene
                vr_scene = await page.query_selector('[data-testid="vr-scene"]')
                if vr_scene:
                    logger.info(f"✅ {client_id} VR scene loaded")
                    return True

                # Fallback: Check if page has basic structure
                page_title = await page.query_selector("h1")
                if page_title:
                    title_text = await page_title.inner_text()
                    if (
                        "Video" in title_text
                        or "Player List" in title_text
                        or "VR" in title_text
                    ):
                        logger.info(f"✅ {client_id} page structure loaded")
                        return True

                await asyncio.sleep(0.5)  # Check more frequently

            except Exception as e:
                logger.warning(f"Error checking page readiness for {client_id}: {e}")
                await asyncio.sleep(1)

        logger.warning(f"⚠️ {client_id} page readiness timeout after {max_wait}s")
        return True  # Continue anyway

    async def _start_metrics_collection(
        self, client_id: str, architecture: Architecture, client_type: ClientType
    ):
        """Start collecting metrics from the page"""
        page = self.pages.get(client_id)
        if not page:
            return

        logger.info(f"📊 Starting metrics collection for {client_id}")

        # Start periodic metrics collection
        asyncio.create_task(
            self._collect_metrics_loop(client_id, architecture, client_type)
        )

    async def _collect_metrics_loop(
        self, client_id: str, architecture: Architecture, client_type: ClientType
    ):
        """Periodic metrics collection loop"""
        page = self.pages.get(client_id)
        if not page:
            return

        try:
            while client_id in self.pages and not self.is_shutting_down:
                try:
                    # Collect metrics from page
                    metrics = await self._extract_page_metrics(
                        page, client_id, architecture, client_type
                    )
                    if metrics:
                        self._emit_metrics(metrics)

                    await asyncio.sleep(1)  # Collect every second

                except Exception as e:
                    if not self.is_shutting_down:
                        logger.warning(f"Error collecting metrics for {client_id}: {e}")
                    await asyncio.sleep(5)  # Wait longer on error

        except asyncio.CancelledError:
            logger.info(f"📈 Metrics collection stopped for {client_id}")
        except Exception as e:
            if not self.is_shutting_down:
                logger.error(f"Metrics collection error for {client_id}: {e}")
        
        logger.info(f"📈 Metrics collection stopped for {client_id}")

    async def _extract_page_metrics(
        self,
        page: Page,
        client_id: str,
        architecture: Architecture,
        client_type: ClientType,
    ) -> Optional[ClientMetrics]:
        """Extract performance metrics from the page"""
        try:
            # Get real metrics from the page's window object and WebRTC connections
            real_metrics = await page.evaluate(
                """
                () => {
                    const metrics = {
                        connectionStatus: window.connectionStatus || 'connected',
                        videoMetrics: window.videoMetrics || { activeStreams: 0 },
                        bandwidthMetrics: window.bandwidthMetrics || {},
                        webrtcStats: window.webrtcStats || {},
                        timestamp: Date.now()
                    };

                    // Calculate real bandwidth from WebRTC stats or window metrics
                    let totalBandwidth = 0;
                    
                    // Try WebRTC stats first (most accurate)
                    if (metrics.webrtcStats && metrics.webrtcStats.videoDataBytes) {
                        totalBandwidth = (metrics.webrtcStats.videoDataBytes * 8) / (1024 * 1024); // Convert to Mbps
                    } else {
                        // Fallback to window bandwidth metrics
                        for (const [key, data] of Object.entries(metrics.bandwidthMetrics)) {
                            if (data && data.bitrate) {
                                totalBandwidth += data.bitrate / 1000000; // Convert to Mbps
                            }
                        }
                    }

                    return {
                        ...metrics,
                        totalBandwidth: totalBandwidth || 0, // Use 0 if no real data
                        activeStreams: metrics.videoMetrics.activeStreams || 0
                    };
                }
            """
            )

            # Get real browser memory usage
            perf_metrics = await page.evaluate(
                """
                () => {
                    const memory = performance.memory || {};
                    return {
                        usedJSHeapSize: memory.usedJSHeapSize || 0,
                        totalJSHeapSize: memory.totalJSHeapSize || 0
                    };
                }
            """
            )

            # Calculate real memory usage in MB
            heap_mb = perf_metrics.get("usedJSHeapSize", 0) / (1024 * 1024)
            real_memory = max(8, heap_mb) if heap_mb > 0 else 0

            # Get connection status from page
            connection_status = ConnectionStatus.CONNECTED
            if real_metrics.get("connectionStatus") == "connecting":
                connection_status = ConnectionStatus.CONNECTING
            elif real_metrics.get("connectionStatus") == "disconnected":
                connection_status = ConnectionStatus.DISCONNECTED

            # Create metrics object with only reliable data
            metrics = ClientMetrics(
                client_id=client_id,
                timestamp=int(time.time() * 1000),
                latency=0,  # Remove unreliable latency - set to 0
                bandwidth=real_metrics.get("totalBandwidth", 0),  # Real bandwidth or 0
                frame_rate=0,  # Remove unreliable frame_rate - set to 0  
                cpu_usage=0,  # Remove unreliable cpu_usage - set to 0
                memory_usage=real_memory,  # Real browser memory usage
                connection_status=connection_status,
                architecture=architecture,
                client_type=client_type,
            )

            return metrics

        except Exception as e:
            if not self.is_shutting_down:
                logger.warning(f"Error extracting metrics from {client_id}: {e}")
            # Return minimal fallback metrics - no fake data
            return ClientMetrics(
                client_id=client_id,
                timestamp=int(time.time() * 1000),
                latency=0,  # No fake latency
                bandwidth=0,  # No fake bandwidth
                frame_rate=0,  # No fake frame rate
                cpu_usage=0,  # No fake CPU
                memory_usage=0,  # No fake memory
                connection_status=ConnectionStatus.CONNECTING,
                architecture=architecture,
                client_type=client_type,
            )

    async def remove_client(self, client_id: str):
        """Remove a client and clean up resources"""
        logger.info(f"🗑️ Removing client {client_id}")
        await self._cleanup_client(client_id)

    async def _cleanup_client(self, client_id: str):
        """Clean up resources for a specific client"""
        try:
            # Close page
            if client_id in self.pages:
                page = self.pages.pop(client_id)
                await page.close()

            # Close context
            if client_id in self.contexts:
                context = self.contexts.pop(client_id)
                await context.close()
                
            # Close browser
            if client_id in self.browsers:
                browser = self.browsers.pop(client_id)
                await browser.close()
                logger.info(f"🚫 Closed browser for {client_id}")

        except Exception as e:
            logger.warning(f"Error cleaning up client {client_id}: {e}")

    async def get_page_content(self, client_id: str) -> Optional[str]:
        """Get page content for debugging"""
        page = self.pages.get(client_id)
        if page:
            try:
                return await page.content()
            except Exception as e:
                logger.error(f"Error getting page content for {client_id}: {e}")
        return None

    async def take_screenshot(self, client_id: str, path: str) -> bool:
        """Take screenshot of client page"""
        page = self.pages.get(client_id)
        if page:
            try:
                await page.screenshot(path=path, full_page=True)
                logger.info(f"📸 Screenshot saved for {client_id}: {path}")
                return True
            except Exception as e:
                logger.error(f"Error taking screenshot for {client_id}: {e}")
        return False
