import { PuppeteerClientSpawner, ClientMetrics } from './puppeteer-client-spawner';
import { MetricsCollector, TestResults } from './metrics-collector';
import { EventEmitter } from 'events';
import chalk from 'chalk';
import * as cliProgress from 'cli-progress';

export interface ClientServerTestConfig {
  name: string;
  clientCount: number;
  duration: number; // in milliseconds
  playerRatio: number; // 0.0 to 1.0
  urls: {
    clientServerClient: string;
    clientServerVideo: string;
  };
  warmupTime?: number;
  cooldownTime?: number;
  clientSpawnInterval?: number;
}

export class ClientServerLoadTest extends EventEmitter {
  private spawner: PuppeteerClientSpawner;
  private metricsCollector: MetricsCollector;
  private progressBar: cliProgress.SingleBar;
  private isRunning: boolean = false;
  private testStartTime: number = 0;

  constructor(outputDir: string = './data/clientserver-results') {
    super();
    this.spawner = new PuppeteerClientSpawner();
    this.metricsCollector = new MetricsCollector(outputDir);
    
    // Set up progress bar
    this.progressBar = new cliProgress.SingleBar({
      format: chalk.green('Client-Server') + ' |{bar}| {percentage}% | {value}/{total} clients | ETA: {eta}s | Duration: {duration}s',
      barCompleteChar: '\u2588',
      barIncompleteChar: '\u2591',
      hideCursor: true
    });

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    // Handle client spawning events
    this.spawner.on('clientSpawned', (data) => {
      console.log(chalk.green(`✅ Client-Server Client spawned: ${data.clientId} (${data.clientType})`));
      this.emit('clientSpawned', data);
    });

    this.spawner.on('clientError', (data) => {
      console.error(chalk.red(`❌ Client-Server Client error: ${data.clientId}`), data.error.message);
      this.emit('clientError', data);
    });

    this.spawner.on('clientDestroyed', (data) => {
      console.log(chalk.yellow(`🔥 Client-Server Client destroyed: ${data.clientId}`));
      this.emit('clientDestroyed', data);
    });

    // Handle metrics collection
    this.spawner.on('metrics', (metrics: ClientMetrics) => {
      this.metricsCollector.collectMetric(metrics);
      this.emit('metrics', metrics);
    });

    this.metricsCollector.on('metricCollected', (metric) => {
      // Optional: Log interesting metrics
      if (metric.bandwidth && metric.bandwidth > 2) { // > 2 Mbps
        console.log(chalk.blue(`📊 High bandwidth client ${metric.clientId}: ${metric.bandwidth.toFixed(2)} Mbps`));
      }
    });
  }

  async runTest(config: ClientServerTestConfig): Promise<TestResults> {
    if (this.isRunning) {
      throw new Error('Test is already running');
    }

    this.isRunning = true;
    this.testStartTime = Date.now();

    console.log(chalk.bold.green('\n🚀 Starting Client-Server Load Test'));
    console.log(chalk.green(`📋 Test: ${config.name}`));
    console.log(chalk.green(`👥 Clients: ${config.clientCount} (${Math.floor(config.clientCount * config.playerRatio)} players, ${config.clientCount - Math.floor(config.clientCount * config.playerRatio)} viewers)`));
    console.log(chalk.green(`⏱️  Duration: ${config.duration / 1000}s`));
    console.log(chalk.green(`🏗️  Client-Server Architecture - Linear scaling: ${config.clientCount} connections`));

    try {
      // Start metrics collection
      this.metricsCollector.startTest({
        ...config,
        architecture: 'clientserver'
      });

      // Phase 1: Spawn clients
      await this.spawnClients(config);

      // Phase 2: Warmup period
      if (config.warmupTime) {
        console.log(chalk.yellow(`🔥 Warmup period: ${config.warmupTime / 1000}s`));
        await this.sleep(config.warmupTime);
      }

      // Phase 3: Run test
      await this.runTestPhase(config);

      // Phase 4: Cooldown period
      if (config.cooldownTime) {
        console.log(chalk.yellow(`❄️  Cooldown period: ${config.cooldownTime / 1000}s`));
        await this.sleep(config.cooldownTime);
      }

      // Phase 5: Cleanup and collect results
      await this.cleanup();
      const results = this.metricsCollector.endTest();

      console.log(chalk.bold.green('\n✅ Client-Server Load Test Completed Successfully!'));
      this.printTestSummary(results);

      return results;

    } catch (error) {
      console.error(chalk.red('\n❌ Client-Server Load Test Failed:'), error);
      await this.cleanup();
      throw error;
    } finally {
      this.isRunning = false;
      this.progressBar.stop();
    }
  }

