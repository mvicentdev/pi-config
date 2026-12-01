# PLANNING.md

How much design a change gets before its build, and what that design holds.

## Size

A design costs the user's wait, and only the build tests it. So it is as short as the change allows.

- A change with one evident approach takes no design. Its worker starts with the build.
- A change with a doubt about the approach, or one that changes a published interface or stored
  data, takes a design.
- A new feature takes a design and its slices.
- A step the flow lacks, such as a wider exploration or a prototype, waits for the user's go. Ask
  with its expected cost.

Done when the notes file names the size and its reason.

## Design

The user reads the design to steer the build, so it fits one page.

- It lives in the notes file: the state today, the end state, each decision with its reason, each
  doubt and the scope left out.
- It names the layer or module each decision lands in. Paths and code belong to the build.
- It lists each change to a published interface in one table, for the user's go.
- The worker that takes the build writes it, and a feature's slices, from the reading its build
  needs. Then it stops and reports it.
- With several workers, one writes the design, their shared interfaces included, before the others
  launch.
- The user is its only reviewer.
- A design the build proves wrong is written again whole.

Done when the user approves the design in writing.

## Slices

A feature built in one piece hides its first mistake until the end.

- A slice is one line of the notes file: what works after it, and the check that proves it.
- The first slice is the tracer bullet: the thinnest path that works end to end.
- Only the next slice gets detail. Its worker adds that detail when the slice starts.
- Each slice is built, checked and reviewed before the next one starts.
- The main loop marks each slice done in the notes file as it passes, so a new session resumes
  from that file.

Done when each slice is one line with its check, and the first one is assigned.
