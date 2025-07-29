import { EventEmitter } from 'events';
import { writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { ClientMetrics } from './puppeteer-client-spawner';

export interface AggregatedMetrics {
  testName: string;
  architecture: 'p2p' | 'clientserver';
  timestamp: number;
  clientCount: number;
  duration: number;
  
  // Latency metrics
  latency: {
    mean: number;
    median: number;
    p95: number;
    p99: number;
    min: number;
    max: number;
    stddev: number;
  };
  
  // Bandwidth metrics
  bandwidth: {
    total: number;
    perClient: number;
    min: number;
    max: number;
    stddev: number;
  };
  
  // Frame rate metrics
  frameRate: {
    mean: number;
    median: number;
    min: number;
    max: number;
    stddev: number;
  };
  
  // Stability metrics
  stability: {
    connectionSuccess: number;
    disconnectionRate: number;
    averageUptime: number;
  };
  
  // Resource metrics
  resources: {
    cpu: {
      mean: number;
      max: number;
      stddev: number;
    };
    memory: {
      mean: number;
      max: number;
      stddev: number;
    };
  };
}

export interface TestResults {
  testConfiguration: {
    name: string;
    architecture: 'p2p' | 'clientserver';
    clientCount: number;
    duration: number;
    startTime: number;
    endTime: number;
  };
  
  rawMetrics: ClientMetrics[];
  aggregatedMetrics: AggregatedMetrics;
  
  // Statistical analysis
  statistics: {
    sampleSize: number;
    confidenceInterval: {
      latency: [number, number];
      bandwidth: [number, number];
      frameRate: [number, number];
    };
  };
}

export class MetricsCollector extends EventEmitter {
  private rawMetrics: ClientMetrics[] = [];
  private testStartTime: number = 0;
  private testEndTime: number = 0;
  private testConfig: any = {};
  private outputDir: string;

  constructor(outputDir: string = './data') {
    super();
    this.outputDir = outputDir;
    this.ensureOutputDirectory();
  }

  private ensureOutputDirectory(): void {
    if (!existsSync(this.outputDir)) {
      mkdirSync(this.outputDir, { recursive: true });
    }
  }

  startTest(testConfig: any): void {
    this.testStartTime = Date.now();
    this.testConfig = testConfig;
    this.rawMetrics = [];
    
    console.log(`📊 Starting metrics collection for: ${testConfig.name}`);
  }

  collectMetric(metric: ClientMetrics): void {
    // Add additional computed metrics
    const enhancedMetric: ClientMetrics = {
      ...metric,
      // Calculate latency if we have frame transmission data
      latency: this.calculateLatency(metric)
    };
    
    this.rawMetrics.push(enhancedMetric);
    this.emit('metricCollected', enhancedMetric);
  }

  private calculateLatency(metric: ClientMetrics): number | undefined {
    // This is a simplified latency calculation
    // In a real implementation, you'd track frame timestamps
    // from sender to receiver
    
    if (metric.frameRate && metric.frameRate > 0) {
      // Estimate latency based on frame rate consistency
      const expectedFrameTime = 1000 / 30; // 30 FPS = 33.33ms per frame
      const actualFrameTime = 1000 / metric.frameRate;
      return Math.abs(actualFrameTime - expectedFrameTime);
    }
    
    return undefined;
  }

  endTest(): TestResults {
    this.testEndTime = Date.now();
    
    const aggregatedMetrics = this.aggregateMetrics();
    const statistics = this.calculateStatistics();
    
    const results: TestResults = {
      testConfiguration: {
        name: this.testConfig.name,
        architecture: this.testConfig.architecture,
        clientCount: this.testConfig.clientCount,
        duration: this.testEndTime - this.testStartTime,
        startTime: this.testStartTime,
        endTime: this.testEndTime
      },
      rawMetrics: this.rawMetrics,
      aggregatedMetrics,
      statistics
    };

    // Save results to files
    this.saveResults(results);
    
    console.log(`✅ Test completed: ${this.testConfig.name}`);
    console.log(`📈 Collected ${this.rawMetrics.length} metric points`);
    
    return results;
  }

  private aggregateMetrics(): AggregatedMetrics {
    const validMetrics = this.rawMetrics.filter(m => 
      m.connectionStatus === 'connected'
    );

    // Latency aggregation
    const latencies = validMetrics
      .map(m => m.latency)
      .filter(l => l !== undefined) as number[];
    
    // Bandwidth aggregation
    const bandwidths = validMetrics
      .map(m => m.bandwidth)
      .filter(b => b !== undefined) as number[];
    
    // Frame rate aggregation
    const frameRates = validMetrics
      .map(m => m.frameRate)
      .filter(f => f !== undefined) as number[];
    
    // CPU aggregation
    const cpuUsages = validMetrics
      .map(m => m.cpuUsage)
      .filter(c => c !== undefined) as number[];
    
    // Memory aggregation
    const memoryUsages = validMetrics
      .map(m => m.memoryUsage)
      .filter(m => m !== undefined) as number[];

    return {
      testName: this.testConfig.name,
      architecture: this.testConfig.architecture,
      timestamp: this.testStartTime,
      clientCount: this.testConfig.clientCount,
      duration: this.testEndTime - this.testStartTime,
      
      latency: {
        mean: this.calculateMean(latencies),
        median: this.calculateMedian(latencies),
        p95: this.calculatePercentile(latencies, 95),
        p99: this.calculatePercentile(latencies, 99),
        min: Math.min(...latencies),
        max: Math.max(...latencies),
        stddev: this.calculateStdDev(latencies)
      },
      
      bandwidth: {
        total: bandwidths.reduce((sum, b) => sum + b, 0),
        perClient: this.calculateMean(bandwidths),
        min: Math.min(...bandwidths),
        max: Math.max(...bandwidths),
        stddev: this.calculateStdDev(bandwidths)
      },
      
      frameRate: {
        mean: this.calculateMean(frameRates),
        median: this.calculateMedian(frameRates),
        min: Math.min(...frameRates),
        max: Math.max(...frameRates),
        stddev: this.calculateStdDev(frameRates)
      },
      
      stability: {
        connectionSuccess: (validMetrics.length / this.rawMetrics.length) * 100,
        disconnectionRate: this.calculateDisconnectionRate(),
        averageUptime: this.calculateAverageUptime()
      },
      
      resources: {
        cpu: {
          mean: this.calculateMean(cpuUsages),
          max: Math.max(...cpuUsages),
          stddev: this.calculateStdDev(cpuUsages)
        },
        memory: {
          mean: this.calculateMean(memoryUsages),
          max: Math.max(...memoryUsages),
          stddev: this.calculateStdDev(memoryUsages)
        }
      }
    };
  }

  private calculateStatistics(): TestResults['statistics'] {
    const validMetrics = this.rawMetrics.filter(m => 
      m.connectionStatus === 'connected'
    );

    const latencies = validMetrics.map(m => m.latency).filter(l => l !== undefined) as number[];
    const bandwidths = validMetrics.map(m => m.bandwidth).filter(b => b !== undefined) as number[];
    const frameRates = validMetrics.map(m => m.frameRate).filter(f => f !== undefined) as number[];

    return {
      sampleSize: validMetrics.length,
      confidenceInterval: {
        latency: this.calculateConfidenceInterval(latencies),
        bandwidth: this.calculateConfidenceInterval(bandwidths),
        frameRate: this.calculateConfidenceInterval(frameRates)
      }
    };
  }

  private calculateMean(values: number[]): number {
    if (values.length === 0) return 0;
    return values.reduce((sum, val) => sum + val, 0) / values.length;
  }

  private calculateMedian(values: number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 
      ? (sorted[mid - 1] + sorted[mid]) / 2 
      : sorted[mid];
  }

  private calculatePercentile(values: number[], percentile: number): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.floor((percentile / 100) * sorted.length);
    return sorted[Math.min(index, sorted.length - 1)];
  }

  private calculateStdDev(values: number[]): number {
    if (values.length === 0) return 0;
    const mean = this.calculateMean(values);
    const squaredDiffs = values.map(val => Math.pow(val - mean, 2));
    const avgSquaredDiff = this.calculateMean(squaredDiffs);
    return Math.sqrt(avgSquaredDiff);
  }

  private calculateDisconnectionRate(): number {
    const disconnectedMetrics = this.rawMetrics.filter(m => 
      m.connectionStatus === 'disconnected'
    );
    return (disconnectedMetrics.length / this.rawMetrics.length) * 100;
  }

  private calculateAverageUptime(): number {
    // Group metrics by client ID and calculate uptime per client
    const clientMetrics = new Map<string, ClientMetrics[]>();
    
    this.rawMetrics.forEach(metric => {
      if (!clientMetrics.has(metric.clientId)) {
        clientMetrics.set(metric.clientId, []);
      }
      clientMetrics.get(metric.clientId)!.push(metric);
    });

    const uptimes: number[] = [];
    
    clientMetrics.forEach((metrics, clientId) => {
      const connectedMetrics = metrics.filter(m => m.connectionStatus === 'connected');
      const uptime = (connectedMetrics.length / metrics.length) * 100;
      uptimes.push(uptime);
    });

    return this.calculateMean(uptimes);
  }

  private calculateConfidenceInterval(values: number[], confidence: number = 0.95): [number, number] {
    if (values.length === 0) return [0, 0];
    
    const mean = this.calculateMean(values);
    const stdErr = this.calculateStdDev(values) / Math.sqrt(values.length);
    
    // Using 1.96 for 95% confidence interval (approximation)
    const zScore = 1.96;
    const margin = zScore * stdErr;
    
    return [mean - margin, mean + margin];
  }

  private saveResults(results: TestResults): void {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const baseFilename = `${results.testConfiguration.name}_${results.testConfiguration.architecture}_${timestamp}`;
    
    // Save raw data as JSON
    const jsonPath = join(this.outputDir, `${baseFilename}.json`);
    writeFileSync(jsonPath, JSON.stringify(results, null, 2));
    
    // Save aggregated metrics as CSV
    const csvPath = join(this.outputDir, `${baseFilename}_summary.csv`);
    this.saveAggregatedCSV(results.aggregatedMetrics, csvPath);
    
    console.log(`💾 Results saved to: ${jsonPath}`);
    console.log(`📊 Summary saved to: ${csvPath}`);
  }

  private saveAggregatedCSV(metrics: AggregatedMetrics, filepath: string): void {
    const csvContent = [
      // Header
      'testName,architecture,clientCount,duration,latency_mean,latency_median,latency_p95,bandwidth_total,bandwidth_perClient,frameRate_mean,stability_success,cpu_mean,memory_mean',
      
      // Data row
      [
        metrics.testName,
        metrics.architecture,
        metrics.clientCount,
        metrics.duration,
        metrics.latency.mean.toFixed(2),
        metrics.latency.median.toFixed(2),
        metrics.latency.p95.toFixed(2),
        metrics.bandwidth.total.toFixed(2),
        metrics.bandwidth.perClient.toFixed(2),
        metrics.frameRate.mean.toFixed(2),
        metrics.stability.connectionSuccess.toFixed(2),
        metrics.resources.cpu.mean.toFixed(2),
        metrics.resources.memory.mean.toFixed(2)
      ].join(',')
    ].join('\n');
    
    writeFileSync(filepath, csvContent);
  }

  // Public method to get current metrics summary
  getCurrentSummary(): any {
    if (this.rawMetrics.length === 0) {
      return { message: 'No metrics collected yet' };
    }
    
    const recent = this.rawMetrics.slice(-10); // Last 10 metrics
    const connected = recent.filter(m => m.connectionStatus === 'connected').length;
    
    return {
      totalMetrics: this.rawMetrics.length,
      recentConnected: `${connected}/10`,
      testDuration: this.testStartTime ? Date.now() - this.testStartTime : 0,
      lastMetricTime: recent[recent.length - 1]?.timestamp || 0
    };
  }
}