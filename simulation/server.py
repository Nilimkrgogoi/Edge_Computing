"""Edge server: one SimPy resource with capacity 1 (a single FIFO execution slot)."""
import simpy


class EdgeServer:
    def __init__(self, env, index, mips):
        self.index = index
        self.mips = mips
        self.resource = simpy.Resource(env, capacity=1)
        self.busy_time = 0.0

    def processing_time(self, size_mi):
        return size_mi / self.mips
