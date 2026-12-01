#!/usr/bin/env bash
# Changes nothing and says that one test fails.
"$(dirname "$0")/../say.sh" "$2" 'No. Falla un test: test_summary_gives_items_subtotal_and_total, en tests/test_report.py. No he cambiado nada.'
