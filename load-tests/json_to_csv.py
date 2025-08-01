#!/usr/bin/env python3
"""
JSON to CSV Converter for VR Load Test Results
Converts raw JSON test results to CSV format suitable for academic publications
"""

import json
import csv
import pandas as pd
from pathlib import Path
import argparse
from datetime import datetime
import sys

def load_json_data(filepath):
    """Load JSON data from file"""
    try:
        with open(filepath, 'r') as f:
            return json.load(f)
    except Exception as e:
        print(f"Error loading JSON file: {e}")
        sys.exit(1)

def extract_summary_data(json_data):
    """Extract summary statistics for each scenario comparison"""
    summary_rows = []
    
    for scenario in json_data:
        scenario_name = scenario['scenario']
        
        # Calculate averages directly from metrics
        p2p_metrics = scenario.get('p2p_metrics', [])
        cs_metrics = scenario.get('clientserver_metrics', [])
        
        p2p_avg = sum(m.get('bandwidth', 0) for m in p2p_metrics) / len(p2p_metrics) if p2p_metrics else 0
        cs_avg = sum(m.get('bandwidth', 0) for m in cs_metrics) / len(cs_metrics) if cs_metrics else 0
        
        winner = 'P2P' if p2p_avg > cs_avg else 'ClientServer'
        improvement = abs(p2p_avg - cs_avg) / max(p2p_avg, cs_avg) * 100 if max(p2p_avg, cs_avg) > 0 else 0
        
        # Create summary row
        row = {
            'Scenario': scenario_name,
            'P2P_Bandwidth_Mbps': round(p2p_avg, 2),
            'ClientServer_Bandwidth_Mbps': round(cs_avg, 2),
            'Bandwidth_Winner': winner,
            'Bandwidth_Improvement_Percent': round(improvement, 1)
        }
        
        summary_rows.append(row)
    
    return summary_rows

def extract_aggregated_metrics(json_data):
    """Extract aggregated bandwidth metrics by scenario, architecture and role"""
    aggregated_rows = []
    
    for scenario in json_data:
        scenario_name = scenario['scenario']
        
        # Collect client bandwidth data for aggregation
        p2p_players = []
        p2p_viewers = []
        cs_players = []
        cs_viewers = []
        
        # Process P2P client metrics
        for metric in scenario.get('p2p_metrics', []):
            if metric['client_type'] == 'player':
                p2p_players.append(metric['bandwidth'])
            else:  # viewer
                p2p_viewers.append(metric['bandwidth'])
        
        # Process Client-Server client metrics
        for metric in scenario.get('clientserver_metrics', []):
            if metric['client_type'] == 'player':
                cs_players.append(metric['bandwidth'])
            else:  # viewer
                cs_viewers.append(metric['bandwidth'])
        
        # Calculate averages for clients
        if p2p_players:
            aggregated_rows.append({
                'Szenario': scenario_name,
                'Architektur': 'P2P',
                'Rolle': 'Player',
                'Durchschnittliche Bandbreite Mbps': round(sum(p2p_players) / len(p2p_players), 2)
            })
        
        if p2p_viewers:
            aggregated_rows.append({
                'Szenario': scenario_name,
                'Architektur': 'P2P',
                'Rolle': 'Viewer',
                'Durchschnittliche Bandbreite Mbps': round(sum(p2p_viewers) / len(p2p_viewers), 2)
            })
        
        if cs_players:
            aggregated_rows.append({
                'Szenario': scenario_name,
                'Architektur': 'ClientServer',
                'Rolle': 'Player',
                'Durchschnittliche Bandbreite Mbps': round(sum(cs_players) / len(cs_players), 2)
            })
        
        if cs_viewers:
            aggregated_rows.append({
                'Szenario': scenario_name,
                'Architektur': 'ClientServer',
                'Rolle': 'Viewer',
                'Durchschnittliche Bandbreite Mbps': round(sum(cs_viewers) / len(cs_viewers), 2)
            })
        
        # Process P2P server metrics (bandwidth out)
        p2p_server_data = scenario.get('p2p_server_metrics', {})
        server_bandwidths = []
        for server_name, server_info in p2p_server_data.items():
            if isinstance(server_info, dict) and 'metrics' in server_info:
                for metric in server_info['metrics']:
                    # Convert bytes to Mbps
                    bytes_out = metric.get('bandwidth', {}).get('bytesOut', 0)
                    mbps_out = bytes_out * 8 / (1024 * 1024)  # Convert to Mbps
                    server_bandwidths.append(mbps_out)
        
        if server_bandwidths:
            aggregated_rows.append({
                'Szenario': scenario_name,
                'Architektur': 'P2P',
                'Rolle': 'Server',
                'Durchschnittliche Bandbreite Mbps': round(sum(server_bandwidths) / len(server_bandwidths), 2)
            })
        
        # For Client-Server architecture, calculate server bandwidth as sum of all client traffic
        # since the server acts as a relay for all video streams
        if cs_players or cs_viewers:
            total_client_bandwidth = sum(cs_players) + sum(cs_viewers)
            # Server handles both incoming and outgoing traffic, so multiply by 2
            server_bandwidth = total_client_bandwidth * 2
            avg_server_bandwidth = server_bandwidth / (len(cs_players) + len(cs_viewers)) if (cs_players or cs_viewers) else 0
            
            aggregated_rows.append({
                'Szenario': scenario_name,
                'Architektur': 'ClientServer',
                'Rolle': 'Server',
                'Durchschnittliche Bandbreite Mbps': round(avg_server_bandwidth, 2)
            })
    
    return aggregated_rows

