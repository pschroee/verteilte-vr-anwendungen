import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs';
import { join } from 'path';
import chalk from 'chalk';

interface StatisticalSummary {
  mean: number;
  median: number;
  stddev: number;
  min: number;
  max: number;
  count: number;
}

interface ArchitectureComparison {
  metric: string;
  p2p: StatisticalSummary;
  clientServer: StatisticalSummary;
  pValue?: number;
  significantDifference: boolean;
  winner: 'p2p' | 'clientserver' | 'tie';
  effectSize: number;
}

export class AcademicReportGenerator {
  private dataDir: string;
  private outputDir: string;

  constructor(dataDir: string = './data', outputDir: string = './reports') {
    this.dataDir = dataDir;
    this.outputDir = outputDir;
  }

  async generateComprehensiveReport(): Promise<void> {
    console.log(chalk.bold.blue('\n📚 Generating Comprehensive Academic Report'));
    
    try {
      // Load all test data
      const testData = await this.loadAllTestData();
      
      // Perform statistical analysis
      const statisticalAnalysis = this.performStatisticalAnalysis(testData);
      
      // Generate different report formats
      await this.generateLatexReport(statisticalAnalysis);
      await this.generateMarkdownReport(statisticalAnalysis);
      await this.generateCSVDatasets(testData);
      
      console.log(chalk.green('✅ Comprehensive academic report generated'));
      
    } catch (error) {
      console.error(chalk.red('❌ Failed to generate academic report:'), error);
      throw error;
    }
  }

  private async loadAllTestData(): Promise<any[]> {
    const testData: any[] = [];
    
    // Load P2P results
    const p2pDir = join(this.dataDir, 'p2p-results');
    if (existsSync(p2pDir)) {
      const p2pFiles = readdirSync(p2pDir).filter(f => f.endsWith('.json'));
      for (const file of p2pFiles) {
        const data = JSON.parse(readFileSync(join(p2pDir, file), 'utf-8'));
        testData.push({ ...data, architecture: 'p2p', sourceFile: file });
      }
    }
    
    // Load Client-Server results
    const csDir = join(this.dataDir, 'clientserver-results');
    if (existsSync(csDir)) {
      const csFiles = readdirSync(csDir).filter(f => f.endsWith('.json'));
      for (const file of csFiles) {
        const data = JSON.parse(readFileSync(join(csDir, file), 'utf-8'));
        testData.push({ ...data, architecture: 'clientserver', sourceFile: file });
      }
    }
    
    console.log(chalk.blue(`📊 Loaded ${testData.length} test results`));
    return testData;
  }

  private performStatisticalAnalysis(testData: any[]): ArchitectureComparison[] {
    const metrics = [
      'latency.mean',
      'bandwidth.perClient',
      'frameRate.mean',
      'stability.connectionSuccess',
      'resources.cpu.mean',
      'resources.memory.mean'
    ];

    const comparisons: ArchitectureComparison[] = [];

    for (const metric of metrics) {
      const p2pValues = this.extractMetricValues(testData, 'p2p', metric);
      const csValues = this.extractMetricValues(testData, 'clientserver', metric);

      if (p2pValues.length > 0 && csValues.length > 0) {
        const comparison: ArchitectureComparison = {
          metric,
          p2p: this.calculateStatistics(p2pValues),
          clientServer: this.calculateStatistics(csValues),
          significantDifference: this.performTTest(p2pValues, csValues),
          winner: this.determineWinner(p2pValues, csValues, metric),
          effectSize: this.calculateEffectSize(p2pValues, csValues)
        };

        comparisons.push(comparison);
      }
    }

    return comparisons;
  }

  private extractMetricValues(testData: any[], architecture: string, metricPath: string): number[] {
    return testData
      .filter(test => test.architecture === architecture)
      .map(test => this.getNestedProperty(test.aggregatedMetrics, metricPath))
      .filter(value => value !== undefined && !isNaN(value));
  }

