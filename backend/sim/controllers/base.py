from abc import ABC, abstractmethod

class SignalController(ABC):
    @abstractmethod
    def decide(self, tick: int, state: dict, config: dict) -> dict[str,str]:
        """Return one compiled link-index signal string per controlled junction."""
