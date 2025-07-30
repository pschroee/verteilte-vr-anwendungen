# VR Video Streaming Project - Development Documentation

This document contains technical information about the VR video streaming project for future development and maintenance.

## Project Overview

This project implements a P2P VR video streaming architecture:
- **P2P Architecture**: Direct WebRTC connections between clients

## Architecture Components

### 1. Frontend Client (`/client/`)
- **React + TypeScript + Vite**
- **A-Frame VR framework** for 3D scenes
- **Socket.IO client** for real-time communication
- **Pages**:
  - `/p2p-client` - P2P VR player interface
  - `/p2p-video` - P2P video viewer interface  
  - `/clientserver-client` - Client-server VR player interface
  - `/clientserver-video` - Client-server video viewer interface
- **Real-time video capture**: WebGL canvas → ImageCapture API → 30 FPS transmission

### 2. P2P Signaling Server (`/p2p-server/`)
- **Node.js + TypeScript + Socket.IO**
- **Port**: 3001
- **Purpose**: WebRTC signaling only (not video relay)
- **Connections**: N×(N-1)/2 direct client connections

### 3. Client-Server Backend (`/clientserver-server/`)
- **Node.js + TypeScript + Socket.IO + WebRTC**
- **Port**: 3000
- **Purpose**: True server relay - ALL data flows through server via WebRTC star topology
- **Connections**: Linear N connections (star topology)
- **WebRTC**: Server-side WebRTC using @koush/wrtc for video stream relay

### 4. Load Testing Framework (`/load-tests/`)
- **Python-based real browser automation using Playwright**
- **Academic-quality performance comparison with statistical analysis**
- **Real VR scene rendering and WebRTC connection testing**
- **WebRTC star topology metrics tracking for clientserver architecture**
- **Real metrics collection only**: WebRTC bandwidth, browser memory, server memory
- **Excluded unreliable metrics**: No simulated latency, frame rate, or CPU usage

## Critical Technical Details

### Video Streaming Implementation

#### WebGL Frame Capture (SOLVED ISSUE)
- **Problem**: Standard `canvas.drawImage()` doesn't capture live WebGL content
- **Solution**: Use `HTMLCanvasElement.captureStream(30)` for hardware-accelerated video streaming
- **Code Location**: Both P2P and Client-Server implementations
- **Key Code**:
```typescript
// Modern approach used in both architectures
const stream = canvas.captureStream(30) // Native WebGL content capture
const tracks = stream.getTracks()
// Use MediaStream directly with WebRTC
```

#### Frame Processing Pipeline
- **P2P**: Canvas → captureStream() → WebRTC MediaStream → Direct peer connections
- **Client-Server**: Canvas → captureStream() → WebRTC MediaStream → Server WebRTC Relay → Viewers
- **Frame Rate**: 30 FPS canvas capture for both architectures
- **Resolution**: Hardware-accelerated video encoding via browser's native WebRTC stack

### Server Architecture Details

#### P2P Server (`/p2p-server/index.ts`)
- **Signaling Only**: WebRTC offer/answer/ICE candidate relay
- **No Video Processing**: Direct peer-to-peer connections
- **Connection Logic**: Deterministic initiation based on socket ID comparison

#### ClientServer Server (`/clientserver-server/index.ts`)
- **Architecture**: WebRTC star topology - clients/viewers connect only to server via WebRTC
- **Features**: Player/viewer registration, position/name broadcasting, WebRTC stream relay
- **Video Flow**: Client WebRTC → Server → Viewer WebRTC (no direct client-viewer connections)
- **Topology**: Pure star - server acts as WebRTC media relay center
- **Implementation**: Uses @koush/wrtc for server-side WebRTC peer connections
- **Scaling**: Linear O(N) connections vs quadratic O(N²) in P2P

## Load Testing Framework

### Purpose
Generate academic-quality performance data comparing P2P vs Client-Server WebRTC architectures across different scales (2-30 clients).

### Components
- **Playwright Browser Manager**: Real browser automation with hardware-accelerated VR rendering
- **Server Manager**: Multi-server coordination and WebRTC metrics collection  
- **Statistical Analysis**: Built-in scipy integration with t-tests and effect sizes
- **Real Browser Testing**: Actual VR scenes and WebRTC connections, not simulated clients

### Usage
```bash
# Setup environment
cd load-tests
python3 setup.py
source venv/bin/activate

# Run comparison tests
python main.py comparison
python main.py single --scenario baseline_2_clients --architecture clientserver
```

### Test Scenarios
- `minimal_test` - Quick validation (1 player, 1 viewer, 30s)
- `basic_comparison` - P2P vs Client-Server baseline (2 players, 1 viewer, 60s)
- `small_group` - Equal players/viewers (2 players, 2 viewers, 90s)
- `medium_group` - More players than viewers (3 players, 2 viewers, 120s)
- `viewer_heavy` - Broadcasting scenario (2 players, 3 viewers, 120s)
- `balanced_load` - Equal load (3 players, 3 viewers, 150s)
- `player_heavy` - Many content creators (4 players, 2 viewers, 150s)
- `max_capacity` - Maximum capacity test (5 players, 3 viewers, 180s)

