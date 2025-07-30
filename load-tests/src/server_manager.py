"""
Server Management for VR Load Testing
Manages the Node.js VR streaming servers
"""

import asyncio
import logging
import subprocess
import signal
import time
import httpx
import json
from typing import Dict, List, Optional, Any
from pathlib import Path
import os
import psutil

logger = logging.getLogger(__name__)

class ServerManager:
    """Manages VR streaming servers for load testing"""
    
    def __init__(self, project_root: Path):
        self.project_root = project_root
        self.processes: Dict[str, subprocess.Popen] = {}
        self.metrics_sessions: Dict[str, str] = {}  # server_name -> session_id mapping
        self.server_configs = {
            'frontend': {
                'name': 'Frontend Dev Server',
                'cwd': project_root / 'client',
                'command': ['npm', 'run', 'dev'],
                'port': 5173,
                'health_url': 'http://localhost:5173',
                'startup_delay': 3
            },
            'p2p-server': {
                'name': 'P2P Signaling Server',
                'cwd': project_root / 'p2p-server',
                'command': ['npm', 'start'],
                'port': 3001,
                'health_url': 'http://localhost:3001/health',
                'startup_delay': 5
            },
            'clientserver-server': {
                'name': 'Client-Server Relay',
                'cwd': project_root / 'clientserver-server',
                'command': ['npm', 'start'],
                'port': 3000,
                'health_url': 'http://localhost:3000/health',
                'startup_delay': 5
            }
        }
        self.startup_timeout = 120  # seconds
        
    async def start_metrics_collection(self, server_name: str) -> Optional[str]:
        """Start metrics collection for a specific server"""
        config = self.server_configs.get(server_name)
        if not config or 'health_url' not in config:
            logger.warning(f"No metrics available for {server_name}")
            return None
        
        # Only start metrics for servers that support it (not frontend)
        if server_name == 'frontend':
            return None
            
        try:
            base_url = config['health_url'].replace('/health', '')
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.post(f"{base_url}/metrics/start")
                if response.status_code == 200:
                    data = response.json()
                    session_id = data.get('sessionId')
                    self.metrics_sessions[server_name] = session_id
                    logger.info(f"📊 Started metrics collection for {config['name']}: {session_id}")
                    return session_id
                else:
                    logger.warning(f"Failed to start metrics for {server_name}: {response.status_code}")
                    return None
        except Exception as e:
            logger.warning(f"Error starting metrics collection for {server_name}: {e}")
            return None
    
    async def stop_metrics_collection(self, server_name: str) -> Optional[Dict[str, Any]]:
        """Stop metrics collection for a specific server and return the data"""
        config = self.server_configs.get(server_name)
        session_id = self.metrics_sessions.get(server_name)
        
        if not config or not session_id or 'health_url' not in config:
            return None
            
        try:
            base_url = config['health_url'].replace('/health', '')
            async with httpx.AsyncClient(timeout=30.0) as client:  # Longer timeout for data retrieval
                response = await client.post(f"{base_url}/metrics/stop?sessionId={session_id}")
                if response.status_code == 200:
                    metrics_data = response.json()
                    logger.info(f"📊 Stopped metrics collection for {config['name']}: {len(metrics_data.get('metrics', []))} data points")
                    del self.metrics_sessions[server_name]
                    return metrics_data
                else:
                    logger.warning(f"Failed to stop metrics for {server_name}: {response.status_code}")
                    return None
        except Exception as e:
            logger.warning(f"Error stopping metrics collection for {server_name}: {e}")
            return None
    
    async def start_all_metrics_collection(self) -> Dict[str, str]:
        """Start metrics collection for all running servers that support it"""
        sessions = {}
        for server_name in self.processes.keys():
            session_id = await self.start_metrics_collection(server_name)
            if session_id:
                sessions[server_name] = session_id
        return sessions
    
    async def stop_all_metrics_collection(self) -> Dict[str, Dict[str, Any]]:
        """Stop metrics collection for all servers and return all data"""
        all_metrics = {}
        for server_name in list(self.metrics_sessions.keys()):
            metrics_data = await self.stop_metrics_collection(server_name)
            if metrics_data:
                all_metrics[server_name] = metrics_data
        return all_metrics
        
    async def start_servers_for_architecture(self, architecture: str) -> bool:
        """Start servers required for specific architecture"""
        if architecture == 'p2p':
            required_servers = ['frontend', 'p2p-server']
        elif architecture == 'clientserver':
            required_servers = ['frontend', 'clientserver-server']
        else:
            required_servers = ['frontend', 'p2p-server', 'clientserver-server']
        
        logger.info(f"🚀 Starting servers for {architecture} architecture: {required_servers}")
        
        # Stop any existing servers first
        await self.stop_all_servers()
        
        # Start required servers in sequence
        for server_name in required_servers:
            if server_name not in self.server_configs:
                logger.error(f"❌ Unknown server: {server_name}")
                await self.stop_all_servers()
                return False
                
            config = self.server_configs[server_name]
            success = await self._start_server(server_name, config)
            if not success:
                logger.error(f"❌ Failed to start {config['name']}")
                await self.stop_all_servers()
                return False
        
        logger.info("✅ Required servers started successfully")
        return True
    
    async def start_all_servers(self) -> bool:
        """Start all required servers"""
        return await self.start_servers_for_architecture('both')
    
    async def _start_server(self, server_name: str, config: Dict) -> bool:
        """Start a single server"""
        logger.info(f"🔧 Starting {config['name']}...")
        
        try:
            # Change to server directory
            cwd = config['cwd']
            if not cwd.exists():
                logger.error(f"❌ Server directory not found: {cwd}")
                return False
            
            # Start process
            process = subprocess.Popen(
                config['command'],
                cwd=str(cwd),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                bufsize=1,
                universal_newlines=True
            )
            
            self.processes[server_name] = process
            logger.info(f"🔄 Started {config['name']} (PID: {process.pid})")
            
            # Wait for startup
            await asyncio.sleep(config['startup_delay'])
            
            # Check if process is still running
            if process.poll() is not None:
                stdout, stderr = process.communicate()
                logger.error(f"❌ {config['name']} exited early:")
                logger.error(f"STDOUT: {stdout}")
                logger.error(f"STDERR: {stderr}")
                return False
            
            # For Vite dev server, give it a moment to fully start
            if server_name == 'frontend':
                await asyncio.sleep(2)
            
            # Health check
            health_success = await self._health_check(server_name, config)
            if not health_success:
                logger.warning(f"⚠️ Health check failed for {config['name']}, but continuing...")
                # Don't fail completely - some servers might not have health endpoints
                # Just wait a bit more to ensure server is stable
                await asyncio.sleep(2)
            
            logger.info(f"✅ {config['name']} is running")
            return True
            
        except Exception as e:
            logger.error(f"❌ Error starting {config['name']}: {e}")
            return False
    
    async def _health_check(self, server_name: str, config: Dict, max_attempts: int = 10) -> bool:
        """Perform health check on server"""
        health_url = config.get('health_url')
        if not health_url:
            return True  # Skip health check if no URL provided
        
        logger.info(f"🩺 Health checking {config['name']} at {health_url}")
        
        async with httpx.AsyncClient(timeout=5.0) as client:
            for attempt in range(max_attempts):
                try:
                    # Try health endpoint first
                    response = await client.get(health_url)
                    if response.status_code == 200:
                        logger.info(f"✅ {config['name']} health check passed")
                        return True
                    
                except (httpx.RequestError, httpx.HTTPStatusError):
                    # For frontend server, try HEAD request to root
                    if server_name == 'frontend':
                        try:
                            response = await client.head('http://localhost:5173/')
                            if response.status_code in [200, 404]:  # 404 is OK for Vite dev server
                                logger.info(f"✅ {config['name']} health check passed (HEAD)")
                                return True
                        except:
                            pass
                
                if attempt < max_attempts - 1:
                    await asyncio.sleep(2)
                    logger.info(f"⏳ Health check attempt {attempt + 1}/{max_attempts} for {config['name']}")
        
        logger.warning(f"⚠️ Health check failed for {config['name']} after {max_attempts} attempts")
        return False
    
    async def stop_all_servers(self):
        """Stop all servers"""
        logger.info("🛑 Stopping all servers...")
        
        # First, try to terminate processes gracefully
        for server_name, process in self.processes.items():
            if process and process.poll() is None:
                logger.info(f"🔄 Terminating {server_name} (PID: {process.pid})")
                try:
                    process.terminate()
                except:
                    pass
        
        # Wait a bit for graceful shutdown
        await asyncio.sleep(3)
        
        # Force kill any remaining processes
        for server_name, process in self.processes.items():
            if process and process.poll() is None:
                logger.info(f"💀 Force killing {server_name} (PID: {process.pid})")
                try:
                    process.kill()
                except:
                    pass
        
        # Kill processes by port as backup
        await self._kill_processes_by_port()
        
        self.processes.clear()
        logger.info("✅ All servers stopped")
    
    async def _kill_processes_by_port(self):
        """Kill processes using specific ports"""
        ports = [3000, 3001, 5173, 5174]
        
        for port in ports:
            try:
                # Find processes using the port
                for proc in psutil.process_iter(['pid', 'name']):
                    try:
                        connections = proc.connections()
                        for conn in connections:
                            if conn.laddr.port == port:
                                logger.info(f"🔪 Killing process {proc.info['pid']} ({proc.info['name']}) using port {port}")
                                proc.kill()
                                break
                    except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                        pass
                        
            except Exception as e:
                logger.warning(f"Error killing processes on port {port}: {e}")
    
    def are_servers_running(self) -> Dict[str, bool]:
        """Check which servers are currently running"""
        status = {}
        for server_name, process in self.processes.items():
            status[server_name] = process is not None and process.poll() is None
        return status
    
    async def get_server_logs(self, server_name: str, lines: int = 20) -> Optional[str]:
        """Get recent logs from a server"""
        process = self.processes.get(server_name)
        if not process:
            return None
        
        try:
            # This is a simplified version - in practice you'd want to capture logs differently
            return f"Logs for {server_name} (PID: {process.pid})"
        except Exception as e:
            logger.error(f"Error getting logs for {server_name}: {e}")
            return None
    
    async def restart_server(self, server_name: str) -> bool:
        """Restart a specific server"""
        if server_name not in self.server_configs:
            logger.error(f"❌ Unknown server: {server_name}")
            return False
        
        logger.info(f"🔄 Restarting {server_name}...")
        
        # Stop the server
        process = self.processes.get(server_name)
        if process:
            try:
                process.terminate()
                await asyncio.sleep(3)
                if process.poll() is None:
                    process.kill()
            except:
                pass
        
        # Start it again
        config = self.server_configs[server_name]
        return await self._start_server(server_name, config)
    
    async def __aenter__(self):
        """Async context manager entry"""
        await self.start_all_servers()
        return self
    
    async def __aexit__(self, exc_type, exc_val, exc_tb):
        """Async context manager exit"""
        await self.stop_all_servers()