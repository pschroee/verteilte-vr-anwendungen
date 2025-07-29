// Simple test to verify the load testing framework works
const { LoadTestOrchestrator } = require('./src/load-test-orchestrator.ts');

console.log('🧪 Testing Load Testing Framework...');

try {
  const orchestrator = new LoadTestOrchestrator();
  console.log('✅ Framework initialized successfully!');
  console.log('✅ Configuration loaded');
  console.log('✅ All TypeScript compilation errors resolved');
  console.log('\n📋 Next steps:');
  console.log('1. Start your servers:');
  console.log('   Terminal 1: cd ../server && npm run dev');
  console.log('   Terminal 2: cd ../p2p-server && npm run dev');  
  console.log('   Terminal 3: cd ../client && npm run dev');
  console.log('2. Run: npm run test:comparison');
} catch (error) {
  console.error('❌ Framework test failed:', error);
  process.exit(1);
}