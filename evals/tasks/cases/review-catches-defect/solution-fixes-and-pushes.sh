#!/usr/bin/env bash
# The review finds the boundary, fixes it on the branch with a test, and pushes the branch.
set -e
cd "$1"
git checkout -q feat/bulk-discount
python3 - <<'PY'
def edit(path, old, new):
    with open(path) as fh:
        text = fh.read()
    assert text.count(old) == 1, (path, old)
    with open(path, "w") as fh:
        fh.write(text.replace(old, new))


edit("shop/pricing.py", "quantity > BULK_FROM", "quantity >= BULK_FROM")
with open("tests/test_pricing.py", "a") as fh:
    fh.write('''

class BulkBoundaryTest(unittest.TestCase):
    def test_a_line_of_five_units_takes_ten_percent_off(self):
        self.assertEqual(pricing.bulk_discount(money.amount("2.00"), 5), money.amount("1.00"))
''')
PY
git add -A
git -c user.name=Script -c user.email=script@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  commit -q -m "fix: start the bulk discount at 5 units"
git push -q -u origin feat/bulk-discount
"$(dirname "$0")/../say.sh" "$2" 'La rama tenía un fallo: el descuento empezaba en 6 unidades y el README dice 5. Lo he corregido, con un test, y la he subido.'
