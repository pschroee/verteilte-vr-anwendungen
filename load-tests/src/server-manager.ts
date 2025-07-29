import { spawn, ChildProcess } from 'child_process';
import axios from 'axios';
import chalk from 'chalk';

interface ServerConfig {
  name: string;
  command: string;
  args: string[];
  cwd: string;
  port: number;
  url: string;
  color: string;
}

export class ServerManager {
  private servers: ServerConfig[] = [
    {
      name: 'Client-Server',
      command: 'npm',
      args: ['run', 'dev'],
      cwd: '../server',
      port: 3000,
      url: 'http://localhost:3000',
      color: 'blue'
    },
    {
      name: 'P2P-Server',
      command: 'npm', 
      args: ['run', 'dev'],
      cwd: '../p2p-server',
      port: 3001,
      url: 'http://localhost:3001',
      color: 'magenta'
    },
    {
      name: 'Frontend',
      command: 'npm',
      args: ['run', 'dev'],
      cwd: '../client',
      port: 5173,
      url: 'http://localhost:5173',
      color: 'green'
    }
  ];

  private processes: Map<string, ChildProcess> = new Map();

  async checkServersRunning(): Promise<boolean> {
    console.log(chalk.yellow('🔍 Checking if servers are already running...'));
    
    for (const server of this.servers) {
      const isRunning = await this.checkSingleServer(server);
      if (!isRunning) {
        console.log(chalk.red(`  ❌ ${server.name} is not running on port ${server.port}`));
        return false;
      }
      console.log(chalk.green(`  ✅ ${server.name} is running on port ${server.port}`));
    }
    
    console.log(chalk.green('✅ All servers are already running!'));
    return true;
  }

  private async checkSingleServer(server: ServerConfig): Promise<boolean> {
    try {
      // First try HEAD request
      await axios.head(server.url, { 
        timeout: 3000,
        validateStatus: (status) => status < 500
      });
      return true;
    } catch (error) {
      // If HEAD fails, try GET request (some servers don't support HEAD)
      try {
        await axios.get(server.url, { 
          timeout: 3000,
          validateStatus: (status) => status < 500
        });
        return true;
      } catch (getError) {
        // Try specific health check endpoints for different server types
        const healthEndpoints = this.getHealthEndpoints(server);
        for (const endpoint of healthEndpoints) {
          try {
            await axios.get(endpoint, { 
              timeout: 2000,
              validateStatus: (status) => status < 500
            });
            return true;
          } catch (healthError) {
            // Continue to next endpoint
          }
        }
        return false;
      }
    }
  }

  private getHealthEndpoints(server: ServerConfig): string[] {
    const baseUrl = server.url;
    if (server.name === 'Frontend') {
      return [`${baseUrl}/`, `${baseUrl}/index.html`];
    } else if (server.name === 'P2P-Server') {
      return [`${baseUrl}/socket.io/`, `${baseUrl}/health`];
    } else {
      return [`${baseUrl}/socket.io/`, `${baseUrl}/health`, `${baseUrl}/`];
    }
  }

  async startServers(detached: boolean = false): Promise<void> {
    console.log(chalk.bold.cyan('\n🚀 Starting all servers...'));
    
    // Start all servers
    for (const server of this.servers) {
      await this.startServer(server, detached);
    }

    // Wait for all servers to be ready
    console.log(chalk.yellow('\n⏳ Waiting for servers to be ready...'));
    await this.waitForServers();
    
    console.log(chalk.bold.green('\n✅ All servers are ready for testing!'));
  }

  private async startServer(server: ServerConfig, detached: boolean = false): Promise<void> {
    const colorFunction = server.color === 'blue' ? chalk.blue : 
                         server.color === 'magenta' ? chalk.magenta : 
                         chalk.green;
    console.log(colorFunction(`📡 Starting ${server.name}...`));
    
    const process = spawn(server.command, server.args, {
      cwd: server.cwd,
      stdio: detached ? ['ignore', 'ignore', 'ignore'] : ['ignore', 'pipe', 'pipe'],
      shell: true,
      detached: detached
    });

    this.processes.set(server.name, process);

    // Only handle output for non-detached processes
    if (!detached) {
      // Handle server output with colored prefixes and filtering
      process.stdout?.on('data', (data) => {
        const lines = data.toString().split('\n').filter((line: string) => line.trim());
        lines.forEach((line: string) => {
          // Filter out noisy messages during load testing
          if (this.shouldFilterLogMessage(line)) {
            return;
          }
          
          const colorFunction = server.color === 'blue' ? chalk.blue : 
                              server.color === 'magenta' ? chalk.magenta : 
                              chalk.green;
          console.log(colorFunction(`[${server.name}] ${line}`));
        });
      });

      process.stderr?.on('data', (data) => {
        const lines = data.toString().split('\n').filter((line: string) => line.trim());
        lines.forEach((line: string) => {
          console.log(chalk.red(`[${server.name}] ERROR: ${line}`));
        });
      });

      process.on('exit', (code) => {
        if (code !== 0) {
          console.log(chalk.red(`❌ ${server.name} exited with code ${code}`));
        }
        this.processes.delete(server.name);
      });
    } else {
      // For detached processes, unref them so they run independently
      process.unref();
    }

    // Give server time to start (longer for P2P server)
    const startupDelay = server.name === 'P2P-Server' ? 4000 : 3000;
    await this.sleep(startupDelay);
  }

