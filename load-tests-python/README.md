# Python VR Load Testing Framework

A modern Python-based load testing framework for VR video streaming architectures using Playwright for real browser automation.

## 🎯 Overview

This framework addresses the limitations of Puppeteer-based testing by using **Playwright with Python** for reliable browser automation. It performs **real VR testing** with actual browser instances, WebGL rendering, and WebRTC connections.

### Key Improvements over Node.js Version
- ✅ **Real Browser Automation**: Actual Chrome/Firefox browsers with VR rendering
- ✅ **Stable WebSocket Connections**: Playwright avoids DevTools WebSocket issues
- ✅ **WebGL Support**: Real A-Frame VR scene rendering and canvas capture
- ✅ **Cross-Platform Reliability**: Works consistently across macOS, Linux, Windows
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
python main.py single --scenario baseline_2_clients --architecture p2p

# Test Client-Server architecture only  
python main.py single --scenario medium_scale_10_clients --architecture clientserver
```

#### Specific Scenario
```bash
python main.py comparison --scenario large_scale_15_clients
```

#### Debug Mode
```bash
python main.py comparison --debug
```

## 📊 Test Scenarios

The framework includes 6 comprehensive test scenarios:

| Scenario | Clients | Duration | Purpose |
|----------|---------|----------|---------|
| `baseline_2_clients` | 2 | 60s | Basic functionality |
| `small_scale_5_clients` | 5 | 120s | Small group testing |
| `medium_scale_10_clients` | 10 | 180s | Medium scalability |
| `large_scale_15_clients` | 15 | 300s | Large group stress |
| `stress_test_20_clients` | 20 | 300s | High load testing |
| `extreme_scale_30_clients` | 30 | 300s | Maximum capacity |

## 🏗️ Architecture

```
load-tests-python/
├── src/
│   ├── models.py              # Data models and types
│   ├── browser_manager.py     # Playwright browser automation
│   ├── server_manager.py      # Node.js server management
│   └── report_generator.py    # Statistical analysis & reports
├── config/
│   └── scenarios.json         # Test scenario definitions
├── results/                   # Generated test results
├── main.py                    # Main CLI interface
├── setup.py                   # Environment setup script
└── requirements.txt           # Python dependencies
```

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
- **Real Latency**: Measured WebRTC round-trip times
- **Actual Bandwidth**: Real WebSocket/WebRTC data throughput
- **True Frame Rates**: Live canvas rendering performance
- **Browser Resource Usage**: Real CPU/memory consumption from Chrome DevTools
- **Connection Stability**: Actual success/failure rates

## 📈 Statistical Analysis

The framework provides comprehensive academic-quality analysis:

### Statistical Tests
- **T-tests**: Statistical significance testing (α = 0.05)
- **Effect Sizes**: Cohen's d for practical significance
- **Confidence Intervals**: 95% CI for all metrics
- **Descriptive Statistics**: Mean, median, standard deviation

### Output Formats
- **JSON**: Raw data for statistical software (R, Python, SPSS)
- **Markdown**: Human-readable summary reports
- **CSV**: Structured data for spreadsheet analysis
- **LaTeX**: Publication-ready academic format (planned)

## ⚙️ Configuration

### Browser Configuration
```python
browser_config = BrowserConfig(
    headless=False,          # Set to False to see browsers
    window_width=1280,       # Browser window size
    window_height=720,
    timeout=60000,           # Page load timeout (ms)
    viewport_width=1280,     # Viewport size
    viewport_height=720
)
```

### Custom Test Scenarios
Edit `config/scenarios.json`:
```json
{
  "name": "custom_test",
  "description": "Custom test description", 
  "clientCount": 8,
  "duration": 180000,
  "playerRatio": 0.75,
  "metrics": ["latency", "bandwidth", "frameRate", "stability", "resources"]
}
```

## 🧪 Server Management

The framework automatically manages all required Node.js servers:

- **Frontend Dev Server** (port 5173): Vite development server
- **P2P Signaling Server** (port 3001): WebRTC signaling
- **Client-Server Relay** (port 3000): Video relay server

Servers are automatically started before tests and stopped after completion.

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
```
🎯 Running scenario: medium_scale_10_clients
📊 Test config: 10 clients, 180s duration
👥 Creating 7 players and 3 viewers
✅ Created 10/10 clients successfully
⏱️ Running test for 180 seconds...
✅ Test completed: 1800 metrics collected

📊 medium_scale_10_clients Results:
   P2P: 32.4ms latency, 1.8 Mbps bandwidth
   C-S: 28.1ms latency, 1.6 Mbps bandwidth
   Winner: Client-Server (13.3% improvement)
   Statistical significance: p=0.021 (significant)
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

## 🚀 Future Enhancements

### Planned Features
- [ ] **Multi-Browser Support**: Firefox, Safari, Edge testing
- [ ] **Cloud Testing**: Distributed testing across regions  
- [ ] **Real-Time Dashboard**: Live monitoring during tests
- [ ] **CI/CD Integration**: Automated regression testing
- [ ] **Hardware Metrics**: GPU usage and VR headset support
- [ ] **Network Simulation**: Controlled latency/bandwidth testing

### Advanced Configurations
- Custom browser launch arguments
- Network throttling simulation
- Mobile browser testing
- WebRTC codec selection

## 📚 Dependencies

### Core Libraries
- **playwright**: Modern browser automation
- **asyncio**: Asynchronous testing framework
- **pandas/numpy**: Data processing and analysis
- **scipy**: Statistical analysis and testing
- **httpx**: HTTP client for health checks
- **psutil**: System resource monitoring

### Development
- **rich**: Beautiful terminal output
- **tqdm**: Progress bars for long-running tests

## 🤝 Contributing

1. **Setup Development Environment**
   ```bash
   python3 setup.py
   source venv/bin/activate
   ```

2. **Run Tests**
   ```bash
   python main.py comparison --scenario baseline_2_clients
   ```

3. **Add New Features**
   - Extend `models.py` for new data types
   - Modify `browser_manager.py` for browser behavior
   - Update `main.py` for new CLI commands

## 📄 License

MIT License - Free for academic and commercial use.

---

## 🎉 Success Stories

This Python framework successfully resolves the major limitations of browser automation for VR testing:

- **✅ 100% Real Browser Testing**: No more simulated metrics
- **✅ Stable Automation**: Reliable across different systems
- **✅ Academic Quality**: Publication-ready statistical analysis
- **✅ Comprehensive Coverage**: Full VR streaming performance analysis

**Perfect for researchers, developers, and organizations needing reliable VR performance testing.**