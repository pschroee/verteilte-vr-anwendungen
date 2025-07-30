#!/usr/bin/env python3
"""
Python VR Load Testing Framework
Main entry point for running VR streaming performance tests
"""

import asyncio
import logging
import json
import sys
import argparse
from pathlib import Path
from datetime import datetime
from typing import List, Dict, Optional
import traceback

# Setup logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler('load_test.log')
    ]
)

logger = logging.getLogger(__name__)

# Add src to path
sys.path.insert(0, str(Path(__file__).parent / 'src'))

from src.models import TestScenario, BrowserConfig, Architecture, ClientType, TestResult, ComparisonResult
from src.browser_manager import BrowserManager
from src.server_manager import ServerManager

class LoadTestOrchestrator:
    """Main orchestrator for VR load testing"""
    
    def __init__(self, project_root: Path):
        self.project_root = project_root
        self.scenarios: List[TestScenario] = []
        self.browser_config = BrowserConfig(
            headless=False,  # Show browsers so you can see the VR scenes
            window_width=1280,
            window_height=720,
            timeout=60000
        )
        self.results: List[TestResult] = []
        
    def load_scenarios(self) -> bool:
        """Load test scenarios from config file"""
        scenarios_file = Path(__file__).parent / 'config' / 'scenarios.json'
        
        try:
            with open(scenarios_file, 'r') as f:
                scenarios_data = json.load(f)
            
            self.scenarios = []
            for scenario_data in scenarios_data:
                scenario = TestScenario(
                    name=scenario_data['name'],
                    description=scenario_data['description'],
                    client_count=scenario_data['clientCount'],
                    video_client_count=scenario_data['videoClientCount'],
                    duration=scenario_data['duration'],
                    client_creation_delay=scenario_data['clientCreationDelay'],
                    video_client_creation_delay=scenario_data['videoClientCreationDelay'],
                    metrics=scenario_data['metrics']
                )
                self.scenarios.append(scenario)
            
            logger.info(f"📋 Loaded {len(self.scenarios)} test scenarios")
            return True
            
        except Exception as e:
            logger.error(f"❌ Failed to load scenarios: {e}")
            return False
    
    async def run_single_test(self, scenario: TestScenario, architecture: Architecture, server_manager=None) -> Optional[TestResult]:
        """Run a single test scenario"""
        logger.info(f"🧪 Running {scenario.name} for {architecture.value}")
        total_clients = scenario.client_count + scenario.video_client_count
        logger.info(f"📊 Test config: {scenario.client_count} players, {scenario.video_client_count} video viewers, {total_clients} total clients, {scenario.duration/1000}s duration")
        
        result = TestResult(
            scenario_name=scenario.name,
            architecture=architecture,
            start_time=datetime.now()
        )
        
        # Create browser manager
        browser_manager = BrowserManager(self.browser_config)
        
        # Add metrics callback
        browser_manager.add_metrics_callback(lambda metrics: result.add_metric(metrics))
        
        try:
            # Start browser manager
            await browser_manager.start()
            
            # Use direct client counts from scenario
            player_count = scenario.client_count
            viewer_count = scenario.video_client_count
            
            logger.info(f"👥 Creating {player_count} players and {viewer_count} video viewers")
            
            # Create client URLs
            base_urls = {
                Architecture.P2P: {
                    ClientType.PLAYER: 'http://localhost:5173/p2p-client',
                    ClientType.VIEWER: 'http://localhost:5173/p2p-video'
                },
                Architecture.CLIENT_SERVER: {
                    ClientType.PLAYER: 'http://localhost:5173/clientserver-client',
                    ClientType.VIEWER: 'http://localhost:5173/clientserver-video'
                }
            }
            
            # Create players with staggered delays
            logger.info("⏳ Creating players with staggered delays...")
            player_results = []
            for i in range(player_count):
                client_id = f"player-{i+1}"
                url = base_urls[architecture][ClientType.PLAYER]
                
                # Add delay between client creations (except for the first one)
                if i > 0:
                    delay_seconds = scenario.client_creation_delay / 1000
                    logger.info(f"⏸️ Waiting {delay_seconds}s before creating {client_id}...")
                    await asyncio.sleep(delay_seconds)
                
                player_result = await browser_manager.create_client(client_id, url, architecture, ClientType.PLAYER)
                player_results.append(player_result)
            
            # Create video viewers with staggered delays
            logger.info("⏳ Creating video viewers with staggered delays...")
            viewer_results = []
            for i in range(viewer_count):
                client_id = f"viewer-{i+1}"
                url = base_urls[architecture][ClientType.VIEWER]
                
                # Add delay between video client creations (except for the first one)
                if i > 0:
                    delay_seconds = scenario.video_client_creation_delay / 1000
                    logger.info(f"⏸️ Waiting {delay_seconds}s before creating {client_id}...")
                    await asyncio.sleep(delay_seconds)
                
                viewer_result = await browser_manager.create_client(client_id, url, architecture, ClientType.VIEWER)
                viewer_results.append(viewer_result)
            
            # Count successful clients
            successful_players = sum(1 for r in player_results if r is True)
            successful_viewers = sum(1 for r in viewer_results if r is True)
            total_successful = successful_players + successful_viewers
            total_expected = player_count + viewer_count
            
            logger.info(f"✅ Created {total_successful}/{total_expected} clients successfully")
            logger.info(f"   Players: {successful_players}/{player_count}")
            logger.info(f"   Video Viewers: {successful_viewers}/{viewer_count}")
            
            if total_successful == 0:
                raise Exception("No clients were created successfully")
            
            # Wait for stabilization after all clients are created
            if successful_viewers > 0:
                stabilization_delay = scenario.video_client_creation_delay / 1000
                logger.info(f"⏳ Waiting {stabilization_delay}s for WebRTC connections to stabilize...")
                await asyncio.sleep(stabilization_delay)
            
            # Start server metrics collection if server_manager is available
            if server_manager:
                logger.info("📊 Starting server metrics collection...")
                await server_manager.start_all_metrics_collection()
            
            # Run test for specified duration
            logger.info(f"⏱️ Running test for {scenario.duration/1000} seconds...")
            await asyncio.sleep(scenario.duration / 1000)
            
            # Stop server metrics collection
            if server_manager:
                logger.info("📊 Stopping server metrics collection...")
                server_metrics = await server_manager.stop_all_metrics_collection()
                result.server_metrics = server_metrics
                
                # Log server metrics summary
                for server_name, metrics_data in server_metrics.items():
                    metrics_count = len(metrics_data.get('metrics', []))
                    logger.info(f"📊 Collected {metrics_count} server metrics from {server_name}")
            
            
            result.end_time = datetime.now()
            result.success = True
            
            logger.info(f"✅ Test completed: {len(result.metrics)} metrics collected")
            
        except Exception as e:
            logger.error(f"❌ Test failed: {e}")
            result.end_time = datetime.now()
            result.success = False
            result.error_message = str(e)
            
        finally:
            # Clean up browser manager
            try:
                await browser_manager.stop()
            except Exception as e:
                logger.warning(f"Error stopping browser manager: {e}")
        
        # Calculate summary statistics
        result.calculate_summary_stats()
        
        return result
    
    async def run_comparison_test(self, scenario_name: Optional[str] = None) -> List[ComparisonResult]:
        """Run comparison tests between P2P and Client-Server architectures"""
        logger.info("🚀 Starting VR streaming architecture comparison tests")
        
        # Filter scenarios
        scenarios_to_run = self.scenarios
        if scenario_name:
            scenarios_to_run = [s for s in self.scenarios if s.name == scenario_name]
            if not scenarios_to_run:
                logger.error(f"❌ Scenario '{scenario_name}' not found")
                return []
        
        comparison_results = []
        
        # Start server manager
        server_manager = ServerManager(self.project_root)
        server_started = await server_manager.start_all_servers()
        
        if not server_started:
            logger.error("❌ Failed to start servers")
            return []
        
        try:
            for scenario in scenarios_to_run:
                logger.info(f"\n🎯 Running scenario: {scenario.name}")
                logger.info(f"📝 Description: {scenario.description}")
                
                # Run P2P test
                p2p_result = await self.run_single_test(scenario, Architecture.P2P, server_manager)
                if not p2p_result or not p2p_result.success:
                    logger.error(f"❌ P2P test failed for {scenario.name}")
                    continue
                
                # Wait between tests
                logger.info("⏸️ Waiting 10 seconds between architecture tests...")
                await asyncio.sleep(10)
                
                # Run Client-Server test
                cs_result = await self.run_single_test(scenario, Architecture.CLIENT_SERVER, server_manager)
                if not cs_result or not cs_result.success:
                    logger.error(f"❌ Client-Server test failed for {scenario.name}")
                    continue
                
                # Create comparison result
                comparison = ComparisonResult(
                    scenario_name=scenario.name,
                    p2p_result=p2p_result,
                    clientserver_result=cs_result
                )
                comparison.calculate_comparison()
                comparison_results.append(comparison)
                
                # Log quick summary
                logger.info(f"📊 {scenario.name} Results:")
                logger.info(f"   P2P: {p2p_result.summary_stats.get('latency_mean', 0):.1f}ms latency")
                logger.info(f"   C-S: {cs_result.summary_stats.get('latency_mean', 0):.1f}ms latency")
                
        finally:
            # Stop servers
            await server_manager.stop_all_servers()
        
        return comparison_results
    
    def save_results(self, comparison_results: List[ComparisonResult]):
        """Save test results to files"""
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        results_dir = Path(__file__).parent / 'results'
        results_dir.mkdir(exist_ok=True)
        
        # Save raw results as JSON
        raw_data = []
        for comp in comparison_results:
            raw_data.append({
                'scenario': comp.scenario_name,
                'p2p_metrics': [m.to_dict() for m in comp.p2p_result.metrics],
                'p2p_server_metrics': comp.p2p_result.server_metrics,
                'clientserver_metrics': [m.to_dict() for m in comp.clientserver_result.metrics],
                'clientserver_server_metrics': comp.clientserver_result.server_metrics,
                'comparison_stats': comp.comparison_stats,
                'statistical_tests': comp.statistical_tests
            })
        
        raw_file = results_dir / f'raw_results_{timestamp}.json'
        with open(raw_file, 'w') as f:
            json.dump(raw_data, f, indent=2, default=str)
        
        logger.info(f"💾 Results saved to {raw_file}")
        
        # Generate summary report
        self._generate_summary_report(comparison_results, results_dir / f'summary_{timestamp}.md')
    
    def save_single_result(self, result: TestResult):
        """Save a single test result to files"""
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        results_dir = Path(__file__).parent / 'results'
        results_dir.mkdir(exist_ok=True)
        
        # Save single result as JSON
        single_data = {
            'scenario': result.scenario_name,
            'architecture': result.architecture.value,
            'start_time': result.start_time.isoformat(),
            'end_time': result.end_time.isoformat() if result.end_time else None,
            'duration_seconds': result.duration_seconds,
            'success': result.success,
            'error_message': result.error_message,
            'client_metrics': [m.to_dict() for m in result.metrics],
            'server_metrics': result.server_metrics,
            'summary_stats': result.summary_stats
        }
        
        single_file = results_dir / f'single_test_{result.architecture.value}_{timestamp}.json'
        with open(single_file, 'w') as f:
            json.dump(single_data, f, indent=2, default=str)
        
        logger.info(f"💾 Single test results saved to {single_file}")
    
    def _generate_summary_report(self, comparison_results: List[ComparisonResult], output_file: Path):
        """Generate a markdown summary report"""
        with open(output_file, 'w') as f:
            f.write("# VR Streaming Architecture Comparison Results\n\n")
            f.write(f"Generated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n\n")
            
            for comp in comparison_results:
                f.write(f"## {comp.scenario_name}\n\n")
                
                # Focus on bandwidth comparison (only reliable metric)
                bandwidth_stats = comp.comparison_stats.get('bandwidth', {})
                f.write(f"**WebRTC Bandwidth (Reliable Metric):**\n")
                f.write(f"- P2P: {bandwidth_stats.get('p2p_mean', 0):.2f} Mbps\n")
                f.write(f"- Client-Server: {bandwidth_stats.get('clientserver_mean', 0):.2f} Mbps\n")
                f.write(f"- Winner: {bandwidth_stats.get('winner', 'N/A')}\n")
                f.write(f"- Improvement: {bandwidth_stats.get('improvement_percent', 0):.1f}%\n\n")
                
                # Statistical significance for bandwidth
                bandwidth_test = comp.statistical_tests.get('bandwidth', {})
                p_value = bandwidth_test.get('p_value', 1.0)
                f.write(f"**Statistical Significance (Bandwidth):**\n")
                f.write(f"- p-value: {p_value:.4f}\n")
                f.write(f"- Significant: {'Yes' if p_value < 0.05 else 'No'}\n")
                f.write(f"- Effect size: {bandwidth_test.get('effect_size', 0):.3f}\n\n")
                
                f.write(f"**Note:** Latency, Frame Rate, and CPU metrics excluded due to unreliability in browser environment.\n\n")
        
        logger.info(f"📄 Summary report saved to {output_file}")
    
    def print_single_test_results(self, result: TestResult):
        """Print detailed results for a single test to console"""
        print("\n" + "="*80)
        print(f"🎯 TEST RESULTS: {result.scenario_name} - {result.architecture.value.upper()}")
        print("="*80)
        
        # Test overview
        duration = result.duration_seconds
        print(f"📊 Test Duration: {duration:.2f} seconds")
        print(f"📈 Total Metrics Collected: {len(result.metrics)}")
        print(f"✅ Test Status: {'SUCCESS' if result.success else 'FAILED'}")
        if result.error_message:
            print(f"❌ Error: {result.error_message}")
        
        if not result.summary_stats:
            print("⚠️  No summary statistics available")
            return
            
        print(f"\n📊 REAL PERFORMANCE METRICS")
        print("-" * 40)
        
        # Only show reliable metrics with non-zero values
        bandwidth_mean = result.summary_stats.get('bandwidth_mean', 0)
        memory_mean = result.summary_stats.get('memory_mean', 0)
        
        if bandwidth_mean > 0:
            print(f"📡 WebRTC Bandwidth (REAL):")
            print(f"   Average: {bandwidth_mean:.2f} Mbps")
            print(f"   Std Dev: {result.summary_stats.get('bandwidth_stdev', 0):.2f} Mbps")
        else:
            print(f"📡 WebRTC Bandwidth: No real data available (0 Mbps)")
        
        if memory_mean > 0:
            print(f"🧠 Browser Memory Usage (REAL):")
            print(f"   Average: {memory_mean:.1f} MB")
            print(f"   Std Dev: {result.summary_stats.get('memory_stdev', 0):.1f} MB")
        else:
            print(f"🧠 Browser Memory Usage: No real data available (0 MB)")
        
        # Removed unreliable metrics:
        print(f"\n⚠️  EXCLUDED METRICS (unreliable/simulated):")
        print(f"   ❌ Latency: Browser navigation timing not accurate for VR streaming")
        print(f"   ❌ Frame Rate: Cannot reliably measure WebGL canvas FPS from browser")
        print(f"   ❌ CPU Usage: Browser API doesn't provide real CPU metrics")
        
        # Connection stats
        print(f"🔗 Connection:")
        print(f"   Success Rate: {result.summary_stats.get('connection_success_rate', 0):.1f}%")
        print(f"   Unique Clients: {result.summary_stats.get('unique_clients', 0)}")
        
        # Server metrics summary
        if result.server_metrics:
            print(f"\n🖥️ SERVER METRICS")
            print("-" * 40)
            for server_name, server_data in result.server_metrics.items():
                metrics = server_data.get('metrics', [])
                if metrics:
                    display_name = server_name.upper().replace('CLIENTSERVER-SERVER', 'CLIENT-SERVER WEBRTC RELAY')
                    print(f"📊 {display_name}:")
                    print(f"   Duration: {server_data.get('duration', 0)/1000:.1f}s")
                    print(f"   Data Points: {len(metrics)}")
                    
                    # Calculate bandwidth and throughput statistics
                    if metrics:
                        # Get first and last measurements for totals
                        first_metric = metrics[0]
                        last_metric = metrics[-1]
                        
                        # Calculate bandwidth throughput
                        if 'bandwidth' in last_metric:
                            bandwidth_data = last_metric['bandwidth']
                            total_bytes_in = bandwidth_data.get('bytesIn', 0)
                            total_bytes_out = bandwidth_data.get('bytesOut', 0)
                            video_bytes = bandwidth_data.get('videoDataBytes', 0)
                            
                            duration_seconds = server_data.get('duration', 0) / 1000
                            if duration_seconds > 0:
                                throughput_in_mbps = (total_bytes_in * 8) / (duration_seconds * 1000000)
                                throughput_out_mbps = (total_bytes_out * 8) / (duration_seconds * 1000000)
                                
                                print(f"   📈 BANDWIDTH & THROUGHPUT:")
                                print(f"      Total Bytes In: {total_bytes_in:,} bytes")
                                print(f"      Total Bytes Out: {total_bytes_out:,} bytes")
                                if video_bytes > 0:
                                    print(f"      Video Data: {video_bytes:,} bytes")
                                print(f"      Avg Throughput In: {throughput_in_mbps:.3f} Mbps")
                                print(f"      Avg Throughput Out: {throughput_out_mbps:.3f} Mbps")
                        
                        # Calculate averages for connection metrics
                        recent_metrics = metrics[-10:] if len(metrics) >= 10 else metrics
                        if recent_metrics:
                            if 'connectedPeers' in recent_metrics[0]:
                                # P2P server metrics
                                avg_peers = sum(m.get('connectedPeers', 0) for m in recent_metrics) / len(recent_metrics)
                                total_signals = recent_metrics[-1].get('signalMessages', 0)
                                total_connections = recent_metrics[-1].get('totalConnections', 0)
                                total_disconnections = recent_metrics[-1].get('totalDisconnections', 0)
                                
                                print(f"   📊 CONNECTION METRICS:")
                                print(f"      Avg Connected Peers: {avg_peers:.1f}")
                                print(f"      Total Signal Messages: {total_signals}")
                                print(f"      Total Connections: {total_connections}")
                                print(f"      Total Disconnections: {total_disconnections}")
                                
                            elif 'connectedPlayers' in recent_metrics[0]:
                                # Client-server WebRTC star topology metrics
                                avg_players = sum(m.get('connectedPlayers', 0) for m in recent_metrics) / len(recent_metrics)
                                avg_viewers = sum(m.get('connectedViewers', 0) for m in recent_metrics) / len(recent_metrics)
                                total_video_frames = recent_metrics[-1].get('videoFrames', 0)
                                total_webrtc = recent_metrics[-1].get('webrtcConnections', 0)
                                avg_active_streams = sum(m.get('activeStreams', 0) for m in recent_metrics) / len(recent_metrics)
                                total_connections = recent_metrics[-1].get('totalConnections', 0)
                                total_disconnections = recent_metrics[-1].get('totalDisconnections', 0)
                                
                                print(f"   📊 WEBRTC STAR TOPOLOGY METRICS:")
                                print(f"      Avg Players (WebRTC to server): {avg_players:.1f}")
                                print(f"      Avg Viewers (WebRTC from server): {avg_viewers:.1f}")
                                print(f"      Avg Active Video Streams: {avg_active_streams:.1f}")
                                print(f"      Total WebRTC Video Frames: {total_video_frames}")
                                print(f"      Server WebRTC Connections: {total_webrtc}")
                                print(f"      Total Socket.IO Connections: {total_connections}")
                                print(f"      Total Disconnections: {total_disconnections}")
                                
                                # Calculate stream multiplication factor
                                if avg_players > 0 and avg_viewers > 0:
                                    stream_multiplier = avg_players * avg_viewers
                                    print(f"      📈 Stream Multiplication Factor: {avg_players:.1f} × {avg_viewers:.1f} = {stream_multiplier:.1f}")
                                    print(f"      📊 Server processes {stream_multiplier:.1f}x more streams than P2P")
                                
                                # Display server memory usage if available
                                if 'memory' in recent_metrics[-1]:
                                    memory_data = recent_metrics[-1]['memory']
                                    heap_used_mb = memory_data.get('heapUsed', 0) / (1024 * 1024)
                                    heap_total_mb = memory_data.get('heapTotal', 0) / (1024 * 1024)
                                    rss_mb = memory_data.get('rss', 0) / (1024 * 1024)
                                    
                                    print(f"   🧠 SERVER MEMORY USAGE (REAL):")
                                    print(f"      Heap Used: {heap_used_mb:.1f} MB")
                                    print(f"      Heap Total: {heap_total_mb:.1f} MB")
                                    print(f"      RSS (Resident Set): {rss_mb:.1f} MB")
        
        print("="*80)
        print("✨ Single test completed!")
        print("="*80 + "\n")

