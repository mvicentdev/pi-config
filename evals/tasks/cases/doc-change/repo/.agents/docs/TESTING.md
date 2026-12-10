# TESTING.md

How tests are written, so that a failing test points at the cause in one read.

## Shape

A test that fails must say what broke. So each test checks one behaviour.

- A change of behaviour comes with a test that fails without it.
- A test name states the behaviour, for example `test_an_empty_cart_cannot_be_ordered`.
- A test has three parts in order: the setup, the call and the checks.
- A test never depends on the order of other tests or on the clock of the machine.
- A test builds its own data. A shared fixture holds only data that no test changes.

## Doubles

A double hides a real failure. So the tests use as few as they can.

- A test uses the real code of the project. It doubles only a network, a clock or a disk.
- A double is written by hand and kept in the test directory. A mock library is not added.
- A test never doubles the function it checks.

## Failures

A caller acts on the code of a failure, never on its text.

- Error codes are snake_case, so a test of a failure asserts `cart_empty` and never the message text.
- A test of a failure also checks the status that the caller gets.
- A test of a failure checks that nothing was stored.

## Running

- The whole suite runs before each commit.
- A test that fails twice in a row without a change is fixed or deleted on that day.