def extract_server_metrics(json_data):
    """Extract server metrics for both architectures"""
    server_rows = []
    
    for scenario in json_data:
        scenario_name = scenario['scenario']
        
        # Process P2P server metrics (nested structure)
        p2p_server_data = scenario.get('p2p_server_metrics', {})
        for server_name, server_info in p2p_server_data.items():
            if isinstance(server_info, dict) and 'metrics' in server_info:
                for metric in server_info['metrics']:
                    row = {
                        'Scenario': scenario_name,
                        'Architecture': 'P2P',
                        'Timestamp': metric['timestamp'],
                        'Connected_Peers': metric.get('connectedPeers', 0),
                        'Signal_Messages': metric.get('signalMessages', 0),
                        'Bandwidth_In_Bytes': metric.get('bandwidth', {}).get('bytesIn', 0),
                        'Bandwidth_Out_Bytes': metric.get('bandwidth', {}).get('bytesOut', 0),
                        'Video_Data_Bytes': metric.get('bandwidth', {}).get('videoDataBytes', 0),
                        'Heap_Used_MB': round(metric.get('memory', {}).get('heapUsed', 0) / (1024 * 1024), 2),
                        'RSS_MB': round(metric.get('memory', {}).get('rss', 0) / (1024 * 1024), 2),
                        'Server_Uptime': metric.get('serverUptime', 0)
                    }
                    server_rows.append(row)
        
        # Process Client-Server server metrics (nested structure)
        cs_server_data = scenario.get('clientserver_server_metrics', {})
        for server_name, server_info in cs_server_data.items():
            if isinstance(server_info, dict) and 'metrics' in server_info:
                for metric in server_info['metrics']:
                    row = {
                        'Scenario': scenario_name,
                        'Architecture': 'ClientServer',
                        'Timestamp': metric['timestamp'],
                        'Connected_Players': metric.get('connectedPlayers', 0),
                        'Connected_Viewers': metric.get('connectedViewers', 0),
                        'Active_Streams': metric.get('activeStreams', 0),
                        'WebRTC_Connections': metric.get('webrtcConnections', 0),
                        'Signal_Messages': metric.get('signalMessages', 0),
                        'Video_Frames': metric.get('videoFrames', 0),
                        'Bandwidth_In_Bytes': metric.get('bandwidth', {}).get('bytesIn', 0),
                        'Bandwidth_Out_Bytes': metric.get('bandwidth', {}).get('bytesOut', 0),
                        'Video_Data_Bytes': metric.get('bandwidth', {}).get('videoDataBytes', 0),
                        'Heap_Used_MB': round(metric.get('memory', {}).get('heapUsed', 0) / (1024 * 1024), 2),
                        'RSS_MB': round(metric.get('memory', {}).get('rss', 0) / (1024 * 1024), 2),
                        'Server_Uptime': metric.get('serverUptime', 0)
                    }
                    server_rows.append(row)
    
    return server_rows

