import { PuppeteerClientSpawner, ClientMetrics } from './puppeteer-client-spawner';
import { MetricsCollector, TestResults } from './metrics-collector';
import { EventEmitter } from 'events';
import chalk from 'chalk';
import * as cliProgress from 'cli-progress';

export interface P2PTestConfig {
  name: string;
  clientCount: number;
  duration: number; // in milliseconds
  playerRatio: number; // 0.0 to 1.0
  urls: {
    p2pClient: string;
    p2pVideo: string;
  };
  warmupTime?: number;
  cooldownTime?: number;
  clientSpawnInterval?: number;
}

export class P2PLoadTest extends EventEmitter {
  private spawner: PuppeteerClientSpawner;
  private metricsCollector: MetricsCollector;
  private progressBar: cliProgress.SingleBar;
  private isRunning: boolean = false;
  private testStartTime: number = 0;

  constructor(outputDir: string = './data/p2p-results') {
    super();
    this.spawner = new PuppeteerClientSpawner();
    this.metricsCollector = new MetricsCollector(outputDir);
    
    // Set up progress bar
    this.progressBar = new cliProgress.SingleBar({
      format: chalk.cyan('P2P Test') + ' |{bar}| {percentage}% | {value}/{total} clients | ETA: {eta}s | Duration: {duration}s',
      barCompleteChar: '\u2588',
      barIncompleteChar: '\u2591',
      hideCursor: true
    });

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    // Handle client spawning events
    this.spawner.on('clientSpawned', (data) => {
      console.log(chalk.green(`✅ P2P Client spawned: ${data.clientId} (${data.clientType})`));
      this.emit('clientSpawned', data);
    });

    this.spawner.on('clientError', (data) => {
      console.error(chalk.red(`❌ P2P Client error: ${data.clientId}`), data.error.message);
      this.emit('clientError', data);
    });

    this.spawner.on('clientDestroyed', (data) => {
      console.log(chalk.yellow(`🔥 P2P Client destroyed: ${data.clientId}`));
      this.emit('clientDestroyed', data);
    });

    // Handle metrics collection
    this.spawner.on('metrics', (metrics: ClientMetrics) => {
      this.metricsCollector.collectMetric(metrics);
      this.emit('metrics', metrics);
    });

    this.metricsCollector.on('metricCollected', (metric) => {
      // Optional: Log interesting metrics
      if (metric.bandwidth && metric.bandwidth > 1) { // > 1 Mbps
        console.log(chalk.blue(`📊 High bandwidth client ${metric.clientId}: ${metric.bandwidth.toFixed(2)} Mbps`));
      }
    });
  }

