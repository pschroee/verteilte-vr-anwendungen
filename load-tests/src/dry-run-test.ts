import { LoadTestOrchestrator } from './load-test-orchestrator';
import chalk from 'chalk';

console.log(chalk.bold.cyan('🧪 Load Testing Framework - Dry Run Test'));
console.log(chalk.cyan('════════════════════════════════════════════════'));

async function dryRunTest() {
  try {
    // Test 1: Framework initialization
    console.log(chalk.yellow('\n1. Testing framework initialization...'));
    const orchestrator = new LoadTestOrchestrator();
    console.log(chalk.green('   ✅ Framework initialized successfully'));

    // Test 2: Configuration validation  
    console.log(chalk.yellow('\n2. Validating test scenarios...'));
    const status = (orchestrator as any).config;
    console.log(chalk.green(`   ✅ ${status.testScenarios.length} test scenarios loaded`));
    console.log(chalk.green(`   ✅ URLs configured: ${Object.keys(status.urls).length}`));

    // Test 3: Directory structure
    console.log(chalk.yellow('\n3. Checking directory structure...'));
    const fs = require('fs');
    const path = require('path');
    
    const requiredDirs = ['data/p2p-results', 'data/clientserver-results', 'reports'];
    for (const dir of requiredDirs) {
      const fullPath = path.join(__dirname, '..', dir);
      if (!fs.existsSync(fullPath)) {
        fs.mkdirSync(fullPath, { recursive: true });
      }
      console.log(chalk.green(`   ✅ Directory ready: ${dir}`));
    }

    // Test 4: Dependencies check
    console.log(chalk.yellow('\n4. Checking dependencies...'));
    const puppeteer = require('puppeteer');
    const socketClient = require('socket.io-client');
    console.log(chalk.green('   ✅ Puppeteer available'));
    console.log(chalk.green('   ✅ Socket.IO client available'));

    console.log(chalk.bold.green('\n🎉 Dry run completed successfully!'));
    console.log(chalk.cyan('\n📋 Ready to run load tests:'));
    console.log(chalk.white('   npm run test:comparison    # Full comparison'));
    console.log(chalk.white('   npm run test:p2p          # P2P only'));
    console.log(chalk.white('   npm run test:clientserver # Client-Server only'));

    console.log(chalk.yellow('\n⚠️  Remember to start your servers first:'));
    console.log(chalk.gray('   Terminal 1: cd ../server && npm run dev (port 3000)'));
    console.log(chalk.gray('   Terminal 2: cd ../p2p-server && npm run dev (port 3001)'));
    console.log(chalk.gray('   Terminal 3: cd ../client && npm run dev (port 5173)'));

  } catch (error) {
    console.error(chalk.red('\n❌ Dry run failed:'), error);
    process.exit(1);
  }
}

if (require.main === module) {
  dryRunTest();
}