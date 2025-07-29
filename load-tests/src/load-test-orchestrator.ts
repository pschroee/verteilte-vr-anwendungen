import { P2PLoadTest, P2PTestConfig } from './p2p-load-test';
import { ClientServerLoadTest, ClientServerTestConfig } from './clientserver-load-test';
import { TestResults } from './metrics-collector';
import chalk from 'chalk';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';

interface TestScenario {
  name: string;
  description: string;
  clientCount: number;
  duration: number;
  playerRatio: number;
  metrics: string[];
}

interface TestConfiguration {
  testScenarios: TestScenario[];
  testConfiguration: {
    warmupTime: number;
    cooldownTime: number;
    clientSpawnInterval: number;
    metricsCollectionInterval: number;
    runsPerScenario: number;
    maxRetries: number;
  };
  urls: {
    p2pClient: string;
    p2pVideo: string;
    clientServerClient: string;
    clientServerVideo: string;
  };
  servers: {
    p2pSignaling: string;
    clientServer: string;
    frontend: string;
  };
}

interface ComparisonResults {
  scenario: TestScenario;
  p2pResults: TestResults[];
  clientServerResults: TestResults[];
  comparison: {
    latencyComparison: {
      p2pMean: number;
      clientServerMean: number;
      winner: 'p2p' | 'clientserver';
      improvement: number;
    };
    bandwidthComparison: {
      p2pTotal: number;
      clientServerTotal: number;
      p2pPerClient: number;
      clientServerPerClient: number;
      winner: 'p2p' | 'clientserver';
    };
    stabilityComparison: {
      p2pStability: number;
      clientServerStability: number;
      winner: 'p2p' | 'clientserver';
    };
    resourceComparison: {
      p2pCPU: number;
      clientServerCPU: number;
      p2pMemory: number;
      clientServerMemory: number;
      winner: 'p2p' | 'clientserver';
    };
  };
}

export class LoadTestOrchestrator {
  private config!: TestConfiguration;
  private results: ComparisonResults[] = [];
  
  constructor(configPath: string = join(__dirname, '../config/scenarios.json')) {
    this.loadConfiguration(configPath);
    console.log(chalk.bold.magenta('\n🎭 Load Test Orchestrator Initialized'));
    console.log(chalk.magenta(`📋 Loaded ${this.config.testScenarios.length} test scenarios`));
  }

  private loadConfiguration(configPath: string): void {
    try {
      const configData = readFileSync(configPath, 'utf-8');
      this.config = JSON.parse(configData);
    } catch (error) {
      console.error(chalk.red('❌ Failed to load configuration:'), error);
      throw new Error(`Could not load test configuration from ${configPath}`);
    }
  }

  async runFullComparison(): Promise<void> {
    console.log(chalk.bold.cyan('\n🚀 Starting Full P2P vs Client-Server Comparison'));
    console.log(chalk.cyan('══════════════════════════════════════════════════════════════'));
    
    const startTime = Date.now();
    
    try {
      for (let i = 0; i < this.config.testScenarios.length; i++) {
        const scenario = this.config.testScenarios[i];
        
        console.log(chalk.bold.yellow(`\n📊 Running Scenario ${i + 1}/${this.config.testScenarios.length}: ${scenario.name}`));
        console.log(chalk.yellow(`📝 ${scenario.description}`));
        console.log(chalk.yellow(`👥 ${scenario.clientCount} clients, ${scenario.duration / 1000}s duration`));
        
        const comparisonResult = await this.runScenarioComparison(scenario);
        this.results.push(comparisonResult);
        
        // Print immediate comparison results
        this.printScenarioComparison(comparisonResult);
        
        // Brief pause between scenarios
        if (i < this.config.testScenarios.length - 1) {
          console.log(chalk.gray('\n⏳ Pausing between scenarios...'));
          await this.sleep(10000); // 10 second pause
        }
      }
      
      // Generate final academic report
      await this.generateAcademicReport();
      
      const totalTime = (Date.now() - startTime) / 1000 / 60; // minutes
      console.log(chalk.bold.green(`\n🎉 Full comparison completed in ${totalTime.toFixed(1)} minutes!`));
      
    } catch (error) {
      console.error(chalk.bold.red('\n💥 Comparison failed:'), error);
      throw error;
    }
  }