  async runTest(config: P2PTestConfig): Promise<TestResults> {
    if (this.isRunning) {
      throw new Error('Test is already running');
    }

    this.isRunning = true;
    this.testStartTime = Date.now();

    console.log(chalk.bold.cyan('\n🚀 Starting P2P Load Test'));
    console.log(chalk.cyan(`📋 Test: ${config.name}`));
    console.log(chalk.cyan(`👥 Clients: ${config.clientCount} (${Math.floor(config.clientCount * config.playerRatio)} players, ${config.clientCount - Math.floor(config.clientCount * config.playerRatio)} viewers)`));
    console.log(chalk.cyan(`⏱️  Duration: ${config.duration / 1000}s`));
    console.log(chalk.cyan(`🔗 P2P Architecture - Expected connections: ${Math.floor(config.clientCount * (config.clientCount - 1) / 2)}`));

    try {
      // Start metrics collection
      this.metricsCollector.startTest({
        ...config,
        architecture: 'p2p'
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

      console.log(chalk.bold.green('\n✅ P2P Load Test Completed Successfully!'));
      this.printTestSummary(results);

      return results;

    } catch (error) {
      console.error(chalk.red('\n❌ P2P Load Test Failed:'), error);
      await this.cleanup();
      throw error;
    } finally {
      this.isRunning = false;
      this.progressBar.stop();
    }
  }

  private async spawnClients(config: P2PTestConfig): Promise<void> {
    const playerCount = Math.floor(config.clientCount * config.playerRatio);
    const viewerCount = config.clientCount - playerCount;
    
    console.log(chalk.yellow('\n📡 Spawning P2P clients...'));
    this.progressBar.start(config.clientCount, 0);

    // Spawn players first (they need to establish the VR world)
    for (let i = 0; i < playerCount; i++) {
      const clientId = `p2p-player-${i + 1}`;
      
      await this.spawner.spawnClient({
        url: config.urls.p2pClient,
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

    // Then spawn viewers
    for (let i = 0; i < viewerCount; i++) {
      const clientId = `p2p-viewer-${i + 1}`;
      
      await this.spawner.spawnClient({
        url: config.urls.p2pVideo,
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
    console.log(chalk.green(`✅ All ${config.clientCount} P2P clients spawned successfully`));
    
    // Give additional time for P2P connections to establish
    console.log(chalk.yellow('🤝 Waiting for P2P connections to establish...'));
    await this.sleep(10000); // 10 seconds for WebRTC connections
  }

  private async runTestPhase(config: P2PTestConfig): Promise<void> {
    console.log(chalk.bold.yellow(`\n🎯 Running P2P test phase for ${config.duration / 1000}s...`));
    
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
        if (Math.random() < 0.1) { // 10% chance per second
          await this.spawner.simulateUserActivity(clientId);
        }
      }
    }, 1000);

    // Update progress bar
    const progressInterval = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      this.progressBar.update(Math.min(elapsed, config.duration / 1000));
      
      // Print real-time metrics summary
      if (Math.floor(elapsed) % 10 === 0) { // Every 10 seconds
        const summary = this.metricsCollector.getCurrentSummary();
        console.log(chalk.blue(`📊 Metrics: ${summary.totalMetrics} collected, ${summary.recentConnected} connected`));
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
    
    console.log(chalk.green('✅ P2P test phase completed'));
  }

  private async cleanup(): Promise<void> {
    console.log(chalk.yellow('\n🧹 Cleaning up P2P test environment...'));
    await this.spawner.destroyAllClients();
    console.log(chalk.green('✅ Cleanup completed'));
  }

  private printTestSummary(results: TestResults): void {
    const { aggregatedMetrics } = results;
    
    console.log(chalk.bold.cyan('\n📊 P2P Test Summary:'));
    console.log(chalk.cyan('════════════════════════════════════════════════'));
    console.log(chalk.white(`Test Name: ${aggregatedMetrics.testName}`));
    console.log(chalk.white(`Architecture: ${aggregatedMetrics.architecture.toUpperCase()}`));
    console.log(chalk.white(`Clients: ${aggregatedMetrics.clientCount}`));
    console.log(chalk.white(`Duration: ${(aggregatedMetrics.duration / 1000).toFixed(1)}s`));
    console.log('');
    
    // Latency metrics
    console.log(chalk.yellow('⚡ Latency:'));
    console.log(`  Mean: ${aggregatedMetrics.latency.mean.toFixed(2)}ms`);
    console.log(`  Median: ${aggregatedMetrics.latency.median.toFixed(2)}ms`);
    console.log(`  95th percentile: ${aggregatedMetrics.latency.p95.toFixed(2)}ms`);
    console.log(`  Max: ${aggregatedMetrics.latency.max.toFixed(2)}ms`);
    console.log('');
    
    // Bandwidth metrics
    console.log(chalk.blue('📡 Bandwidth:'));
    console.log(`  Total: ${aggregatedMetrics.bandwidth.total.toFixed(2)} Mbps`);
    console.log(`  Per Client: ${aggregatedMetrics.bandwidth.perClient.toFixed(2)} Mbps`);
    console.log(`  Max Client: ${aggregatedMetrics.bandwidth.max.toFixed(2)} Mbps`);
    console.log('');
    
    // Frame rate metrics
    console.log(chalk.green('🎬 Frame Rate:'));
    console.log(`  Mean: ${aggregatedMetrics.frameRate.mean.toFixed(1)} fps`);
    console.log(`  Min: ${aggregatedMetrics.frameRate.min.toFixed(1)} fps`);
    console.log(`  Max: ${aggregatedMetrics.frameRate.max.toFixed(1)} fps`);
    console.log('');
    
    // Stability metrics
    console.log(chalk.magenta('🔗 Stability:'));
    console.log(`  Connection Success: ${aggregatedMetrics.stability.connectionSuccess.toFixed(1)}%`);
    console.log(`  Average Uptime: ${aggregatedMetrics.stability.averageUptime.toFixed(1)}%`);
    console.log('');
    
    // Resource metrics
    console.log(chalk.red('💻 Resources:'));
    console.log(`  CPU (mean): ${aggregatedMetrics.resources.cpu.mean.toFixed(1)}%`);
    console.log(`  Memory (mean): ${aggregatedMetrics.resources.memory.mean.toFixed(1)} MB`);
    console.log('');
    
    console.log(chalk.cyan('════════════════════════════════════════════════'));
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Public method to stop running test
  async stopTest(): Promise<void> {
    if (!this.isRunning) return;
    
    console.log(chalk.yellow('\n⏹️  Stopping P2P test...'));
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
  const testConfig: P2PTestConfig = {
    name: 'sample_p2p_test',
    clientCount: 5,
    duration: 60000, // 60 seconds
    playerRatio: 0.6, // 60% players, 40% viewers
    urls: {
      p2pClient: 'http://localhost:5173/p2p-client',
      p2pVideo: 'http://localhost:5173/p2p-video'
    },
    warmupTime: 15000,
    cooldownTime: 5000,
    clientSpawnInterval: 2000
  };

  const test = new P2PLoadTest();
  
  test.runTest(testConfig)
    .then((results) => {
      console.log(chalk.bold.green('\n🎉 P2P load test completed successfully!'));
      process.exit(0);
    })
    .catch((error) => {
      console.error(chalk.bold.red('\n💥 P2P load test failed:'), error);
      process.exit(1);
    });
}