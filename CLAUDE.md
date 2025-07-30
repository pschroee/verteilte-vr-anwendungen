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
- **Academic-quality performance comparison framework**
- **Puppeteer-based automated testing**
- **Statistical analysis with publication-ready reports**

## Critical Technical Details

### Video Streaming Implementation

#### WebGL Frame Capture (SOLVED ISSUE)
- **Problem**: Standard `canvas.drawImage()` doesn't capture live WebGL content
- **Solution**: Use `ImageCapture API` on video track from `canvas.captureStream()`
- **Code Location**: P2P implementation in `P2PClientPage.tsx`
- **Key Code**:
```typescript
const videoTrack = canvasStreamRef.current.getVideoTracks()[0]
const imageCapture = new (window as any).ImageCapture(videoTrack)
imageCapture.grabFrame().then((imageBitmap: ImageBitmap) => {
  // Convert to JPEG and transmit
})
```

#### Frame Processing Pipeline
- **P2P**: Canvas → MediaStream → WebRTC → Direct video display
- **Client-Server**: Canvas → MediaStream → WebRTC → Server → WebRTC → Canvas display
- **Frame Rate**: 30 FPS for P2P, 50ms position updates for both architectures
- **Resolution**: Both architectures use MediaStream, ClientServer relays via server WebRTC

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
Generate academic-quality performance data for P2P architecture across different scales (2-30 clients).

### Components
- **Puppeteer Client Spawner**: Automated browser simulation
- **Metrics Collector**: Real-time performance monitoring
- **P2P Test Runner**: P2P architecture testing
- **Academic Report Generator**: Statistical analysis with LaTeX/CSV/HTML output

### Usage
```bash
# Start servers first
cd p2p-server && npm run dev      # Port 3001  
cd client && npm run dev          # Port 5173

# Run load tests
cd load-tests
npm run test:comparison           # Full comparison
npm run test:dry-run             # Verify setup
```

### Test Scenarios
- `baseline_2_clients` - Basic comparison (60s)
- `small_scale_5_clients` - Small groups (120s)
- `medium_scale_10_clients` - Medium scale (180s)
- `large_scale_15_clients` - Large groups (300s)
- `stress_test_20_clients` - High load (300s)
- `extreme_scale_30_clients` - Maximum capacity (300s)

### Generated Reports
- **LaTeX**: Publication-ready academic format
- **CSV**: Raw data for statistical software
- **HTML**: Interactive dashboards
- **Statistical Analysis**: T-tests, effect sizes, confidence intervals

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
npm run test:comparison     # Full academic comparison
npm run test:p2p           # P2P architecture only
npm run test:clientserver  # Client-server only
npm run report             # Generate reports from existing data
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