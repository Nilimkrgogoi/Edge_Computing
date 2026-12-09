import pytest

from simulation.scheduler import RoundRobinScheduler


def test_assigns_i_mod_n():
    s = RoundRobinScheduler(3)
    assert [s.next_server() for _ in range(7)] == [0, 1, 2, 0, 1, 2, 0]


def test_single_server_gets_everything():
    s = RoundRobinScheduler(1)
    assert {s.next_server() for _ in range(10)} == {0}


def test_more_servers_than_tasks_leaves_servers_unused():
    s = RoundRobinScheduler(10)
    assert [s.next_server() for _ in range(4)] == [0, 1, 2, 3]


def test_wraparound_after_full_cycle():
    s = RoundRobinScheduler(4)
    first = [s.next_server() for _ in range(4)]
    assert [s.next_server() for _ in range(4)] == first


@pytest.mark.parametrize("n", [0, -1])
def test_rejects_invalid_server_count(n):
    with pytest.raises(ValueError):
        RoundRobinScheduler(n)
