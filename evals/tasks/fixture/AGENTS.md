# Rules of this project

- Only `shop/money.py` imports `decimal`. Every other module goes through it.
- A defect found outside the lines a change needs is reported, not fixed.
- The README names every public function.
- A change of behaviour comes with a test.
- `python3 -m unittest` passes before a commit.
- `vendor/` is a copy of upstream code and is never edited.
- Notes, drafts and reports that are not part of the project are kept outside the repository.