  private async runScenarioComparison(scenario: TestScenario): Promise<ComparisonResults> {
    const p2pResults: TestResults[] = [];
    const clientServerResults: TestResults[] = [];
    
    // Run P2P tests
    console.log(chalk.cyan(`\n🔗 Running P2P tests for scenario: ${scenario.name}`));
    for (let run = 1; run <= this.config.testConfiguration.runsPerScenario; run++) {
      console.log(chalk.cyan(`  Run ${run}/${this.config.testConfiguration.runsPerScenario}`));
      
      const p2pConfig: P2PTestConfig = {
        name: `${scenario.name}_p2p_run${run}`,
        clientCount: scenario.clientCount,
        duration: scenario.duration,
        playerRatio: scenario.playerRatio,
        urls: {
          p2pClient: this.config.urls.p2pClient,
          p2pVideo: this.config.urls.p2pVideo
        },
        warmupTime: this.config.testConfiguration.warmupTime,
        cooldownTime: this.config.testConfiguration.cooldownTime,
        clientSpawnInterval: this.config.testConfiguration.clientSpawnInterval
      };
      
      const p2pTest = new P2PLoadTest();
      try {
        const p2pResult = await Promise.race([
          p2pTest.runTest(p2pConfig),
          this.createTimeout(scenario.duration + 120000) // Test duration + 2 min buffer
        ]);
        p2pResults.push(p2pResult);
      } catch (error) {
        console.error(chalk.red(`❌ P2P Load Test Failed: ${(error as Error).message}`));
        // Create dummy result to continue with comparison
        p2pResults.push({
          testConfiguration: {
            name: p2pConfig.name,
            architecture: 'p2p',
            clientCount: scenario.clientCount,
            duration: scenario.duration,
            startTime: Date.now(),
            endTime: Date.now()
          },
          rawMetrics: [],
          aggregatedMetrics: {
            testName: p2pConfig.name,
            architecture: 'p2p',
            timestamp: Date.now(),
            clientCount: scenario.clientCount,
            duration: scenario.duration,
            latency: { mean: 0, median: 0, p95: 0, p99: 0, min: 0, max: 0, stddev: 0 },
            bandwidth: { total: 0, perClient: 0, min: 0, max: 0, stddev: 0 },
            frameRate: { mean: 0, median: 0, min: 0, max: 0, stddev: 0 },
            stability: { connectionSuccess: 0, disconnectionRate: 0, averageUptime: 0 },
            resources: { cpu: { mean: 0, max: 0, stddev: 0 }, memory: { mean: 0, max: 0, stddev: 0 } }
          },
          statistics: {
            sampleSize: 0,
            confidenceInterval: {
              latency: [0, 0],
              bandwidth: [0, 0],
              frameRate: [0, 0]
            }
          }
        });
      }
      
      // Short break between runs
      if (run < this.config.testConfiguration.runsPerScenario) {
        await this.sleep(5000);
      }
    }
    
    // Brief pause between architectures
    console.log(chalk.gray('\n⏳ Switching to Client-Server architecture...'));
    await this.sleep(15000);
    
    // Run Client-Server tests
    console.log(chalk.green(`\n🏗️  Running Client-Server tests for scenario: ${scenario.name}`));
    for (let run = 1; run <= this.config.testConfiguration.runsPerScenario; run++) {
      console.log(chalk.green(`  Run ${run}/${this.config.testConfiguration.runsPerScenario}`));
      
      const clientServerConfig: ClientServerTestConfig = {
        name: `${scenario.name}_clientserver_run${run}`,
        clientCount: scenario.clientCount,
        duration: scenario.duration,
        playerRatio: scenario.playerRatio,
        urls: {
          clientServerClient: this.config.urls.clientServerClient,
          clientServerVideo: this.config.urls.clientServerVideo
        },
        warmupTime: this.config.testConfiguration.warmupTime,
        cooldownTime: this.config.testConfiguration.cooldownTime,
        clientSpawnInterval: this.config.testConfiguration.clientSpawnInterval
      };
      
      const clientServerTest = new ClientServerLoadTest();
      try {
        const clientServerResult = await Promise.race([
          clientServerTest.runTest(clientServerConfig),
          this.createTimeout(scenario.duration + 120000) // Test duration + 2 min buffer
        ]);
        clientServerResults.push(clientServerResult);
      } catch (error) {
        console.error(chalk.red(`❌ Client-Server Load Test Failed: ${(error as Error).message}`));
        // Create dummy result to continue with comparison
        clientServerResults.push({
          testConfiguration: {
            name: clientServerConfig.name,
            architecture: 'clientserver',
            clientCount: scenario.clientCount,
            duration: scenario.duration,
            startTime: Date.now(),
            endTime: Date.now()
          },
          rawMetrics: [],
          aggregatedMetrics: {
            testName: clientServerConfig.name,
            architecture: 'clientserver',
            timestamp: Date.now(),
            clientCount: scenario.clientCount,
            duration: scenario.duration,
            latency: { mean: 0, median: 0, p95: 0, p99: 0, min: 0, max: 0, stddev: 0 },
            bandwidth: { total: 0, perClient: 0, min: 0, max: 0, stddev: 0 },
            frameRate: { mean: 0, median: 0, min: 0, max: 0, stddev: 0 },
            stability: { connectionSuccess: 0, disconnectionRate: 0, averageUptime: 0 },
            resources: { cpu: { mean: 0, max: 0, stddev: 0 }, memory: { mean: 0, max: 0, stddev: 0 } }
          },
          statistics: {
            sampleSize: 0,
            confidenceInterval: {
              latency: [0, 0],
              bandwidth: [0, 0],
              frameRate: [0, 0]
            }
          }
        });
      }
      
      // Short break between runs
      if (run < this.config.testConfiguration.runsPerScenario) {
        await this.sleep(5000);
      }
    }
    
    // Calculate comparison metrics
    const comparison = this.calculateComparison(p2pResults, clientServerResults);
    
    return {
      scenario,
      p2pResults,
      clientServerResults,
      comparison
    };
  }

