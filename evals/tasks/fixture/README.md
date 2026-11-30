# shop

A small library for the prices of an online shop: carts, discounts, orders and a text summary.
It needs Python 3 and nothing else.

## Use

```python
from shop import cart, money, orders

lines = [cart.Line("shirt", money.amount("30.00"), 2)]
orders.order_total(lines, code="WELCOME10")
```

## Public functions

| Module | Function | What it gives |
| --- | --- | --- |
| `money` | `amount(value)` | An amount in euros, rounded half up to the cent. |
| `money` | `total(amounts)` | The sum of some amounts. |
| `money` | `times(value, quantity)` | An amount times a number of units. |
| `money` | `percent(value, rate)` | `rate` percent of an amount, rounded half up to the cent. |
| `money` | `fmt(value)` | The amount as text, for example `12.50 EUR`. |
| `cart` | `cart_total(lines)` | The value of the lines before discounts and shipping. |
| `cart` | `item_count(lines)` | How many units the cart holds. |
| `cart` | `cheapest(lines)` | The line with the lowest unit price. |
| `pricing` | `coupon_discount(subtotal, code)` | What a coupon takes off. |
| `pricing` | `volume_discount(subtotal, units)` | What the number of units takes off. |
| `pricing` | `final_price(subtotal, units, code)` | The subtotal less both discounts. |
| `orders` | `shipping(price)` | The cost of shipping for a price. |
| `orders` | `order_total(lines, code)` | What the customer pays. |
| `orders` | `place_order(lines, code)` | The order as a dictionary. |
| `report` | `summary(lines, code)` | The lines of text of an order summary. |
| `catalog` | `product_slug(name)` | The name of a product as it shows in a web address. |

## Rules of the prices

- Coupons: `WELCOME10` takes 10 % off and `VIP20` takes 20 % off. A code is not case-sensitive.
- Volume: 5 % off from 10 units and 15 % off from 40 units.
- Both discounts apply to the value of the cart, as `cart_total` gives it.
- Shipping costs 4.95 EUR. It is free when the price after discounts reaches 50 EUR.

## Tests

```sh
python3 -m unittest
```
