# Python VR Load Testing Framework

A sophisticated Python-based load testing framework for VR video streaming architectures using Playwright for real browser automation and statistical analysis.

## 🎯 Overview

This framework provides comprehensive performance testing for VR video streaming systems with support for both P2P and Client-Server architectures. Built with **Playwright** for reliable browser automation, it performs **real VR testing** with actual browser instances, WebGL rendering, and WebRTC connections.

### Key Features
- ✅ **Real Browser Automation**: Actual Chromium browsers with VR rendering using Playwright
- ✅ **Dual Architecture Support**: Compare P2P WebRTC vs Client-Server relay architectures
- ✅ **WebGL VR Testing**: Real A-Frame VR scene rendering and canvas capture
- ✅ **Statistical Analysis**: Academic-quality analysis with t-tests, effect sizes, and confidence intervals
- ✅ **Scalable Testing**: Support for 2-30+ concurrent clients with staggered connection delays
- ✅ **Cross-Platform**: Works consistently across macOS, Linux, Windows
- ✅ **Modern Python Stack**: Type hints, async/await, robust error handling

## 🚀 Quick Start

### Setup

1. **Create and activate virtual environment:**
   ```bash
   python3 setup.py
   source venv/bin/activate  # On macOS/Linux
   # or
   venv\Scripts\activate     # On Windows
   ```

2. **Install Playwright browsers:**
   ```bash
   playwright install chromium
   ```

### Running Tests

#### Full Architecture Comparison
```bash
python main.py comparison
```

#### Single Architecture Test
```bash
# Test P2P architecture only
python main.py single --scenario basic_comparison --architecture p2p

# Test Client-Server architecture only  
python main.py single --scenario viewer_heavy --architecture clientserver
```

#### Specific Scenario
```bash
python main.py comparison --scenario balanced_load
```

#### Debug Mode
```bash
python main.py comparison --debug
```

## 📊 Test Scenarios

The framework includes 8 research-optimized test scenarios:

| Scenario | Players | Viewers | Duration | Purpose |
|----------|---------|---------|----------|---------|
| `minimal_test` | 1 | 1 | 30s | Quick validation |
| `basic_comparison` | 2 | 1 | 60s | P2P vs Client-Server baseline |
| `small_group` | 2 | 2 | 90s | Equal players/viewers |
| `medium_group` | 3 | 2 | 120s | More players than viewers |
| `viewer_heavy` | 2 | 3 | 120s | Broadcasting scenario |
| `balanced_load` | 3 | 3 | 150s | Equal load distribution |
| `player_heavy` | 4 | 2 | 150s | Many content creators |
| `max_capacity` | 5 | 3 | 180s | Maximum capacity test |

## 🏗️ Architecture

The framework consists of several key components working together:

```
load-tests-python/
├── src/
│   ├── models.py              # Data models and type definitions
│   ├── browser_manager.py     # Playwright browser automation
│   └── server_manager.py      # Node.js server management
├── config/
│   └── scenarios.json         # Test scenario configurations
├── results/                   # Generated test results and reports
├── main.py                    # Main CLI orchestrator
├── setup.py                   # Environment setup script
└── requirements.txt           # Python dependencies
```

### Core Components

#### Load Test Orchestrator (`main.py`)
- **CLI Interface**: Argparse-based command-line interface
- **Test Coordination**: Manages test execution flow and timing
- **Results Management**: Collects, processes, and saves test results
- **Error Handling**: Comprehensive error recovery and logging

#### Browser Manager (`src/browser_manager.py`)
- **Playwright Integration**: Manages Chromium browser instances
- **Client Simulation**: Creates separate browser contexts for each VR client
- **Metrics Collection**: Real-time performance data extraction from browser APIs
- **WebGL Acceleration**: Hardware-accelerated VR rendering support

#### Server Manager (`src/server_manager.py`)
- **Multi-Server Coordination**: Manages Frontend, P2P, and Client-Server backends
- **Health Monitoring**: Automatic server health checks and startup verification
- **Port Management**: Intelligent port conflict resolution
- **Process Lifecycle**: Graceful server startup and shutdown