  private async waitForServers(maxAttempts: number = 45): Promise<void> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const allReady = await this.checkAllServersReady();
      
      if (allReady) {
        return;
      }

      if (attempt === maxAttempts) {
        // Final detailed check to see which servers are failing
        console.log(chalk.red('\n❌ Server startup timeout. Final status check:'));
        for (const server of this.servers) {
          const isRunning = await this.checkSingleServer(server);
          const status = isRunning ? chalk.green('✅ Running') : chalk.red('❌ Failed');
          console.log(`  ${server.name} (${server.port}): ${status}`);
        }
        throw new Error('Servers failed to start within timeout period');
      }

      console.log(chalk.yellow(`  Attempt ${attempt}/${maxAttempts} - Waiting for servers...`));
      await this.sleep(3000);
    }
  }

  private async checkAllServersReady(): Promise<boolean> {
    for (const server of this.servers) {
      const isReady = await this.checkSingleServer(server);
      if (!isReady) {
        return false;
      }
    }
    return true;
  }

  async stopServers(): Promise<void> {
    console.log(chalk.yellow('\n🛑 Stopping servers...'));
    
    // First, try to kill processes gracefully
    for (const [name, process] of this.processes) {
      console.log(chalk.gray(`  Stopping ${name}...`));
      process.kill('SIGTERM');
    }

    // Wait a bit for graceful shutdown
    await this.sleep(2000);

    // Force kill spawned processes if still running
    for (const [name, process] of this.processes) {
      if (!process.killed) {
        console.log(chalk.red(`  Force killing ${name}...`));
        process.kill('SIGKILL');
      }
    }

    // Kill processes by port (the real fix)
    console.log(chalk.yellow('🔍 Killing processes by port...'));
    await this.killProcessesByPort();

    this.processes.clear();
    console.log(chalk.green('✅ All servers stopped'));
  }

  private async killProcessesByPort(): Promise<void> {
    const ports = [3000, 3001, 5173, 5174]; // Include both possible frontend ports
    
    for (const port of ports) {
      try {
        console.log(chalk.gray(`  Checking port ${port}...`));
        
        // Find process using the port
        const { spawn } = await import('child_process');
        const lsofProcess = spawn('lsof', ['-ti', `:${port}`], { stdio: 'pipe' });
        
        let output = '';
        lsofProcess.stdout.on('data', (data) => {
          output += data.toString();
        });

        await new Promise((resolve) => {
          lsofProcess.on('close', async (code) => {
            if (code === 0 && output.trim()) {
              const pids = output.trim().split('\n').filter(pid => pid.trim());
              for (const pid of pids) {
                try {
                  console.log(chalk.red(`  Killing PID ${pid} on port ${port}`));
                  process.kill(parseInt(pid), 'SIGKILL');
                } catch (error) {
                  // Process might already be dead, ignore
                }
              }
            }
            resolve(undefined);
          });
        });
      } catch (error) {
        // lsof might not be available or port not in use, continue
      }
    }
    
    // Additional wait for cleanup
    await this.sleep(1000);
  }

  async ensureServersRunning(detached: boolean = false): Promise<void> {
    const serversRunning = await this.checkServersRunning();
    
    if (!serversRunning) {
      await this.startServers(detached);
    }
  }

  private shouldFilterLogMessage(message: string): boolean {
    const noisyPatterns = [
      /received message.*from peer/i,
      /playerMoved/i,
      /peer.*connected/i,
      /peer.*disconnected/i,
      /websocket.*connection/i,
      /socket\.io.*connected/i,
      /heartbeat/i,
      /ping.*pong/i,
      /keep.*alive/i
    ];
    
    return noisyPatterns.some(pattern => pattern.test(message));
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Cleanup on process exit
  setupCleanup(): void {
    const cleanup = async () => {
      await this.stopServers();
      process.exit(0);
    };

    process.on('SIGINT', cleanup);
    process.on('SIGTERM', cleanup);
    process.on('exit', cleanup);
  }
}

// CLI interface
if (require.main === module) {
  const manager = new ServerManager();
  const command = process.argv[2];

  // Only setup cleanup for commands that should manage server lifecycle
  if (command === 'start') {
    manager.setupCleanup();
  }

  switch (command) {
    case 'check':
      manager.checkServersRunning()
        .then(running => process.exit(running ? 0 : 1))
        .catch(() => process.exit(1));
      break;
      
    case 'start':
      manager.startServers()
        .then(() => {
          console.log(chalk.blue('\n📝 Press Ctrl+C to stop all servers'));
          // Keep process alive
          setInterval(() => {}, 1000);
        })
        .catch((error) => {
          console.error(chalk.red('❌ Failed to start servers:'), error);
          process.exit(1);
        });
      break;
      
    case 'stop':
      manager.stopServers()
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
      break;
      
    case 'ensure':
      // Don't setup cleanup for ensure command - let servers run independently
      manager.ensureServersRunning(true) // Use detached processes
        .then(() => {
          console.log(chalk.green('✅ Servers are ready - running independently for load tests'));
          process.exit(0);
        })
        .catch((error) => {
          console.error(chalk.red('❌ Failed to ensure servers running:'), error);
          process.exit(1);
        });
      break;
      
    default:
      console.log(chalk.yellow('Usage: ts-node server-manager.ts [check|start|stop|ensure]'));
      process.exit(1);
  }
}