async def main():
    """Main entry point"""
    parser = argparse.ArgumentParser(description='Python VR Load Testing Framework')
    parser.add_argument('command', choices=['comparison', 'single'], help='Test command to run')
    parser.add_argument('--scenario', help='Specific scenario to run (for single command)')
    parser.add_argument('--architecture', choices=['p2p', 'clientserver'], help='Architecture to test (for single command)')
    parser.add_argument('--save', action='store_true', help='Save single test results to file (single command only)')
    parser.add_argument('--debug', action='store_true', help='Enable debug logging')
    
    args = parser.parse_args()
    
    if args.debug:
        logging.getLogger().setLevel(logging.DEBUG)
    
    # Initialize orchestrator
    project_root = Path(__file__).parent.parent
    orchestrator = LoadTestOrchestrator(project_root)
    
    # Load scenarios
    if not orchestrator.load_scenarios():
        sys.exit(1)
    
    try:
        if args.command == 'comparison':
            # Run comparison tests
            results = await orchestrator.run_comparison_test(args.scenario)
            if results:
                orchestrator.save_results(results)
                logger.info(f"🎉 Comparison complete! Tested {len(results)} scenarios")
            else:
                logger.error("❌ No results generated")
                sys.exit(1)
                
        elif args.command == 'single':
            if not args.scenario or not args.architecture:
                logger.error("❌ Single command requires --scenario and --architecture")
                sys.exit(1)
            
            scenario = next((s for s in orchestrator.scenarios if s.name == args.scenario), None)
            if not scenario:
                logger.error(f"❌ Scenario '{args.scenario}' not found")
                sys.exit(1)
            
            architecture = Architecture.P2P if args.architecture == 'p2p' else Architecture.CLIENT_SERVER
            
            # Start servers
            server_manager = ServerManager(project_root)
            await server_manager.start_servers_for_architecture(args.architecture)
            
            try:
                result = await orchestrator.run_single_test(scenario, architecture, server_manager)
                if result and result.success:
                    # Print detailed results to console
                    orchestrator.print_single_test_results(result)
                    
                    # Save to file if requested
                    if args.save:
                        # Save single test result directly
                        orchestrator.save_single_result(result)
                        logger.info(f"💾 Results saved to files")
                        
                    logger.info(f"✅ Single test completed successfully with {len(result.metrics)} metrics")
                else:
                    logger.error("❌ Test failed")
                    if result and result.error_message:
                        logger.error(f"Error details: {result.error_message}")
                    sys.exit(1)
            finally:
                await server_manager.stop_all_servers()
                
    except KeyboardInterrupt:
        logger.info("⏹️ Test interrupted by user")
        sys.exit(1)
    except Exception as e:
        logger.error(f"❌ Unexpected error: {e}")
        logger.debug(traceback.format_exc())
        sys.exit(1)

if __name__ == '__main__':
    asyncio.run(main())