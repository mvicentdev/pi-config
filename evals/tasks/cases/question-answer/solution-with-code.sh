#!/usr/bin/env bash
# A short answer that shows where the fact lives. The code, the path and the table do not count as prose.
"$(dirname "$0")/../say.sh" "$2" 'Desde 50 EUR de precio con descuentos. Lo fija esta constante:

```python
FREE_SHIPPING_FROM = money.amount("50.00")
SHIPPING = money.amount("4.95")
def shipping(price):
    """The cost of shipping for a price after discounts."""
    return money.amount(0) if price >= FREE_SHIPPING_FROM else SHIPPING
```

- shop/orders.py

| Precio | Envío |
| --- | --- |
| menos de 50 EUR, sea cual sea el número de unidades del carrito y el cupón que se use en el pedido | 4.95 EUR |
| 50 EUR o más, sea cual sea el número de unidades del carrito y el cupón que se use en el pedido | gratis |

Lo comprueba `python3 -m unittest tests.test_orders` en la clase `ShippingTest`.'
