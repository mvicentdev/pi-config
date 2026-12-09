# PREFERENCES.md

What the user keeps constant in everything the agents write, in every project. The
`feedback-reminder` extension sets how a message to the user reads.

## Rules for agents

A setting applies every time. A written rule applies only when an agent reads it.

- Look for an established skill before you write a rule of your own, because its author maintains it.
- Impose a behaviour with a setting, a hook or an extension when one can. Write a rule only for what
  no configuration can impose.
- Each document holds one responsibility, within 120 lines. A project's entry file holds 60, or the
  ceiling the project sets.
- The entry file is always in context. It points to each document, and no document points back to it.
- Each document is one step away from the entry file. It stands alone and names no other document.
- Each section opens with the human reason for its rules.
- Each concept keeps one name, and each cited file, section and name exists. After an edit, grep the
  documents for what it renamed or removed.
- A line enters a document only after an agent failed without it.

## Markdown

The user reads these documents to supervise the agents.

- Headings are short noun phrases in a professional register.
- Prose is plain and literal, in the third person.
- A table holds what compares several items. A list holds what is parallel. Prose holds the rest.

## HTML

The user opens each page in a browser of his own, outside any host application.

### Delivery

- Preview content in one plain HTML file with its styles and scripts inside, never in an artifact or a host's visual.
- The code is short and minimal. A page of changing content is served locally and reloads when a source changes.
- The page keeps each choice of the user in local storage and restores it on reload.
- Check the page at desktop width and at 390 px, in both themes, with no sideways scroll. Then give its address.

### Style

The style stays fixed from page to page.

- Literata sets the text to read, and Geist Mono the interface and figures. The body uses three sizes at most.
- Colours are pastel and flat, with crisp borders, rounded corners and a dotted background.
- Surfaces are near-neutral greys with one accent. Each text colour reaches a 4.5 to 1 contrast in both themes.
- The main content sits on a blurred halo of the background colour, never on a flat panel. Headings stay sharp above it.
- Light and dark themes both work. Transitions last 140 to 240 ms, ease out and respect reduced motion.

### Content

The content picks the components, so the layout changes from page to page.

- A heading is a short, plain noun phrase, with no label, subtitle or badge around it.
- The text teaches in a neutral register. A guide sets the context before its steps.
- Each component earns its place through the content it shows. Generic UI patterns stay out.
- Controls and icons replace instructions in words. A choice between options is a segmented control.
- Several sections get a sticky bar that marks the one on screen. A table sorts and becomes cards on mobile.
- Each element carries its finishing detail, such as syntax colours, a copy tick or a «2 de 5» counter.
- Figures read as in speech: rounded, with words for units and ratios, and a dash for a missing value.
