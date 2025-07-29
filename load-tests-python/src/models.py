"""
Data models for VR Load Testing Framework
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Union, Literal
from datetime import datetime
from enum import Enum
import uuid

class ClientType(Enum):
    PLAYER = "player"
    VIEWER = "viewer"

class Architecture(Enum):
    P2P = "p2p"
    CLIENT_SERVER = "clientserver"

class ConnectionStatus(Enum):
    CONNECTING = "connecting"
    CONNECTED = "connected"
    DISCONNECTED = "disconnected"
    FAILED = "failed"

@dataclass
class TestScenario:
    """Test scenario configuration"""
    name: str
    description: str
    client_count: int
    video_client_count: int
    duration: int  # milliseconds
    client_creation_delay: int  # milliseconds between client creations
    video_client_creation_delay: int  # milliseconds between video client creations
    metrics: List[str]

@dataclass
class ClientMetrics:
    """Performance metrics for a single client"""
    client_id: str
    timestamp: int
    latency: float  # milliseconds
    bandwidth: float  # Mbps
    frame_rate: float  # fps
    cpu_usage: float  # percentage
    memory_usage: float  # MB
    connection_status: ConnectionStatus
    architecture: Architecture
    client_type: ClientType
    
    def to_dict(self) -> Dict:
        """Convert to dictionary for serialization"""
        return {
            'client_id': self.client_id,
            'timestamp': self.timestamp,
            'latency': self.latency,
            'bandwidth': self.bandwidth,
            'frame_rate': self.frame_rate,
            'cpu_usage': self.cpu_usage,
            'memory_usage': self.memory_usage,
            'connection_status': self.connection_status.value,
            'architecture': self.architecture.value,
            'client_type': self.client_type.value
        }

@dataclass
class TestResult:
    """Results from a single test run"""
    scenario_name: str
    architecture: Architecture
    start_time: datetime
    end_time: Optional[datetime] = None
    success: bool = True
    error_message: Optional[str] = None
    metrics: List[ClientMetrics] = field(default_factory=list)
    summary_stats: Dict[str, float] = field(default_factory=dict)
    
    @property
    def duration_seconds(self) -> float:
        """Calculate test duration in seconds"""
        if self.end_time and self.start_time:
            return (self.end_time - self.start_time).total_seconds()
        return 0.0
    
    def add_metric(self, metric: ClientMetrics):
        """Add a client metric to the results"""
        self.metrics.append(metric)
    
    def calculate_summary_stats(self):
        """Calculate summary statistics from collected metrics"""
        if not self.metrics:
            return
        
        # Group metrics by type
        latencies = [m.latency for m in self.metrics]
        bandwidths = [m.bandwidth for m in self.metrics]
        frame_rates = [m.frame_rate for m in self.metrics]
        cpu_usages = [m.cpu_usage for m in self.metrics]
        memory_usages = [m.memory_usage for m in self.metrics]
        
        import statistics
        
        self.summary_stats = {
            'latency_mean': statistics.mean(latencies),
            'latency_stdev': statistics.stdev(latencies) if len(latencies) > 1 else 0,
            'bandwidth_mean': statistics.mean(bandwidths),
            'bandwidth_stdev': statistics.stdev(bandwidths) if len(bandwidths) > 1 else 0,
            'frame_rate_mean': statistics.mean(frame_rates),
            'frame_rate_stdev': statistics.stdev(frame_rates) if len(frame_rates) > 1 else 0,
            'cpu_mean': statistics.mean(cpu_usages),
            'cpu_stdev': statistics.stdev(cpu_usages) if len(cpu_usages) > 1 else 0,
            'memory_mean': statistics.mean(memory_usages),
            'memory_stdev': statistics.stdev(memory_usages) if len(memory_usages) > 1 else 0,
            'total_metrics': len(self.metrics),
            'unique_clients': len(set(m.client_id for m in self.metrics)),
            'connection_success_rate': len([m for m in self.metrics if m.connection_status == ConnectionStatus.CONNECTED]) / len(self.metrics) * 100
        }

@dataclass
class ComparisonResult:
    """Results comparing P2P vs Client-Server architectures"""
    scenario_name: str
    p2p_result: TestResult
    clientserver_result: TestResult
    comparison_stats: Dict[str, Dict[str, Union[float, str]]] = field(default_factory=dict)
    statistical_tests: Dict[str, Dict[str, float]] = field(default_factory=dict)
    
    def calculate_comparison(self):
        """Calculate comparative statistics and significance tests"""
        from scipy import stats
        import numpy as np
        
        # Extract metrics for comparison
        p2p_latencies = [m.latency for m in self.p2p_result.metrics]
        cs_latencies = [m.latency for m in self.clientserver_result.metrics]
        
        p2p_bandwidths = [m.bandwidth for m in self.p2p_result.metrics]
        cs_bandwidths = [m.bandwidth for m in self.clientserver_result.metrics]
        
        p2p_frame_rates = [m.frame_rate for m in self.p2p_result.metrics]
        cs_frame_rates = [m.frame_rate for m in self.clientserver_result.metrics]
        
        # Statistical tests
        latency_ttest = stats.ttest_ind(p2p_latencies, cs_latencies)
        bandwidth_ttest = stats.ttest_ind(p2p_bandwidths, cs_bandwidths)
        framerate_ttest = stats.ttest_ind(p2p_frame_rates, cs_frame_rates)
        
        # Effect sizes (Cohen's d)
        def cohens_d(x, y):
            nx, ny = len(x), len(y)
            if nx <= 1 or ny <= 1:
                return 0.0
            dof = nx + ny - 2
            pooled_std = np.sqrt(((nx-1)*np.std(x, ddof=1)**2 + (ny-1)*np.std(y, ddof=1)**2) / dof)
            return (np.mean(x) - np.mean(y)) / pooled_std if pooled_std > 0 else 0.0
        
        # Store statistical results
        self.statistical_tests = {
            'latency': {
                'p_value': latency_ttest.pvalue,
                'statistic': latency_ttest.statistic,
                'effect_size': cohens_d(p2p_latencies, cs_latencies)
            },
            'bandwidth': {
                'p_value': bandwidth_ttest.pvalue,
                'statistic': bandwidth_ttest.statistic,
                'effect_size': cohens_d(p2p_bandwidths, cs_bandwidths)
            },
            'frame_rate': {
                'p_value': framerate_ttest.pvalue,
                'statistic': framerate_ttest.statistic,
                'effect_size': cohens_d(p2p_frame_rates, cs_frame_rates)
            }
        }
        
        # Comparison stats
        self.comparison_stats = {
            'latency': {
                'p2p_mean': np.mean(p2p_latencies),
                'clientserver_mean': np.mean(cs_latencies),
                'winner': 'p2p' if np.mean(p2p_latencies) < np.mean(cs_latencies) else 'clientserver',
                'improvement_percent': abs(np.mean(p2p_latencies) - np.mean(cs_latencies)) / max(np.mean(p2p_latencies), np.mean(cs_latencies)) * 100
            },
            'bandwidth': {
                'p2p_mean': np.mean(p2p_bandwidths),
                'clientserver_mean': np.mean(cs_bandwidths),
                'winner': 'p2p' if np.mean(p2p_bandwidths) > np.mean(cs_bandwidths) else 'clientserver',
                'improvement_percent': abs(np.mean(p2p_bandwidths) - np.mean(cs_bandwidths)) / min(np.mean(p2p_bandwidths), np.mean(cs_bandwidths)) * 100
            },
            'frame_rate': {
                'p2p_mean': np.mean(p2p_frame_rates),
                'clientserver_mean': np.mean(cs_frame_rates),
                'winner': 'p2p' if np.mean(p2p_frame_rates) > np.mean(cs_frame_rates) else 'clientserver',
                'improvement_percent': abs(np.mean(p2p_frame_rates) - np.mean(cs_frame_rates)) / min(np.mean(p2p_frame_rates), np.mean(cs_frame_rates)) * 100
            }
        }

@dataclass
class BrowserConfig:
    """Configuration for browser launch"""
    headless: bool = True
    window_width: int = 1280
    window_height: int = 720
    timeout: int = 60000  # milliseconds
    viewport_width: int = 1280
    viewport_height: int = 720
    user_agent: Optional[str] = None
    extra_args: List[str] = field(default_factory=list)
    
    def get_launch_options(self) -> Dict:
        """Get Playwright launch options"""
        # Force hardware acceleration - aggressive approach
        args = [
            '--no-sandbox',
            '--disable-web-security',
            '--allow-running-insecure-content',
            '--ignore-gpu-blacklist',
            '--ignore-gpu-blocklist', 
            '--disable-gpu-sandbox',
            '--disable-software-rasterizer',
            '--enable-gpu',
            '--enable-webgl',
            '--enable-webgl2',
            '--use-angle=gl',  # Force ANGLE to use OpenGL
            '--use-gl=angle',  # Use ANGLE as GL implementation
            '--enable-accelerated-2d-canvas',
            '--enable-gpu-rasterization',
            '--force-gpu-rasterization',
            '--disable-features=VizDisplayCompositor',
            '--max-old-space-size=4096',  # Increase V8 heap size to 4GB
            '--memory-pressure-off',  # Disable memory pressure notifications
            '--max_old_space_size=4096',  # Alternative syntax
            f'--window-size={self.window_width},{self.window_height}'
        ] + self.extra_args
        
        options = {
            'headless': self.headless,
            'args': args,
            'ignore_default_args': ['--enable-automation']
        }
        
        return options