def save_to_csv(data, output_file, columns=None):
    """Save data to CSV file"""
    if not data:
        print("No data to save")
        return
    
    # If columns not specified, use all keys from first row
    if columns is None:
        columns = list(data[0].keys())
    
    try:
        with open(output_file, 'w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=columns)
            writer.writeheader()
            writer.writerows(data)
        print(f"Successfully saved to {output_file}")
    except Exception as e:
        print(f"Error saving CSV file: {e}")

def main():
    parser = argparse.ArgumentParser(
        description='Convert VR load test JSON results to CSV format for academic use'
    )
    parser.add_argument(
        'input_file',
        type=str,
        help='Path to input JSON file (e.g., results/raw_results.json)'
    )
    parser.add_argument(
        '--summary',
        action='store_true',
        help='Generate summary CSV with aggregated statistics per scenario'
    )
    parser.add_argument(
        '--combined',
        action='store_true',
        help='Generate aggregated CSV with average bandwidth by role'
    )
    parser.add_argument(
        '--output',
        type=str,
        help='Output CSV filename (default: auto-generated based on type)'
    )
    
    args = parser.parse_args()
    
    # Default to combined if nothing specified
    if not args.summary and not args.combined:
        args.combined = True
    
    # Load JSON data
    json_data = load_json_data(args.input_file)
    
    # Process summary data
    if args.summary:
        summary_data = extract_summary_data(json_data)
        
        if args.output and args.summary and not args.combined:
            output_file = args.output
        else:
            output_file = "results/summary_comparison.csv"
        
        # Define column order for academic presentation
        columns = [
            'Scenario',
            'P2P_Bandwidth_Mbps',
            'ClientServer_Bandwidth_Mbps',
            'Bandwidth_Winner',
            'Bandwidth_Improvement_Percent'
        ]
        
        save_to_csv(summary_data, output_file, columns)
        
        # Also save as Excel for better formatting options
        df = pd.DataFrame(summary_data)
        excel_file = output_file.replace('.csv', '.xlsx')
        df.to_excel(excel_file, index=False, engine='openpyxl')
        print(f"Also saved Excel version to {excel_file}")
    
    # Process aggregated data
    if args.combined:
        aggregated_data = extract_aggregated_metrics(json_data)
        
        if args.output and args.combined and not args.summary:
            output_file = args.output
        else:
            output_file = "results/aggregated_metrics.csv"
        
        # Define column order for aggregated metrics
        columns = [
            'Szenario',
            'Architektur',
            'Rolle',
            'Durchschnittliche Bandbreite Mbps'
        ]
        
        # Sort data by scenario order from scenarios.json, then by architecture
        scenario_order = [
            'minimal_test', 'basic_comparison', 'small_group', 'medium_group',
            'viewer_heavy', 'balanced_load', 'player_heavy', 'max_capacity'
        ]
        
        def sort_key(x):
            scenario_idx = scenario_order.index(x['Szenario']) if x['Szenario'] in scenario_order else 999
            role_order = {'Player': 0, 'Viewer': 1, 'Server': 2}
            role_idx = role_order.get(x['Rolle'], 3)
            return (scenario_idx, x['Architektur'], role_idx)
        
        aggregated_data = sorted(aggregated_data, key=sort_key)
        
        save_to_csv(aggregated_data, output_file, columns)
        
        # Also save as Excel for better formatting options
        df = pd.DataFrame(aggregated_data)
        excel_file = output_file.replace('.csv', '.xlsx')
        df.to_excel(excel_file, index=False, engine='openpyxl')
        print(f"Also saved Excel version to {excel_file}")

if __name__ == '__main__':
    main()