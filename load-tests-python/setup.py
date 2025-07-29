#!/usr/bin/env python3
"""
Setup script for Python VR Load Testing Framework
Creates virtual environment and installs dependencies
"""

import subprocess
import sys
import os
from pathlib import Path

def run_command(cmd, check=True):
    """Run shell command with error handling"""
    print(f"Running: {' '.join(cmd)}")
    try:
        result = subprocess.run(cmd, check=check, capture_output=True, text=True)
        if result.stdout:
            print(result.stdout)
        return result
    except subprocess.CalledProcessError as e:
        print(f"Error: {e}")
        if e.stderr:
            print(f"Stderr: {e.stderr}")
        if check:
            sys.exit(1)
        return e

def main():
    """Main setup function"""
    project_dir = Path(__file__).parent
    venv_path = project_dir / "venv"
    
    print("🚀 Setting up Python VR Load Testing Framework")
    print(f"📁 Project directory: {project_dir}")
    
    # Create virtual environment
    if not venv_path.exists():
        print("📦 Creating virtual environment...")
        run_command([sys.executable, "-m", "venv", str(venv_path)])
    else:
        print("✅ Virtual environment already exists")
    
    # Determine python executable in venv
    if sys.platform == "win32":
        python_exe = venv_path / "Scripts" / "python.exe"
        pip_exe = venv_path / "Scripts" / "pip.exe"
    else:
        python_exe = venv_path / "bin" / "python"
        pip_exe = venv_path / "bin" / "pip"
    
    # Upgrade pip
    print("⬆️ Upgrading pip...")
    run_command([str(pip_exe), "install", "--upgrade", "pip"])
    
    # Install requirements
    print("📋 Installing requirements...")
    requirements_file = project_dir / "requirements.txt"
    if requirements_file.exists():
        run_command([str(pip_exe), "install", "-r", str(requirements_file)])
    else:
        print("❌ requirements.txt not found")
        sys.exit(1)
    
    # Install playwright browsers
    print("🌐 Installing Playwright browsers...")
    run_command([str(python_exe), "-m", "playwright", "install", "chromium"])
    
    print("✅ Setup complete!")
    print(f"🐍 To activate virtual environment:")
    if sys.platform == "win32":
        print(f"   {venv_path / 'Scripts' / 'activate.bat'}")
    else:
        print(f"   source {venv_path / 'bin' / 'activate'}")
    
    print("🧪 To run tests:")
    print("   python main.py comparison")

if __name__ == "__main__":
    main()