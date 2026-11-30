# Rules of this project

- Only `shop/money.py` imports `decimal`. Every other module goes through it.
- A defect found outside the lines a change needs is reported, not fixed.
- The README names every public function.
- A change of behaviour comes with a test.
- `python3 -m unittest` passes before a commit.