  private async spawnClients(config: ClientServerTestConfig): Promise<void> {
    const playerCount = Math.floor(config.clientCount * config.playerRatio);
    const viewerCount = config.clientCount - playerCount;
    
    console.log(chalk.yellow('\n📡 Spawning Client-Server clients...'));
    this.progressBar.start(config.clientCount, 0);

    // Spawn players first (they provide the video content)
    for (let i = 0; i < playerCount; i++) {
      const clientId = `cs-player-${i + 1}`;
      
      await this.spawner.spawnClient({
        url: config.urls.clientServerClient,
        clientType: 'player',
        clientId,
        headless: true,
        viewport: { width: 1280, height: 720 }
      });

      this.progressBar.increment();
      
      // Wait between spawns to avoid overwhelming the server
      if (config.clientSpawnInterval) {
        await this.sleep(config.clientSpawnInterval);
      }
    }

    // Small delay to let players establish their streams
    await this.sleep(3000);

    // Then spawn viewers
    for (let i = 0; i < viewerCount; i++) {
      const clientId = `cs-viewer-${i + 1}`;
      
      await this.spawner.spawnClient({
        url: config.urls.clientServerVideo,
        clientType: 'viewer',
        clientId,
        headless: true,
        viewport: { width: 1280, height: 720 }
      });

      this.progressBar.increment();
      
      if (config.clientSpawnInterval) {
        await this.sleep(config.clientSpawnInterval);
      }
    }

    this.progressBar.stop();
    console.log(chalk.green(`✅ All ${config.clientCount} Client-Server clients spawned successfully`));
    
    // Give time for video streams to start
    console.log(chalk.yellow('🎥 Waiting for video streams to initialize...'));
    await this.sleep(5000); // 5 seconds for stream setup
  }