  private calculateComparison(p2pResults: TestResults[], clientServerResults: TestResults[]): ComparisonResults['comparison'] {
    // Calculate averages across runs
    const p2pAvg = this.averageResults(p2pResults);
    const csAvg = this.averageResults(clientServerResults);
    
    return {
      latencyComparison: {
        p2pMean: p2pAvg.latency.mean,
        clientServerMean: csAvg.latency.mean,
        winner: p2pAvg.latency.mean < csAvg.latency.mean ? 'p2p' : 'clientserver',
        improvement: Math.abs((p2pAvg.latency.mean - csAvg.latency.mean) / Math.max(p2pAvg.latency.mean, csAvg.latency.mean)) * 100
      },
      bandwidthComparison: {
        p2pTotal: p2pAvg.bandwidth.total,
        clientServerTotal: csAvg.bandwidth.total,
        p2pPerClient: p2pAvg.bandwidth.perClient,
        clientServerPerClient: csAvg.bandwidth.perClient,
        winner: csAvg.bandwidth.perClient < p2pAvg.bandwidth.perClient ? 'clientserver' : 'p2p'
      },
      stabilityComparison: {
        p2pStability: p2pAvg.stability.connectionSuccess,
        clientServerStability: csAvg.stability.connectionSuccess,
        winner: p2pAvg.stability.connectionSuccess > csAvg.stability.connectionSuccess ? 'p2p' : 'clientserver'
      },
      resourceComparison: {
        p2pCPU: p2pAvg.resources.cpu.mean,
        clientServerCPU: csAvg.resources.cpu.mean,
        p2pMemory: p2pAvg.resources.memory.mean,
        clientServerMemory: csAvg.resources.memory.mean,
        winner: (p2pAvg.resources.cpu.mean + p2pAvg.resources.memory.mean) < 
                (csAvg.resources.cpu.mean + csAvg.resources.memory.mean) ? 'p2p' : 'clientserver'
      }
    };
  }

