"""Runs a command and stops it when the program that started it ends.

Usage: guard.py command [arguments]. The starter keeps this program's standard
input open; when that closes, even after a crash, the command is stopped.
"""

import subprocess
import sys
import threading

child = subprocess.Popen(sys.argv[1:], stdin=subprocess.PIPE)


def wait_for_the_end():
    try:
        sys.stdin.buffer.read()
    except OSError:
        pass
    # SELAH's own server saves its place when its input closes.
    child.stdin.close()
    try:
        child.wait(5)
    except subprocess.TimeoutExpired:
        child.terminate()


threading.Thread(target=wait_for_the_end, daemon=True).start()
while True:
    try:
        sys.exit(child.wait())
    except KeyboardInterrupt:
        # Ctrl+C reaches the command as well; wait until it has ended.
        continue