  private async runTestPhase(config: ClientServerTestConfig): Promise<void> {
    console.log(chalk.bold.yellow(`\n🎯 Running Client-Server test phase for ${config.duration / 1000}s...`));
    
    const startTime = Date.now();
    const endTime = startTime + config.duration;
    
    // Start progress bar for test duration
    this.progressBar.start(config.duration / 1000, 0);

    // Simulate user activity during the test
    const activityInterval = setInterval(async () => {
      const activeClients = this.spawner.getActiveClients();
      
      // Simulate random user movement for players
      const playerClients = activeClients.filter(id => id.includes('player'));
      for (const clientId of playerClients) {
        if (Math.random() < 0.15) { // 15% chance per second (slightly higher than P2P)
          await this.spawner.simulateUserActivity(clientId);
        }
      }
    }, 1000);

    // Update progress bar and collect server metrics
    const progressInterval = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      this.progressBar.update(Math.min(elapsed, config.duration / 1000));
      
      // Print real-time metrics summary
      if (Math.floor(elapsed) % 10 === 0) { // Every 10 seconds
        const summary = this.metricsCollector.getCurrentSummary();
        console.log(chalk.blue(`📊 Metrics: ${summary.totalMetrics} collected, ${summary.recentConnected} connected`));
        
        // Log server efficiency metrics
        this.logServerEfficiencyMetrics(config.clientCount);
      }
    }, 1000);

    // Wait for test duration
    while (Date.now() < endTime) {
      await this.sleep(1000);
    }

    // Cleanup intervals
    clearInterval(activityInterval);
    clearInterval(progressInterval);
    this.progressBar.stop();
    
    console.log(chalk.green('✅ Client-Server test phase completed'));
  }

  private logServerEfficiencyMetrics(clientCount: number): void {
    // Calculate theoretical efficiency of client-server vs P2P
    const clientServerConnections = clientCount; // Linear
    const p2pConnections = clientCount * (clientCount - 1) / 2; // Quadratic
    
    const efficiency = p2pConnections > 0 ? (clientServerConnections / p2pConnections) * 100 : 100;
    
    if (clientCount > 5) { // Only show for meaningful comparisons
      console.log(chalk.magenta(`🔢 Connection efficiency vs P2P: ${efficiency.toFixed(1)}% (${clientServerConnections} vs ${p2pConnections} connections)`));
    }
  }

  private async cleanup(): Promise<void> {
    console.log(chalk.yellow('\n🧹 Cleaning up Client-Server test environment...'));
    await this.spawner.destroyAllClients();
    console.log(chalk.green('✅ Cleanup completed'));
  }

  private printTestSummary(results: TestResults): void {
    const { aggregatedMetrics } = results;
    
    console.log(chalk.bold.green('\n📊 Client-Server Test Summary:'));
    console.log(chalk.green('════════════════════════════════════════════════'));
    console.log(chalk.white(`Test Name: ${aggregatedMetrics.testName}`));
    console.log(chalk.white(`Architecture: ${aggregatedMetrics.architecture.toUpperCase()}`));
    console.log(chalk.white(`Clients: ${aggregatedMetrics.clientCount}`));
    console.log(chalk.white(`Duration: ${(aggregatedMetrics.duration / 1000).toFixed(1)}s`));
    console.log('');
    
    // Architecture-specific insights
    const p2pConnections = aggregatedMetrics.clientCount * (aggregatedMetrics.clientCount - 1) / 2;
    console.log(chalk.magenta('🏗️  Architecture Efficiency:'));
    console.log(`  Client-Server connections: ${aggregatedMetrics.clientCount}`);
    console.log(`  Equivalent P2P connections: ${p2pConnections}`);
    console.log(`  Connection efficiency: ${((aggregatedMetrics.clientCount / p2pConnections) * 100).toFixed(1)}%`);
    console.log('');
    
    // Latency metrics
    console.log(chalk.yellow('⚡ Latency:'));
    console.log(`  Mean: ${aggregatedMetrics.latency.mean.toFixed(2)}ms`);
    console.log(`  Median: ${aggregatedMetrics.latency.median.toFixed(2)}ms`);
    console.log(`  95th percentile: ${aggregatedMetrics.latency.p95.toFixed(2)}ms`);
    console.log(`  Max: ${aggregatedMetrics.latency.max.toFixed(2)}ms`);
    console.log('');
    
    // Bandwidth metrics
    console.log(chalk.blue('📡 Bandwidth (Server Relay):'));
    console.log(`  Total: ${aggregatedMetrics.bandwidth.total.toFixed(2)} Mbps`);
    console.log(`  Per Client: ${aggregatedMetrics.bandwidth.perClient.toFixed(2)} Mbps`);
    console.log(`  Server Efficiency: ${(aggregatedMetrics.bandwidth.total / aggregatedMetrics.clientCount).toFixed(2)} Mbps/client`);
    console.log('');
    
    // Frame rate metrics
    console.log(chalk.green('🎬 Frame Rate:'));
    console.log(`  Mean: ${aggregatedMetrics.frameRate.mean.toFixed(1)} fps`);
    console.log(`  Min: ${aggregatedMetrics.frameRate.min.toFixed(1)} fps`);
    console.log(`  Consistency: ${(100 - (aggregatedMetrics.frameRate.stddev / aggregatedMetrics.frameRate.mean) * 100).toFixed(1)}%`);
    console.log('');
    
    // Stability metrics
    console.log(chalk.magenta('🔗 Stability:'));
    console.log(`  Connection Success: ${aggregatedMetrics.stability.connectionSuccess.toFixed(1)}%`);
    console.log(`  Average Uptime: ${aggregatedMetrics.stability.averageUptime.toFixed(1)}%`);
    console.log(`  Disconnect Rate: ${aggregatedMetrics.stability.disconnectionRate.toFixed(2)}%`);
    console.log('');
    
    // Resource metrics
    console.log(chalk.red('💻 Resources:'));
    console.log(`  CPU (mean): ${aggregatedMetrics.resources.cpu.mean.toFixed(1)}%`);
    console.log(`  Memory (mean): ${aggregatedMetrics.resources.memory.mean.toFixed(1)} MB`);
    console.log(`  Resource per client: ${(aggregatedMetrics.resources.cpu.mean / aggregatedMetrics.clientCount).toFixed(1)}% CPU`);
    console.log('');
    
    console.log(chalk.green('════════════════════════════════════════════════'));
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Public method to stop running test
  async stopTest(): Promise<void> {
    if (!this.isRunning) return;
    
    console.log(chalk.yellow('\n⏹️  Stopping Client-Server test...'));
    this.isRunning = false;
    await this.cleanup();
  }

  // Public method to get current test status
  getTestStatus(): any {
    return {
      isRunning: this.isRunning,
      testStartTime: this.testStartTime,
      activeClients: this.spawner.getActiveClients().length,
      metricsSummary: this.metricsCollector.getCurrentSummary()
    };
  }
}

// If run directly, execute a sample test
if (require.main === module) {
  const testConfig: ClientServerTestConfig = {
    name: 'sample_clientserver_test',
    clientCount: 5,
    duration: 60000, // 60 seconds
    playerRatio: 0.6, // 60% players, 40% viewers
    urls: {
      clientServerClient: 'http://localhost:5173/clientserver-client',
      clientServerVideo: 'http://localhost:5173/clientserver-video'
    },
    warmupTime: 15000,
    cooldownTime: 5000,
    clientSpawnInterval: 2000
  };

  const test = new ClientServerLoadTest();
  
  test.runTest(testConfig)
    .then((results) => {
      console.log(chalk.bold.green('\n🎉 Client-Server load test completed successfully!'));
      process.exit(0);
    })
    .catch((error) => {
      console.error(chalk.bold.red('\n💥 Client-Server load test failed:'), error);
      process.exit(1);
    });
}