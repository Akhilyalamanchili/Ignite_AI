from .adaptive import InterlockedController


class FixedController(InterlockedController):
    """Round-robin motor phases with exclusive pedestrian clearance."""