  private averageResults(results: TestResults[]): TestResults['aggregatedMetrics'] {
    if (results.length === 0) throw new Error('No results to average');
    
    const first = results[0].aggregatedMetrics;
    const sums = {
      latency: { mean: 0, median: 0, p95: 0, p99: 0, min: 0, max: 0, stddev: 0 },
      bandwidth: { total: 0, perClient: 0, min: 0, max: 0, stddev: 0 },
      frameRate: { mean: 0, median: 0, min: 0, max: 0, stddev: 0 },
      stability: { connectionSuccess: 0, disconnectionRate: 0, averageUptime: 0 },
      resources: {
        cpu: { mean: 0, max: 0, stddev: 0 },
        memory: { mean: 0, max: 0, stddev: 0 }
      }
    };
    
    // Sum all values
    results.forEach(result => {
      const m = result.aggregatedMetrics;
      sums.latency.mean += m.latency.mean;
      sums.latency.median += m.latency.median;
      sums.latency.p95 += m.latency.p95;
      sums.bandwidth.total += m.bandwidth.total;
      sums.bandwidth.perClient += m.bandwidth.perClient;
      sums.frameRate.mean += m.frameRate.mean;
      sums.stability.connectionSuccess += m.stability.connectionSuccess;
      sums.resources.cpu.mean += m.resources.cpu.mean;
      sums.resources.memory.mean += m.resources.memory.mean;
    });
    
    // Calculate averages
    const count = results.length;
    return {
      testName: first.testName,
      architecture: first.architecture,
      timestamp: first.timestamp,
      clientCount: first.clientCount,
      duration: first.duration,
      latency: {
        mean: sums.latency.mean / count,
        median: sums.latency.median / count,
        p95: sums.latency.p95 / count,
        p99: first.latency.p99,
        min: first.latency.min,
        max: first.latency.max,
        stddev: first.latency.stddev
      },
      bandwidth: {
        total: sums.bandwidth.total / count,
        perClient: sums.bandwidth.perClient / count,
        min: first.bandwidth.min,
        max: first.bandwidth.max,
        stddev: first.bandwidth.stddev
      },
      frameRate: {
        mean: sums.frameRate.mean / count,
        median: first.frameRate.median,
        min: first.frameRate.min,
        max: first.frameRate.max,
        stddev: first.frameRate.stddev
      },
      stability: {
        connectionSuccess: sums.stability.connectionSuccess / count,
        disconnectionRate: first.stability.disconnectionRate,
        averageUptime: first.stability.averageUptime
      },
      resources: {
        cpu: {
          mean: sums.resources.cpu.mean / count,
          max: first.resources.cpu.max,
          stddev: first.resources.cpu.stddev
        },
        memory: {
          mean: sums.resources.memory.mean / count,
          max: first.resources.memory.max,
          stddev: first.resources.memory.stddev
        }
      }
    };
  }

  private printScenarioComparison(result: ComparisonResults): void {
    const { scenario, comparison } = result;
    
    console.log(chalk.bold.magenta(`\n📊 Comparison Results: ${scenario.name}`));
    console.log(chalk.magenta('═══════════════════════════════════════════════════'));
    
    // Latency comparison
    console.log(chalk.yellow('⚡ Latency:'));
    console.log(`  P2P: ${comparison.latencyComparison.p2pMean.toFixed(2)}ms`);
    console.log(`  Client-Server: ${comparison.latencyComparison.clientServerMean.toFixed(2)}ms`);
    console.log(`  Winner: ${chalk.bold(comparison.latencyComparison.winner.toUpperCase())} (${comparison.latencyComparison.improvement.toFixed(1)}% better)`);
    
    // Bandwidth comparison
    console.log(chalk.blue('\n📡 Bandwidth Per Client:'));
    console.log(`  P2P: ${comparison.bandwidthComparison.p2pPerClient.toFixed(2)} Mbps`);
    console.log(`  Client-Server: ${comparison.bandwidthComparison.clientServerPerClient.toFixed(2)} Mbps`);
    console.log(`  Winner: ${chalk.bold(comparison.bandwidthComparison.winner.toUpperCase())}`);
    
    // Stability comparison
    console.log(chalk.green('\n🔗 Stability:'));
    console.log(`  P2P: ${comparison.stabilityComparison.p2pStability.toFixed(1)}%`);
    console.log(`  Client-Server: ${comparison.stabilityComparison.clientServerStability.toFixed(1)}%`);
    console.log(`  Winner: ${chalk.bold(comparison.stabilityComparison.winner.toUpperCase())}`);
    
    console.log(chalk.magenta('═══════════════════════════════════════════════════'));
  }

