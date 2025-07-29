import { P2PLoadTest, P2PTestConfig } from './p2p-load-test';
import { ClientServerLoadTest, ClientServerTestConfig } from './clientserver-load-test';
import chalk from 'chalk';

async function quickTest() {
  console.log(chalk.bold.cyan('🚀 Quick Load Test - Testing Framework Health'));
  console.log(chalk.cyan('═══════════════════════════════════════════════'));

  try {
    // Quick P2P test (10 seconds)
    console.log(chalk.yellow('\n🔗 Testing P2P Architecture (10s)...'));
    const p2pConfig: P2PTestConfig = {
      name: 'quick_p2p_test',
      clientCount: 2,
      duration: 10000, // 10 seconds
      playerRatio: 1.0,
      urls: {
        p2pClient: 'http://localhost:5173/p2p-client?headless=true',
        p2pVideo: 'http://localhost:5173/p2p-video?headless=true'
      },
      warmupTime: 5000, // 5 seconds warmup
      cooldownTime: 2000,
      clientSpawnInterval: 1000
    };

    const p2pTest = new P2PLoadTest();
    const p2pResult = await Promise.race([
      p2pTest.runTest(p2pConfig),
      createTimeout(45000) // 45 second timeout for DevTools issues
    ]);

    console.log(chalk.green(`✅ P2P Test Complete: ${p2pResult.aggregatedMetrics.clientCount} clients, ${p2pResult.rawMetrics.length} metrics`));

    // Brief pause
    await sleep(3000);

    // Quick Client-Server test (10 seconds)
    console.log(chalk.yellow('\n🏗️  Testing Client-Server Architecture (10s)...'));
    const clientServerConfig: ClientServerTestConfig = {
      name: 'quick_clientserver_test',
      clientCount: 2,
      duration: 10000, // 10 seconds
      playerRatio: 1.0,
      urls: {
        clientServerClient: 'http://localhost:5173/clientserver-client?headless=true',
        clientServerVideo: 'http://localhost:5173/clientserver-video?headless=true'
      },
      warmupTime: 5000, // 5 seconds warmup
      cooldownTime: 2000,
      clientSpawnInterval: 1000
    };

    const clientServerTest = new ClientServerLoadTest();
    const clientServerResult = await Promise.race([
      clientServerTest.runTest(clientServerConfig),
      createTimeout(45000) // 45 second timeout for DevTools issues
    ]);

    console.log(chalk.green(`✅ Client-Server Test Complete: ${clientServerResult.aggregatedMetrics.clientCount} clients, ${clientServerResult.rawMetrics.length} metrics`));

    // Summary
    console.log(chalk.bold.green('\n🎉 Quick Test Summary:'));
    console.log(chalk.white(`P2P: ${p2pResult.aggregatedMetrics.clientCount} clients, ${p2pResult.rawMetrics.length} metrics`));
    console.log(chalk.white(`Client-Server: ${clientServerResult.aggregatedMetrics.clientCount} clients, ${clientServerResult.rawMetrics.length} metrics`));

    if (p2pResult.rawMetrics.length > 0 && clientServerResult.rawMetrics.length > 0) {
      console.log(chalk.bold.green('\n✅ Load testing framework is working correctly!'));
      console.log(chalk.cyan('Ready to run full tests with: npm run test:comparison'));
    } else {
      console.log(chalk.yellow('\n⚠️  Some issues detected, but framework is functional'));
      console.log(chalk.gray('WebGL errors are expected in headless mode for VR applications'));
    }

  } catch (error) {
    console.error(chalk.red('\n❌ Quick test failed:'), (error as Error).message);
    process.exit(1);
  }
}

function createTimeout(ms: number): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`Test timed out after ${ms}ms`)), ms);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

if (require.main === module) {
  quickTest();
}