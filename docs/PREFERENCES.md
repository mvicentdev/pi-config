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

The user reads each page on his own, so it arrives checked and ready to reload.

- Preview content in one plain HTML file with its styles and scripts inside, never in an artifact or a host's visual.
- The code is short and minimal. A page of changing content is served locally and reloads when a source changes.
- The page keeps each choice of the user in local storage and restores it on reload.
- Check the page in a headless preview at desktop width and at 390 px, in both themes, with no sideways scroll. Then give its address.
- After a change, never open the browser. The user reloads the address.

### Structure

A reader follows a page faster when its shape follows the argument, whatever its style.

- The page title states the conclusion, or the open question on a proposal page. Sections go from the least to the most detail.
- Each section carries a plain title and one main diagram. Its text explains only what the diagram does not show.
- The content and each dialog stay centred at any width, with equal margins on both sides.
- Each concept is named by what it does, never by an internal name.

### Style

A reader spots a page made by default at a glance, so each visual choice serves the subject.

- The subject and the reader of each page set its style. No palette or layout carries over by default.
- An animation, gradient, border, shadow or blur shows a state or a hierarchy. Otherwise it stays out.
- Shading inside a drawing, and the animation of a scene, belong to the drawing and fall outside that limit.
- An article suits reading about code or a technical topic, and an explainer suits a product situation or a user story.
- An article reads like print: one column on a plain background.
- A dashboard or a report follows the article's plain surfaces. An interface mockup follows the colours and layout of the product it shows.
- A decision page gathers the settled product decisions of one subject. A proposal page holds one decision still open.
- A decision page or a proposal page keeps the article's plain surfaces.
- Each decision, settled or open, gets its own section and one animated scene.
- On a decision page, each decision states three to five short decision rules, and the page shows nothing still open.
- A proposal page carries «Propuesta abierta» above its title and its pending question in a dashed box.
- Once decided, a proposal moves into the decision page of its subject, created if missing. Its own page is then deleted.
- An explainer takes a character from its subject: two or three colours of its own and a large title.
- A shape from the subject marks each section of an explainer, never a label or a number.
- An explainer has depth. A tinted background, raised panels with a soft shadow and a strong accent mark what matters.
- A raised panel holds one main block, such as a diagram or a code sample, and never holds cards.
- Violet defaults, diagonal gradients, glow and glass blur stay out.
- The trendy alternative stays out too: cream paper, terracotta or sage.
- Spacing, rules and type sizes separate the content. A card holds one repeated item and never sits inside another.
- The main content takes the largest area. Secondary details stay compact.
- Literata sets headings and DM Sans sets text. Geist Mono sets labels, figures, code and literal values.
- A tool that produces a document, such as an invoice, is the exception. Lato sets its text and EB Garamond its title, on screen and in the PDF.
- Fonts load from Google Fonts with a system fallback, the only outside request a page makes.
- A code sample shows syntax highlighting as in a code editor, in both themes. Spans inside the page colour it, with no library.
- Icons come from one set with one stroke weight. They mark each control the user acts on, or clarify a state.
- Emojis stay out of headings and controls.
- A toggle switches between light and dark themes, starting from the system theme. Each text colour reaches a 4.5 to 1 contrast, and motion respects reduced motion.

### Visuals

A visual earns its place when the reader understands faster with it than with the text alone.

- Each visual is planned in one line before it is drawn: what it shows, what changes and its final state.
- A reader who looks only at the visuals of an explainer still learns every idea. Each idea takes one visual at most.
- A line shows a trend, sorted bars compare categories, a diagram shows relations and arrows show direction.
- Fewer than four values stay as figures in the text. More than fifteen categories go in a table.
- A chart holds six series at most, labels few values directly and states its conclusion in one sentence.
- Labels, strokes or shapes tell series and states apart, never colour alone.
- An estimate shows as a dashed line with its range, apart from the measured data. A dashed box marks only a pending question.
- A product situation or a user story gets a realistic, detailed drawing of its scene, people and screens.
- In an explainer, drawings share one vocabulary: one line weight, one light direction and shading that gives volume.
- A visual shows only the names, figures and states the facts hold. A missing fact becomes a generic shape.
- Each figure keeps its qualifier: who measured it, on what and under which conditions.
- Diagrams are inline SVG, so they never read as code. Each has a title, a description and its full data per mark.
- A diagram stays clean and animates smoothly when it scrolls into view.
- Each diagram opens enlarged in a dialog. Esc or a click outside closes it.
- An animation acts its idea out and holds its final state long enough to read. Reduced motion shows that state still.
- Each animation is checked at its start, middle and end, because a headless screenshot shows only its first instant.
- A control with only an icon carries a name. Keyboard focus stays visible.

### Content

The content picks the components, so the layout changes from page to page.

- A section heading is a short, plain noun phrase, with no label, number, subtitle or badge around it. The «Propuesta abierta» label of a proposal page is the one exception.
- The text teaches in a neutral register. A guide sets the context before its steps.
- Each component earns its place through the content it shows. Generic UI patterns stay out.
- The copy speaks of the reader's task, never of the tools, the stack or the instructions behind the page.
- Words are literal. Promotional verbs, slogans and «no es solo X, es Y» formulas stay out.
- A state is named as the reader sees it, never as the server or the database holds it.
- A control's label says what it does, and no sentence beside it repeats the label.
- A badge marks only an exceptional or changing state, such as an error. Only a running process pulses.
- Figures read as in speech: rounded, with words for units and ratios, and a dash for a missing value.
