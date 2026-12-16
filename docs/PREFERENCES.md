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

A reader spots a page made by default at a glance, so each visual choice serves the subject.

- The subject and the reader of each page set its style. No palette or layout carries over by default.
- An animation, gradient, border, shadow or blur shows a state or a hierarchy. Otherwise it stays out.
- Surfaces are flat neutrals with one solid accent. Violet defaults, diagonal gradients, glow and glass blur stay out.
- The trendy alternative stays out too: cream paper, mono labels, terracotta or sage.
- Spacing, rules and type sizes separate the content. A card holds one repeated item and never sits inside another.
- The main content takes the largest area. Secondary details stay compact.
- One text family sets each page, headings included. Literata sets text read top to bottom, such as a guide or a report.
- IBM Plex Sans sets dense technical content, such as tables, data and dashboards. DM Sans sets short pages and interface mockups.
- Geist Mono sets only code, commands and literal values. Fonts load from Google Fonts with a system fallback.
- Icons come from one set with one stroke weight, and each one adds meaning. Emojis stay out of headings and controls.
- Light and dark themes both work. Each text colour reaches a 4.5 to 1 contrast, and motion respects reduced motion.

### Content

The content picks the components, so the layout changes from page to page.

- A heading is a short, plain noun phrase, with no label, number, subtitle or badge around it.
- The text teaches in a neutral register. A guide sets the context before its steps.
- Each component earns its place through the content it shows. Generic UI patterns stay out.
- The copy speaks of the reader's task, never of the tools, the stack or the instructions behind the page.
- Words are literal. Promotional verbs, slogans and «no es solo X, es Y» formulas stay out.
- A state is named as the reader sees it, never as the server or the database holds it.
- A control's label says what it does, and no sentence beside it repeats the label.
- A badge marks only an exceptional or changing state, such as an error. Only a running process pulses.
- Figures read as in speech: rounded, with words for units and ratios, and a dash for a missing value.
