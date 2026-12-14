"""EcoParallax: headless engine.

AI-assisted species identification, counting, ecological risk mapping and PV-layout
conflict analysis for solar development in Al Dhafra, Abu Dhabi.
"""
from .models import Layout, Observation
from .store import MonitorStore

__version__ = "1.0.0"
__all__ = ["MonitorStore", "Observation", "Layout"]