### Generated Reports
- **JSON**: Raw metrics data for statistical software
- **Markdown**: Human-readable summary reports
- **Console Output**: Real-time detailed results with statistical analysis
- **Statistical Analysis**: T-tests, effect sizes, confidence intervals

### Metrics Collection Quality (2025 Improvements)
**Real Metrics Only** - The framework was updated to collect only reliable, measurable data:

**Reliable Metrics Collected**:
- **WebRTC Bandwidth**: Actual video throughput via `getStats()` API (`bytesSent`/`bytesReceived`)
- **Browser Memory**: Real JavaScript heap usage via `performance.memory.usedJSHeapSize`
- **Server Memory**: Node.js process memory via `process.memoryUsage()`
- **Connection Success Rates**: Real WebSocket/WebRTC connection establishment tracking
- **Video Stream Counts**: Live DOM queries counting active video elements

**Excluded Unreliable Metrics**:
- ❌ **Latency**: Browser navigation timing not accurate for real-time VR streaming
- ❌ **Frame Rate**: WebGL canvas FPS cannot be reliably measured from browser APIs
- ❌ **CPU Usage**: Browser APIs don't provide accurate system CPU metrics

**Quality Improvements**:
- Removed all simulated/placeholder data (was: latency=10ms, frame_rate=30fps, cpu=20%)
- Added WebRTC stats exposure to all client pages for load testing access
- Enhanced server memory tracking with real Node.js process metrics
- Statistical analysis now only performed on measurable, reliable data

## Development Commands

### Frontend Development
```bash
cd client
npm run dev      # Development server (port 5173)
npm run build    # Production build
npm run lint     # Code linting
```

### Backend Development
```bash
cd p2p-server  
npm run dev      # P2P signaling (port 3001)
```

### Load Testing
```bash
cd load-tests
python3 setup.py                    # Setup environment
source venv/bin/activate            # Activate venv
python main.py comparison           # Full academic comparison (all 8 scenarios)
python main.py single --scenario basic_comparison --architecture p2p  # Single test
python main.py single --scenario viewer_heavy --architecture clientserver  # Test broadcasting
```

## Known Issues & Solutions

### 1. WebGL Canvas Capture
- **Issue**: Black frames when using `drawImage()` on WebGL canvas
- **Solution**: Use `ImageCapture API` with video track from `captureStream()`
- **Browser Support**: Chrome/Edge (fallback implemented)

### 2. Tab Visibility Performance
- **Issue**: Canvas rendering throttled when tabs lose focus
- **Workaround**: Keep streaming tabs active during testing
- **Future**: Consider server-side rendering

### 3. TypeScript Integration
- **Issue**: A-Frame elements not recognized by TypeScript
- **Solution**: Custom JSX type definitions in `aframe-jsx.d.ts`

## Performance Characteristics

### P2P Architecture
- **Pros**: Low latency, distributed load, no server processing
- **Cons**: Quadratic connection scaling, high client bandwidth, complex connection management
- **Best For**: Small groups (2-10 clients)

## Future Development Areas

### 1. Optimization Opportunities
- Adaptive bitrate based on network conditions
- WebCodecs API for hardware acceleration
- Advanced compression algorithms

### 2. Feature Extensions
- Multi-room support
- Audio streaming integration
- Mobile VR client support
- Recording and playback functionality

### 3. Research Applications
- Network topology optimization
- Machine learning for adaptive streaming
- Cross-platform compatibility studies

## Testing & Quality Assurance

### Manual Testing Checklist
1. **P2P Flow**: Start 2+ clients → Navigate to `/p2p-client` → Check `/p2p-video` shows streams
2. **Performance**: Monitor bandwidth metrics, frame rates, connection stability
3. **Edge Cases**: Tab switching, network interruptions, server restarts

### Automated Testing
- Load testing framework provides comprehensive automated testing
- Multiple runs ensure statistical reliability
- Generated reports track performance regressions

## Deployment Notes

### Development Environment
- **Node.js**: v18+ recommended
- **Browser**: Chrome/Edge for full ImageCapture API support
- **Ports**: 3001 (P2P), 5173 (frontend)

### Production Considerations
- SSL certificates required for WebRTC in production
- STUN/TURN servers needed for P2P NAT traversal
- Security: Input validation, rate limiting, CORS policies

## Documentation Files

- `/challenges.md` - Detailed technical challenges and solutions
- `/load-tests/README.md` - Load testing framework documentation
- This file (`/CLAUDE.md`) - Development continuation guide

---

**Note**: This project demonstrates P2P approach for VR video streaming with academic-quality performance analysis. The load testing framework generates publication-ready research data.