import puppeteer, { Browser, Page } from 'puppeteer';
import { EventEmitter } from 'events';

export interface ClientMetrics {
  clientId: string;
  timestamp: number;
  latency?: number;
  bandwidth?: number;
  frameRate?: number;
  cpuUsage?: number;
  memoryUsage?: number;
  connectionStatus: 'connecting' | 'connected' | 'disconnected' | 'error';
}

export interface SpawnConfig {
  url: string;
  clientType: 'player' | 'viewer';
  clientId: string;
  headless?: boolean;
  viewport?: { width: number; height: number };
}

export class PuppeteerClientSpawner extends EventEmitter {
  private browsers: Map<string, Browser> = new Map();
  private pages: Map<string, Page> = new Map();
  private metricsIntervals: Map<string, NodeJS.Timeout> = new Map();

  async spawnClient(config: SpawnConfig): Promise<void> {
    try {
      console.log(`🚀 Spawning ${config.clientType} client: ${config.clientId}`);
      
      // Launch browser with WebGL support
      const browser = await puppeteer.launch({
        headless: 'new', // Use new headless mode to avoid deprecation warning
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-web-security',
          '--allow-running-insecure-content',
          '--autoplay-policy=no-user-gesture-required',
          '--use-gl=swiftshader', // Software WebGL rendering
          '--disable-gl-drawing-for-tests',
          '--disable-software-rasterizer',
          '--enable-webgl',
          '--enable-accelerated-2d-canvas',
          '--disable-background-timer-throttling',
          '--disable-backgrounding-occluded-windows',
          '--disable-renderer-backgrounding'
        ]
      });

      this.browsers.set(config.clientId, browser);

      // Create page
      const page = await browser.newPage();
      
      if (config.viewport) {
        await page.setViewport(config.viewport);
      }

      // Set up console logging
      page.on('console', (msg) => {
        console.log(`[${config.clientId}] ${msg.text()}`);
      });

      // Set up error handling with filtering
      page.on('pageerror', (error) => {
        const errorMessage = (error as Error).message;
        // Filter out expected WebGL errors in headless mode
        if (this.shouldFilterError(errorMessage)) {
          return;
        }
        console.error(`❌ ${config.clientType} Client error: ${config.clientId}`, errorMessage);
        this.emit('clientError', { clientId: config.clientId, error });
      });

      this.pages.set(config.clientId, page);

      // Navigate to the specified URL
      await page.goto(config.url, { 
        waitUntil: 'networkidle0',
        timeout: 30000 
      });

      // Wait for the page to load completely
      await this.waitForPageReady(page, config.clientType);

      // Start metrics collection
      this.startMetricsCollection(config.clientId, page);

      this.emit('clientSpawned', { 
        clientId: config.clientId, 
        clientType: config.clientType,
        url: config.url 
      });

    } catch (error) {
      console.error(`Failed to spawn client ${config.clientId}:`, error);
      this.emit('clientError', { clientId: config.clientId, error });
      throw error;
    }
  }

  private async waitForPageReady(page: Page, clientType: 'player' | 'viewer'): Promise<void> {
    try {
      // Wait for React to load
      await page.waitForSelector('body', { timeout: 10000 });
      
      // Wait for socket connection (different selectors for different page types)
      if (clientType === 'player') {
        // Wait for VR scene or player interface to load
        await page.waitForFunction(() => {
          return document.querySelector('a-scene') || 
                 document.querySelector('[data-testid="vr-scene"]') ||
                 document.querySelector('canvas');
        }, { timeout: 15000 });
      } else {
        // Wait for video viewer interface
        await page.waitForFunction(() => {
          return document.querySelector('[data-testid="video-container"]') ||
                 document.querySelector('video') ||
                 document.querySelector('h1'); // Fallback to any header
        }, { timeout: 15000 });
      }

      // Additional wait for socket connections to establish
      await page.waitForTimeout(2000);
      
    } catch (error) {
      console.warn(`Page ready check failed for ${clientType}, continuing anyway:`, (error as Error).message);
    }
  }

  private startMetricsCollection(clientId: string, page: Page): void {
    const interval = setInterval(async () => {
      try {
        const metrics = await this.collectMetrics(clientId, page);
        this.emit('metrics', metrics);
      } catch (error) {
        console.error(`Metrics collection failed for ${clientId}:`, (error as Error).message);
      }
    }, 1000); // Collect metrics every second

    this.metricsIntervals.set(clientId, interval);
  }

  private async collectMetrics(clientId: string, page: Page): Promise<ClientMetrics> {
    const timestamp = Date.now();
    
    try {
      // Get performance metrics from the browser
      const performanceMetrics = await page.evaluate(() => {
        const performance = window.performance;
        const memory = (performance as any).memory;
        
        // Try to get bandwidth metrics from existing monitoring
        const bandwidthMetrics = (window as any).bandwidthMetrics || {};
        const videoMetrics = (window as any).videoMetrics || {};
        
        return {
          // Memory usage (Chrome specific)
          memoryUsage: memory ? memory.usedJSHeapSize / 1024 / 1024 : undefined, // MB
          
          // Try to extract bandwidth from page
          bandwidth: Object.values(bandwidthMetrics).reduce((sum: number, metric: any) => {
            return sum + (metric.bitrate || 0);
          }, 0) / 1000 / 1000, // Convert to Mbps
          
          // Try to extract frame rate
          frameRate: videoMetrics.frameRate || undefined,
          
          // Connection status from page
          connectionStatus: (window as any).connectionStatus || 'unknown'
        };
      });

      // Get CPU usage (approximation using performance timing)
      const cpuUsage = await this.estimateCPUUsage(page);

      // Determine connection status
      const connectionStatus = await this.getConnectionStatus(page);

      return {
        clientId,
        timestamp,
        latency: undefined, // Will be calculated by comparing timestamps
        bandwidth: performanceMetrics.bandwidth || undefined,
        frameRate: performanceMetrics.frameRate || undefined,
        cpuUsage,
        memoryUsage: performanceMetrics.memoryUsage,
        connectionStatus
      };

    } catch (error) {
      return {
        clientId,
        timestamp,
        connectionStatus: 'error'
      };
    }
  }

  private async estimateCPUUsage(page: Page): Promise<number | undefined> {
    try {
      return await page.evaluate(() => {
        const start = performance.now();
        const iterations = 10000;
        
        // Simple CPU benchmark
        for (let i = 0; i < iterations; i++) {
          Math.random();
        }
        
        const end = performance.now();
        const expected = 1; // Expected time for this operation
        const actual = end - start;
        
        // Rough approximation of CPU load (higher ratio = more CPU usage)
        return Math.min(100, Math.max(0, (actual / expected) * 10));
      });
    } catch {
      return undefined;
    }
  }

  private async getConnectionStatus(page: Page): Promise<ClientMetrics['connectionStatus']> {
    try {
      return await page.evaluate(() => {
        // Check for connection indicators in the page
        const statusText = document.body.textContent || '';
        
        if (statusText.includes('Connected') || statusText.includes('Active')) {
          return 'connected';
        } else if (statusText.includes('Connecting') || statusText.includes('Waiting')) {
          return 'connecting';
        } else if (statusText.includes('Disconnected') || statusText.includes('Error')) {
          return 'disconnected';
        }
        
        return 'connected'; // Default assumption
      });
    } catch {
      return 'error';
    }
  }

  async simulateUserActivity(clientId: string): Promise<void> {
    const page = this.pages.get(clientId);
    if (!page) return;

    try {
      // Simulate VR movement by injecting random position updates
      await page.evaluate(() => {
        const camera = document.querySelector('#camera') || document.querySelector('a-camera');
        if (camera) {
          const x = (Math.random() - 0.5) * 10;
          const y = 1.6 + (Math.random() - 0.5) * 2;
          const z = (Math.random() - 0.5) * 10;
          
          (camera as any).setAttribute('position', { x, y, z });
          
          // Trigger movement event if available
          const event = new CustomEvent('positionChanged', { 
            detail: { x, y, z } 
          });
          camera.dispatchEvent(event);
        }
      });
    } catch (error) {
      console.warn(`Failed to simulate activity for ${clientId}:`, (error as Error).message);
    }
  }

  async getClientScreenshot(clientId: string): Promise<Buffer | null> {
    const page = this.pages.get(clientId);
    if (!page) return null;

    try {
      return await page.screenshot({ 
        type: 'png',
        fullPage: false 
      });
    } catch (error) {
      console.error(`Screenshot failed for ${clientId}:`, (error as Error).message);
      return null;
    }
  }

  async destroyClient(clientId: string): Promise<void> {
    try {
      // Clear metrics interval
      const interval = this.metricsIntervals.get(clientId);
      if (interval) {
        clearInterval(interval);
        this.metricsIntervals.delete(clientId);
      }

      // Close page
      const page = this.pages.get(clientId);
      if (page) {
        await page.close();
        this.pages.delete(clientId);
      }

      // Close browser
      const browser = this.browsers.get(clientId);
      if (browser) {
        await browser.close();
        this.browsers.delete(clientId);
      }

      this.emit('clientDestroyed', { clientId });
      console.log(`🔥 Destroyed client: ${clientId}`);

    } catch (error) {
      console.error(`Failed to destroy client ${clientId}:`, error);
    }
  }

  private shouldFilterError(errorMessage: string): boolean {
    const filteredErrors = [
      'Error creating WebGL context',
      'Cannot read properties of undefined (reading \'xr\')',
      'Cannot read properties of undefined (reading \'registerLight\')',
      'Cannot read properties of undefined (reading \'activeCameraEl\')',
      'Cannot read properties of undefined (reading \'registerMaterial\')',
      'WebGL context lost',
      'Failed to create a WebGL2 context',
      'Could not create a WebGL context'
    ];
    
    return filteredErrors.some(filter => errorMessage.includes(filter));
  }

  async destroyAllClients(): Promise<void> {
    const clientIds = Array.from(this.browsers.keys());
    await Promise.allSettled(
      clientIds.map(clientId => this.destroyClient(clientId))
    );
  }

  getActiveClients(): string[] {
    return Array.from(this.browsers.keys());
  }

  isClientActive(clientId: string): boolean {
    return this.browsers.has(clientId) && this.pages.has(clientId);
  }
}