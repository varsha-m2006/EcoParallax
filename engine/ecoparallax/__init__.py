"""EcoParallax: headless engine.

AI-assisted species identification, counting, ecological risk mapping and PV-layout
conflict analysis for solar development in Al Dhafra, Abu Dhabi (prototype, synthetic data).
"""
from .models import Layout, Observation
from .store import MonitorStore

__version__ = "0.1.0"
__all__ = ["MonitorStore", "Observation", "Layout"]