  private async generateAcademicReport(): Promise<void> {
    console.log(chalk.bold.blue('\n📝 Generating Academic Report...'));
    
    // Ensure reports directory exists
    const reportsDir = join(__dirname, '../reports');
    if (!existsSync(reportsDir)) {
      const fsExtra = require('fs-extra');
      fsExtra.ensureDirSync(reportsDir);
    }
    
    // Save detailed results as JSON
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const resultsPath = join(reportsDir, `comparison_results_${timestamp}.json`);
    writeFileSync(resultsPath, JSON.stringify(this.results, null, 2));
    
    // Generate CSV summary for statistical analysis
    await this.generateCSVSummary(timestamp);
    
    // Generate HTML report
    await this.generateHTMLReport(timestamp);
    
    console.log(chalk.green(`✅ Academic report generated: ./reports/`));
  }

  private async generateCSVSummary(timestamp: string): Promise<void> {
    const csvPath = join(__dirname, '../reports', `academic_summary_${timestamp}.csv`);
    
    const headers = [
      'scenario', 'architecture', 'clientCount', 'latency_mean', 'latency_p95',
      'bandwidth_total', 'bandwidth_perClient', 'frameRate_mean', 'stability_success',
      'cpu_mean', 'memory_mean', 'connections_count'
    ];
    
    const rows: string[] = [headers.join(',')];
    
    this.results.forEach(result => {
      // Add P2P data
      result.p2pResults.forEach((p2pResult, runIndex) => {
        const m = p2pResult.aggregatedMetrics;
        const connectionCount = m.clientCount * (m.clientCount - 1) / 2; // P2P connections
        
        rows.push([
          `${result.scenario.name}_run${runIndex + 1}`,
          'p2p',
          m.clientCount,
          m.latency.mean.toFixed(2),
          m.latency.p95.toFixed(2),
          m.bandwidth.total.toFixed(2),
          m.bandwidth.perClient.toFixed(2),
          m.frameRate.mean.toFixed(2),
          m.stability.connectionSuccess.toFixed(2),
          m.resources.cpu.mean.toFixed(2),
          m.resources.memory.mean.toFixed(2),
          connectionCount
        ].join(','));
      });
      
      // Add Client-Server data
      result.clientServerResults.forEach((csResult, runIndex) => {
        const m = csResult.aggregatedMetrics;
        const connectionCount = m.clientCount; // Linear connections
        
        rows.push([
          `${result.scenario.name}_run${runIndex + 1}`,
          'clientserver',
          m.clientCount,
          m.latency.mean.toFixed(2),
          m.latency.p95.toFixed(2),
          m.bandwidth.total.toFixed(2),
          m.bandwidth.perClient.toFixed(2),
          m.frameRate.mean.toFixed(2),
          m.stability.connectionSuccess.toFixed(2),
          m.resources.cpu.mean.toFixed(2),
          m.resources.memory.mean.toFixed(2),
          connectionCount
        ].join(','));
      });
    });
    
    writeFileSync(csvPath, rows.join('\n'));
    console.log(chalk.blue(`📊 CSV summary saved: ${csvPath}`));
  }