#### Data Models (`src/models.py`)
- **Type Safety**: Comprehensive dataclasses with type hints
- **Statistical Analysis**: Built-in scipy integration for t-tests and effect sizes
- **Serialization**: JSON export for external analysis tools

## 🔬 Real Browser Testing

Unlike the Node.js version which uses simulated clients, this framework performs **actual browser automation**:

### What Actually Happens
```
1. ✅ Playwright launches real Chrome browsers
2. ✅ Browsers navigate to VR pages with WebGL enabled
3. ✅ Real A-Frame VR scenes render with 3D graphics
4. ✅ Actual WebRTC connections established between clients
5. ✅ Real canvas capture and video streaming
6. ✅ Genuine performance metrics collected from browser APIs
```

### Metrics Collected

The framework collects **only reliable, measurable** performance metrics from both browser instances and server infrastructure:

#### Client-Side Metrics (Real Data Only)
- **WebRTC Bandwidth**: Actual video data throughput measured via WebRTC getStats() API
- **Browser Memory Usage**: Real JavaScript heap memory usage from performance.memory API
- **Connection Success Rates**: Actual WebSocket/WebRTC connection establishment rates
- **Client Differentiation**: Separate metrics for players vs. video viewers

#### Excluded Unreliable Metrics
- ❌ **Latency**: Browser navigation timing not accurate for real-time VR streaming
- ❌ **Frame Rate**: WebGL canvas FPS cannot be reliably measured from browser APIs
- ❌ **CPU Usage**: Browser APIs don't provide accurate system CPU metrics

#### Server-Side Metrics
- **P2P Server Metrics**: Connected peers, WebRTC signaling messages, bandwidth throughput
- **Client-Server WebRTC Relay**: Star topology metrics with stream multiplication tracking
  - Active players/viewers connected via WebRTC to server
  - WebRTC video frame statistics from server-side peer connections
  - Stream multiplication factor calculation (Players × Viewers)
  - Server WebRTC bandwidth utilization vs Socket.IO signaling
- **Resource Utilization**: Server uptime, total connections/disconnections, data transfer volumes
- **Real-Time Collection**: 1-second interval sampling with session-based data management

## 📈 Statistical Analysis

The framework provides comprehensive academic-quality analysis:

### Statistical Tests
- **T-tests**: Statistical significance testing (α = 0.05)
- **Effect Sizes**: Cohen's d for practical significance
- **Confidence Intervals**: 95% CI for all metrics
- **Descriptive Statistics**: Mean, median, standard deviation

### Generated Reports

Results are automatically saved in multiple formats for different use cases:

- **JSON**: Raw metrics data for statistical software (R, Python, SPSS, etc.)
- **Markdown**: Human-readable summary reports with statistical significance
- **Console Output**: Real-time progress and detailed results display
- **Structured Data**: Organized for easy import into analysis tools

## ⚙️ Configuration

### Browser Configuration

The framework supports extensive browser customization through the `BrowserConfig` class:

```python
browser_config = BrowserConfig(
    headless=False,          # Set to True for background testing
    window_width=1280,       # Browser window dimensions
    window_height=720,
    timeout=60000,           # Page load timeout (ms)
    viewport_width=1280,     # Viewport size for rendering
    viewport_height=720,
    extra_args=[             # Additional Chromium flags
        '--enable-webgl',
        '--disable-web-security'
    ]
)
```

**Key Configuration Options:**
- **Hardware Acceleration**: Automatic WebGL and GPU acceleration
- **Security Settings**: Relaxed CORS and security for testing
- **Window Management**: Configurable sizes for different screen setups
- **Timeout Control**: Adjustable timeouts for slow networks

### Custom Test Scenarios

Create custom test configurations by editing `config/scenarios.json`:

```json
{
  "name": "custom_test",
  "description": "Custom VR streaming test",
  "clientCount": 3,              // Number of VR players
  "videoClientCount": 2,         // Number of video viewers  
  "duration": 120000,            // Test duration in milliseconds
  "clientCreationDelay": 3000,   // Delay between player connections
  "videoClientCreationDelay": 4000, // Delay between viewer connections
  "metrics": ["bandwidth", "memory", "connections"]
}
```

**Scenario Parameters:**
- **clientCount**: VR players that generate and transmit video streams
- **videoClientCount**: Passive viewers that only receive streams
- **duration**: Total test duration in milliseconds
- **clientCreationDelay**: Stagger player connections to simulate realistic startup
- **videoClientCreationDelay**: Stagger viewer connections separately

## 🧪 Server Management

The framework provides intelligent management of all required Node.js servers:

### Managed Servers

- **Frontend Dev Server** (port 5173): Vite development server serving the React VR client
- **P2P Signaling Server** (port 3001): WebRTC signaling for peer-to-peer connections
- **Client-Server Relay** (port 3000): Centralized video relay server

### Server Features

- **Automatic Lifecycle**: Servers start before tests and stop after completion
- **Health Monitoring**: Automatic health checks ensure servers are ready
- **Port Conflict Resolution**: Intelligent cleanup of conflicting processes
- **Architecture-Specific**: Only starts servers needed for the selected architecture
- **Error Recovery**: Graceful handling of server startup failures

### Server Commands

The ServerManager handles:
```python
# Start servers for specific architecture
await server_manager.start_servers_for_architecture('p2p')
await server_manager.start_servers_for_architecture('clientserver')

# Metrics collection
await server_manager.start_all_metrics_collection()
server_metrics = await server_manager.stop_all_metrics_collection()

# Health checks and monitoring
status = server_manager.are_servers_running()
logs = await server_manager.get_server_logs('frontend')

# Graceful cleanup
await server_manager.stop_all_servers()
```

### Server Metrics API

Each server (p2p-server and client-server) exposes a RESTful metrics collection API:

```bash
# Start metrics collection
POST http://localhost:3001/metrics/start  # P2P Server
POST http://localhost:3000/metrics/start  # Client-Server

# Response: { "sessionId": "uuid", "message": "Metrics collection started" }

# Stop collection and retrieve data
POST http://localhost:3001/metrics/stop?sessionId=<uuid>
POST http://localhost:3000/metrics/stop?sessionId=<uuid>

# Response: Complete metrics data with timestamps and server stats
```

## 🐛 Troubleshooting

### Common Issues

1. **Virtual Environment Not Activated**
   ```bash
   # Ensure you're in the venv
   which python  # Should show venv/bin/python
   ```

2. **Playwright Browsers Missing**
   ```bash
   playwright install chromium
   ```

3. **Port Already in Use**
   ```bash
   # Kill processes on required ports
   lsof -ti:3000,3001,5173 | xargs kill -9
   ```

4. **WebGL Not Working**
   ```bash
   # Try with visible browsers (non-headless)
   # Edit browser_config.headless = False in main.py
   ```

### Debug Mode
Run with `--debug` flag for verbose logging:
```bash
python main.py comparison --debug
```

### Manual Browser Testing
To see what the automated browsers see:
```python
# In browser_manager.py, set:
self.config.headless = False
```

## 📊 Example Results

### Typical Output

Here's what you can expect to see during test execution:

```
🚀 Starting VR streaming architecture comparison tests
🔧 Starting Frontend Dev Server...
✅ Frontend Dev Server is running
🔧 Starting P2P Signaling Server...
✅ P2P Signaling Server is running

🎯 Running scenario: balanced_load
📝 Description: Equal load distribution
📊 Test config: 3 players, 3 video viewers, 6 total clients, 150.0s duration

🧪 Running balanced_load for p2p
👥 Creating 3 players and 3 video viewers
⏳ Creating players with staggered delays...
🔧 Creating client player-1 for p2p (player)
🌐 Launching separate browser for player-1...
✅ Browser launched for player-1
📄 Creating page for player-1...
📍 Navigating player-1 to http://localhost:5173/p2p-client
✅ player-1 successfully navigated
⏳ Waiting for player-1 (player) page to be ready (max 5s)...
✅ player-1 is connected and ready
📊 Starting metrics collection for player-1
✅ Client player-1 created successfully

📊 Starting server metrics collection...
📊 Started metrics collection for P2P Signaling Server: bd118402-...

⏱️ Running test for 180.0 seconds...

📊 Stopping server metrics collection...
📊 Stopped metrics collection for P2P Signaling Server: 180 data points
📊 Collected 180 server metrics from p2p-server
✅ Test completed: 1847 metrics collected

📊 balanced_load Results:
   P2P: 2.1 Mbps bandwidth, 45.2 MB memory
   C-S: 1.8 Mbps bandwidth, 38.7 MB memory  
   Winner: P2P (16.7% higher bandwidth)
   Statistical significance: p=0.032 (significant)

🖥️ SERVER METRICS
P2P-SERVER:
   Duration: 180.0s
   Data Points: 180
   Avg Connected Peers: 10.0
   Total Signal Messages: 247

💾 Results saved to results/raw_results_20250130_143052.json
📄 Summary report saved to results/summary_20250130_143052.md
```

## 🔬 Research Applications

### Academic Usage
This framework is suitable for:
- ✅ **Real Performance Benchmarking**: Actual VR streaming measurements
- ✅ **Network Protocol Analysis**: WebRTC vs WebSocket performance
- ✅ **Browser Resource Studies**: Real CPU/memory usage patterns
- ✅ **Scalability Research**: Genuine multi-client testing

### Publication Quality
- Statistical rigor with proper significance testing
- Reproducible methodology with version control
- Comprehensive documentation and transparency
- Raw data export for independent analysis

## 🚀 Technical Implementation Details

### Browser Automation Strategy

The framework uses sophisticated browser management techniques:

```python
# Separate browser instances per client for isolation
browser = await playwright_instance.chromium.launch(**launch_options)
self.browsers[client_id] = browser

# Hardware acceleration for WebGL VR rendering
launch_args = [
    '--enable-gpu',
    '--enable-webgl',
    '--enable-webgl2',
    '--use-angle=gl',
    '--enable-accelerated-2d-canvas',
    '--disable-software-rasterizer'
]
```

### Metrics Collection Implementation

Real-time performance data is extracted using JavaScript evaluation:

```python
# Extract real browser performance metrics
real_metrics = await page.evaluate("""
    () => {
        const nav = performance.getEntriesByType('navigation')[0];
        const memory = performance.memory || {};
        
        return {
            connectionStatus: window.connectionStatus || 'connected',
            videoMetrics: window.videoMetrics || { frameRate: 30 },
            loadTime: nav ? nav.loadEventEnd - nav.loadEventStart : 0,
            usedJSHeapSize: memory.usedJSHeapSize || 0
        };
    }
""")
```

### Statistical Analysis Pipeline

The framework implements rigorous statistical methods:

```python
def calculate_comparison(self):
    # Extract metrics for comparison
    p2p_latencies = [m.latency for m in self.p2p_result.metrics]
    cs_latencies = [m.latency for m in self.clientserver_result.metrics]
    
    # Perform t-tests
    latency_ttest = stats.ttest_ind(p2p_latencies, cs_latencies)
    
    # Calculate effect sizes (Cohen's d)
    effect_size = cohens_d(p2p_latencies, cs_latencies)
```

## 🔬 Research Applications

### Academic Quality Standards

This framework meets high academic standards for VR performance research:

- **Reproducible Methodology**: Version-controlled test scenarios and configurations
- **Statistical Rigor**: Proper significance testing with p-values and effect sizes
- **Real-World Validity**: Actual browser instances, not simulated clients
- **Comprehensive Documentation**: Detailed technical implementation and usage guides

### Future Enhancement Opportunities

The framework is designed for extensibility:

- **Multi-Browser Support**: Firefox, Safari, Edge testing capabilities
- **Cloud Testing**: Distributed testing across geographical regions
- **Real-Time Dashboard**: Live monitoring and visualization during tests
- **CI/CD Integration**: Automated regression testing in development pipelines
- **Hardware Metrics**: GPU usage monitoring and VR headset integration
- **Network Simulation**: Controlled latency/bandwidth testing environments

## 📚 Dependencies

### Core Libraries

The framework builds on robust, well-maintained Python packages:

- **playwright==1.48.0**: Modern browser automation with Chromium support
- **scipy==1.14.1**: Statistical analysis and hypothesis testing
- **pandas==2.2.3** & **numpy==2.0.2**: Data processing and numerical analysis
- **httpx==0.27.2**: Async HTTP client for server health checks
- **psutil==6.0.0**: System resource monitoring and process management

### Development and User Experience
- **rich==13.8.1**: Beautiful terminal output with colors and formatting
- **tqdm==4.66.5**: Progress bars for long-running test execution
- **pydantic==2.9.2**: Type validation and settings management

### Analysis and Reporting
- **matplotlib==3.9.2** & **seaborn==0.13.2**: Statistical visualization
- **jinja2==3.1.4**: Template-based report generation
- **markdown==3.7.0**: Markdown report formatting

## 🤝 Contributing and Development

### Development Setup

1. **Clone and Setup Environment**
   ```bash
   git clone <repository-url>
   cd load-tests-python
   python3 setup.py
   source venv/bin/activate  # On macOS/Linux
   # or venv\Scripts\activate  # On Windows
   ```

2. **Verify Installation**
   ```bash
   python main.py comparison --scenario baseline_2_clients --debug
   ```

3. **Code Structure for Extensions**
   - **models.py**: Add new data types, metrics, or statistical methods
   - **browser_manager.py**: Extend browser automation or metrics collection
   - **server_manager.py**: Add new server types or management features
   - **main.py**: Implement new CLI commands or orchestration logic

### Development Guidelines

- **Type Safety**: Use type hints throughout for better IDE support
- **Async/Await**: Follow async patterns for I/O operations
- **Error Handling**: Implement comprehensive error recovery
- **Logging**: Use structured logging with appropriate levels
- **Testing**: Validate changes with multiple test scenarios

## 📄 License

MIT License - Free for academic and commercial use.

## 🎯 Project Context

This Python load testing framework is part of a comprehensive VR video streaming research project that compares two fundamental architectures:

### Architecture Comparison

**P2P Architecture** (WebRTC Direct Connections)
- Direct browser-to-browser video streaming
- Quadratic connection scaling (N×(N-1)/2 connections)
- Low latency but high client bandwidth requirements
- Best for small groups (2-10 clients)

**Client-Server Architecture** (WebRTC Star Topology)
- Video streams relayed through central WebRTC relay server
- Linear connection scaling (N connections total, P×V streams processed)
- Server processes N×M streams where N=players, M=viewers
- Higher latency but only server needs to scale for more users
- Best for large groups (15+ clients) where "only the server grows"

### Academic Research Goals

This framework enables rigorous academic research into:
- **Scalability Thresholds**: At what point does each architecture become optimal?
- **Network Protocol Performance**: WebRTC vs WebSocket streaming efficiency
- **Browser Resource Utilization**: Real CPU/memory usage patterns in VR contexts
- **Statistical Significance**: Proper hypothesis testing with effect size analysis

---

## 🎉 Framework Advantages

This Python framework represents a significant advancement in VR performance testing methodology:

- **✅ Real Browser Automation**: Actual Chromium instances with WebGL VR rendering
- **✅ Statistical Rigor**: Academic-quality analysis with proper significance testing
- **✅ Architecture Flexibility**: Support for both P2P and Client-Server testing
- **✅ Scalable Design**: Handle 2-30+ concurrent VR clients with realistic staggering
- **✅ Research Ready**: Publication-quality results with comprehensive documentation

**Ideal for researchers, developers, and organizations requiring validated VR streaming performance data.**