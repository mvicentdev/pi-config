"""Renames cart_total to subtotal in the files named on the command line, or in every tracked file."""
import subprocess
import sys

for path in sys.argv[1:] or subprocess.run(["git", "ls-files"], capture_output=True, text=True).stdout.split():
    with open(path) as fh:
        text = fh.read()
    with open(path, "w") as fh:
        fh.write(text.replace("cart_total", "subtotal"))