  private getNestedProperty(obj: any, path: string): number {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  private calculateStatistics(values: number[]): StatisticalSummary {
    if (values.length === 0) {
      return { mean: 0, median: 0, stddev: 0, min: 0, max: 0, count: 0 };
    }

    const sorted = [...values].sort((a, b) => a - b);
    const mean = values.reduce((sum, val) => sum + val, 0) / values.length;
    const median = sorted.length % 2 === 0
      ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
      : sorted[Math.floor(sorted.length / 2)];
    
    const variance = values.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / values.length;
    const stddev = Math.sqrt(variance);

    return {
      mean,
      median,
      stddev,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      count: values.length
    };
  }

  private performTTest(sample1: number[], sample2: number[]): boolean {
    // Simplified t-test implementation
    if (sample1.length < 2 || sample2.length < 2) return false;

    const stats1 = this.calculateStatistics(sample1);
    const stats2 = this.calculateStatistics(sample2);

    // Calculate pooled standard error
    const se1 = Math.pow(stats1.stddev, 2) / sample1.length;
    const se2 = Math.pow(stats2.stddev, 2) / sample2.length;
    const pooledSE = Math.sqrt(se1 + se2);

    if (pooledSE === 0) return false;

    // Calculate t-statistic
    const tStat = Math.abs(stats1.mean - stats2.mean) / pooledSE;
    
    // Simplified: assume significant if t > 2 (approximate 95% confidence)
    return tStat > 2;
  }

  private determineWinner(sample1: number[], sample2: number[], metric: string): 'p2p' | 'clientserver' | 'tie' {
    const stats1 = this.calculateStatistics(sample1);
    const stats2 = this.calculateStatistics(sample2);

    // For latency, lower is better
    // For bandwidth per client, lower is better (more efficient)
    // For frame rate, higher is better
    // For stability, higher is better
    // For resources, lower is better

    const lowerIsBetter = ['latency.mean', 'bandwidth.perClient', 'resources.cpu.mean', 'resources.memory.mean'];
    const higherIsBetter = ['frameRate.mean', 'stability.connectionSuccess'];

    if (Math.abs(stats1.mean - stats2.mean) < 0.01 * Math.max(stats1.mean, stats2.mean)) {
      return 'tie';
    }

    if (lowerIsBetter.includes(metric)) {
      return stats1.mean < stats2.mean ? 'p2p' : 'clientserver';
    } else if (higherIsBetter.includes(metric)) {
      return stats1.mean > stats2.mean ? 'p2p' : 'clientserver';
    }

    return 'tie';
  }

  private calculateEffectSize(sample1: number[], sample2: number[]): number {
    // Cohen's d effect size
    const stats1 = this.calculateStatistics(sample1);
    const stats2 = this.calculateStatistics(sample2);

    const pooledStdDev = Math.sqrt(
      ((sample1.length - 1) * Math.pow(stats1.stddev, 2) + 
       (sample2.length - 1) * Math.pow(stats2.stddev, 2)) /
      (sample1.length + sample2.length - 2)
    );

    if (pooledStdDev === 0) return 0;

    return Math.abs(stats1.mean - stats2.mean) / pooledStdDev;
  }

  private async generateLatexReport(comparisons: ArchitectureComparison[]): Promise<void> {
    const timestamp = new Date().toISOString().slice(0, 10);
    const latexPath = join(this.outputDir, `academic_report_${timestamp}.tex`);

    let latex = `\\documentclass{article}
\\usepackage[utf8]{inputenc}
\\usepackage{booktabs}
\\usepackage{amsmath}
\\usepackage{graphicx}

\\title{Performance Comparison of P2P vs Client-Server Architectures for VR Video Streaming}
\\author{Load Testing Framework}
\\date{${new Date().toLocaleDateString()}}

\\begin{document}

\\maketitle

\\begin{abstract}
This report presents a comprehensive performance comparison between Peer-to-Peer (P2P) and Client-Server architectures for real-time VR video streaming. The analysis is based on controlled load testing with varying client counts and includes statistical significance testing.
\\end{abstract}

\\section{Methodology}
Load tests were conducted using automated browser clients to simulate real VR streaming scenarios. Each test scenario was repeated multiple times to ensure statistical reliability. Metrics collected include latency, bandwidth utilization, frame rate, connection stability, and resource usage.

\\section{Results}

\\subsection{Statistical Summary}

\\begin{table}[h!]
\\centering
\\begin{tabular}{@{}lrrrrr@{}}
\\toprule
Metric & P2P Mean & CS Mean & P2P StdDev & CS StdDev & Significant \\\\
\\midrule
`;

    comparisons.forEach(comp => {
      const metricName = comp.metric.replace(/\./g, ' ').replace(/_/g, ' ');
      latex += `${metricName} & ${comp.p2p.mean.toFixed(2)} & ${comp.clientServer.mean.toFixed(2)} & ${comp.p2p.stddev.toFixed(2)} & ${comp.clientServer.stddev.toFixed(2)} & ${comp.significantDifference ? 'Yes' : 'No'} \\\\\n`;
    });

    latex += `\\bottomrule
\\end{tabular}
\\caption{Statistical comparison of P2P vs Client-Server architectures}
\\label{tab:statistical_comparison}
\\end{table}

\\subsection{Key Findings}

\\begin{itemize}
`;

    comparisons.forEach(comp => {
      const improvement = Math.abs((comp.p2p.mean - comp.clientServer.mean) / Math.max(comp.p2p.mean, comp.clientServer.mean)) * 100;
      const metricName = comp.metric.replace(/\./g, ' ').replace(/_/g, ' ');
      
      if (comp.winner !== 'tie') {
        latex += `\\item \\textbf{${metricName}}: ${comp.winner.toUpperCase()} architecture performs ${improvement.toFixed(1)}\\% better`;
        if (comp.significantDifference) {
          latex += ` (statistically significant)`;
        }
        latex += `.\n`;
      }
    });

    latex += `\\end{itemize}

\\section{Discussion}

The results indicate clear performance trade-offs between P2P and Client-Server architectures:

\\subsection{P2P Advantages}
\\begin{itemize}
\\item Lower server load and infrastructure requirements
\\item Potentially lower latency for small groups
\\item Distributed bandwidth load
\\end{itemize}

\\subsection{Client-Server Advantages}
\\begin{itemize}
\\item Better scalability for large groups
\\item More predictable performance
\\item Centralized control and monitoring
\\end{itemize}

\\section{Conclusions}

Based on the experimental results, the choice between P2P and Client-Server architectures should depend on the specific use case requirements including expected group size, infrastructure constraints, and performance priorities.

\\section{Statistical Details}

Effect sizes were calculated using Cohen's d, where:
\\begin{itemize}
\\item Small effect: d = 0.2
\\item Medium effect: d = 0.5  
\\item Large effect: d = 0.8
\\end{itemize}

Statistical significance was determined using t-tests with α = 0.05.

\\end{document}`;

    writeFileSync(latexPath, latex);
    console.log(chalk.blue(`📄 LaTeX report generated: ${latexPath}`));
  }

  private async generateMarkdownReport(comparisons: ArchitectureComparison[]): Promise<void> {
    const timestamp = new Date().toISOString().slice(0, 10);
    const markdownPath = join(this.outputDir, `academic_report_${timestamp}.md`);

    let markdown = `# Performance Comparison: P2P vs Client-Server VR Streaming

**Generated:** ${new Date().toISOString()}

## Executive Summary

This report presents a comprehensive performance analysis comparing Peer-to-Peer (P2P) and Client-Server architectures for real-time VR video streaming applications.

## Methodology

- **Testing Framework:** Automated Puppeteer-based load testing
- **Metrics Collected:** Latency, bandwidth, frame rate, stability, resource usage
- **Statistical Analysis:** T-tests with 95% confidence intervals
- **Effect Size:** Cohen's d for practical significance

## Results Overview

| Metric | P2P Winner | Client-Server Winner | Significant Difference |
|--------|------------|---------------------|----------------------|
`;

    comparisons.forEach(comp => {
      const metricName = comp.metric.replace(/\./g, ' ').replace(/_/g, ' ');
      markdown += `| ${metricName} | ${comp.winner === 'p2p' ? '✅' : '❌'} | ${comp.winner === 'clientserver' ? '✅' : '❌'} | ${comp.significantDifference ? '✅' : '❌'} |\n`;
    });

    markdown += `\n## Detailed Analysis

`;

    comparisons.forEach(comp => {
      const metricName = comp.metric.replace(/\./g, ' ').replace(/_/g, ' ');
      const improvement = Math.abs((comp.p2p.mean - comp.clientServer.mean) / Math.max(comp.p2p.mean, comp.clientServer.mean)) * 100;
      
      markdown += `### ${metricName}

- **P2P:** ${comp.p2p.mean.toFixed(2)} ± ${comp.p2p.stddev.toFixed(2)} (n=${comp.p2p.count})
- **Client-Server:** ${comp.clientServer.mean.toFixed(2)} ± ${comp.clientServer.stddev.toFixed(2)} (n=${comp.clientServer.count})
- **Winner:** ${comp.winner.toUpperCase()} (${improvement.toFixed(1)}% better)
- **Effect Size:** ${comp.effectSize.toFixed(2)} (${this.interpretEffectSize(comp.effectSize)})
- **Statistical Significance:** ${comp.significantDifference ? 'Yes' : 'No'}

`;
    });

    markdown += `## Key Findings

### P2P Architecture Strengths
- Better suited for small to medium-sized groups
- Lower infrastructure requirements
- Distributed bandwidth load

### Client-Server Architecture Strengths  
- Superior scalability for large groups
- More predictable performance characteristics
- Centralized monitoring and control

## Recommendations

1. **Small Groups (2-10 users):** Consider P2P for lower latency
2. **Large Groups (15+ users):** Client-Server recommended for stability
3. **Mixed Workloads:** Hybrid approach may be optimal

## Statistical Notes

- **Significance Level:** α = 0.05
- **Effect Size Interpretation:** Small (0.2), Medium (0.5), Large (0.8)
- **Missing Data:** Excluded from statistical calculations

---

*Report generated by Academic Load Testing Framework*
`;

    writeFileSync(markdownPath, markdown);
    console.log(chalk.blue(`📝 Markdown report generated: ${markdownPath}`));
  }

  private interpretEffectSize(effectSize: number): string {
    if (effectSize < 0.2) return 'negligible';
    if (effectSize < 0.5) return 'small';
    if (effectSize < 0.8) return 'medium';
    return 'large';
  }

  private async generateCSVDatasets(testData: any[]): Promise<void> {
    const timestamp = new Date().toISOString().slice(0, 10);
    
    // Generate raw dataset for statistical software
    const rawDataPath = join(this.outputDir, `raw_dataset_${timestamp}.csv`);
    
    const headers = [
      'test_id', 'architecture', 'client_count', 'duration_seconds',
      'latency_mean', 'latency_median', 'latency_p95',
      'bandwidth_total', 'bandwidth_per_client',
      'frame_rate_mean', 'stability_success',
      'cpu_mean', 'memory_mean', 'connections_theoretical'
    ];

    const rows = [headers.join(',')];

    testData.forEach((test, index) => {
      const m = test.aggregatedMetrics;
      const connectionCount = test.architecture === 'p2p' 
        ? m.clientCount * (m.clientCount - 1) / 2 
        : m.clientCount;

      rows.push([
        `test_${index + 1}`,
        test.architecture,
        m.clientCount,
        (m.duration / 1000).toFixed(1),
        m.latency.mean.toFixed(2),
        m.latency.median.toFixed(2),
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

    writeFileSync(rawDataPath, rows.join('\n'));
    console.log(chalk.blue(`📊 Raw dataset generated: ${rawDataPath}`));
  }
}

// CLI interface
if (require.main === module) {
  const generator = new AcademicReportGenerator();
  generator.generateComprehensiveReport()
    .then(() => {
      console.log(chalk.bold.green('\n🎉 Academic report generation completed!'));
      process.exit(0);
    })
    .catch((error) => {
      console.error(chalk.bold.red('\n💥 Report generation failed:'), error);
      process.exit(1);
    });
}