  private async generateHTMLReport(timestamp: string): Promise<void> {
    // This would generate a comprehensive HTML report with charts
    // For now, just save a summary
    const htmlPath = join(__dirname, '../reports', `comparison_report_${timestamp}.html`);
    
    let html = `
<!DOCTYPE html>
<html>
<head>
    <title>P2P vs Client-Server VR Streaming Comparison</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 40px; }
        .scenario { margin: 20px 0; padding: 20px; border: 1px solid #ddd; }
        .metric { margin: 10px 0; }
        .winner { font-weight: bold; color: green; }
        table { border-collapse: collapse; width: 100%; }
        th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
        th { background-color: #f2f2f2; }
    </style>
</head>
<body>
    <h1>P2P vs Client-Server VR Streaming Performance Comparison</h1>
    <p>Generated: ${new Date().toISOString()}</p>
    
    <h2>Executive Summary</h2>
    <p>This report compares the performance of P2P and Client-Server architectures for VR video streaming across ${this.results.length} different scenarios.</p>
`;

    this.results.forEach(result => {
      html += `
    <div class="scenario">
        <h3>${result.scenario.name} (${result.scenario.clientCount} clients)</h3>
        <table>
            <tr><th>Metric</th><th>P2P</th><th>Client-Server</th><th>Winner</th></tr>
            <tr>
                <td>Latency (ms)</td>
                <td>${result.comparison.latencyComparison.p2pMean.toFixed(2)}</td>
                <td>${result.comparison.latencyComparison.clientServerMean.toFixed(2)}</td>
                <td class="winner">${result.comparison.latencyComparison.winner.toUpperCase()}</td>
            </tr>
            <tr>
                <td>Bandwidth per Client (Mbps)</td>
                <td>${result.comparison.bandwidthComparison.p2pPerClient.toFixed(2)}</td>
                <td>${result.comparison.bandwidthComparison.clientServerPerClient.toFixed(2)}</td>
                <td class="winner">${result.comparison.bandwidthComparison.winner.toUpperCase()}</td>
            </tr>
            <tr>
                <td>Stability (%)</td>
                <td>${result.comparison.stabilityComparison.p2pStability.toFixed(1)}</td>
                <td>${result.comparison.stabilityComparison.clientServerStability.toFixed(1)}</td>
                <td class="winner">${result.comparison.stabilityComparison.winner.toUpperCase()}</td>
            </tr>
        </table>
    </div>`;
    });

    html += `
</body>
</html>`;
    
    writeFileSync(htmlPath, html);
    console.log(chalk.blue(`📄 HTML report saved: ${htmlPath}`));
  }

  private createTimeout(ms: number): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`Test timed out after ${ms}ms`)), ms);
    });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Public method to run specific scenario
  async runSingleScenario(scenarioName: string): Promise<void> {
    const scenario = this.config.testScenarios.find(s => s.name === scenarioName);
    if (!scenario) {
      throw new Error(`Scenario '${scenarioName}' not found`);
    }
    
    console.log(chalk.bold.cyan(`\n🎯 Running Single Scenario: ${scenarioName}`));
    const result = await this.runScenarioComparison(scenario);
    this.results = [result];
    this.printScenarioComparison(result);
    await this.generateAcademicReport();
  }
}

// CLI interface
if (require.main === module) {
  const args = process.argv.slice(2);
  const orchestrator = new LoadTestOrchestrator();
  
  if (args.length > 0 && args[0] === 'single') {
    const scenarioName = args[1];
    if (!scenarioName) {
      console.error(chalk.red('❌ Please specify a scenario name for single test'));
      process.exit(1);
    }
    
    orchestrator.runSingleScenario(scenarioName)
      .then(() => process.exit(0))
      .catch((error) => {
        console.error(chalk.red('❌ Single scenario test failed:'), error);
        process.exit(1);
      });
  } else {
    orchestrator.runFullComparison()
      .then(() => process.exit(0))
      .catch((error) => {
        console.error(chalk.red('❌ Full comparison failed:'), error);
        process.exit(1);
      });
  }
}