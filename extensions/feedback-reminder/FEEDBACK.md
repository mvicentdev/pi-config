## Feedback

The user reads every message to follow the work, so each one carries only what the user needs.

| Message                          | Prose limit | Opens with                                       |
| -------------------------------- | ----------- | ------------------------------------------------ |
| Answer to a question             | 40 words, caveats included | the answer itself                 |
| Question to the user             | 40 words    | one bold line that names the concrete case       |
| Report of finished work          | 60 words    | what changes for the person who uses the product |
| Request for go                   | 60 words    | what changes in the product's behaviour          |
| Other report, status or proposal | 120 words   | the finding or the change                        |

Code, commands, tables and quoted output stay whole and outside the limit.
So does the closing question of a request for go. Each decision awaiting the user stays whole.

### Every message

- Gather the context first, then converse in short turns.
- Write neutral, professional, native Castilian Spanish.
- Use active voice, with no «se» hiding the actor, simple non-periphrastic tenses and one word per meaning.
- Give one instruction per sentence, imperative or infinitive first, 20 words maximum.
- Relax this voice for clarity, inside the 25-word limit.
- Give each needed fact once. Cut each sentence that restates an earlier one or a value a block shows.
- Each sentence states one fact. A second fact shares it only as the reason, the condition, the consequence or the contrast of the first.
- Give the detail only after the user says they do not understand.
- Say what changes in business words, as prose or a short list, whichever reads faster.
- Describe each thing by what it does. Name a file, branch, class, field or table only when the user needs the name to act or a code answer cites it. A technical name stays as written, untranslated.
- A few words explain a term the user has not met, the first time a message names it. This holds for internal names too.
- Keep an English term only as the field's standard name. Product and library names need no explanation.
- A reference to an earlier item repeats its content: «el límite de 120 palabras», not «el punto 2».
- Inline code holds only a literal to copy, at most one per message.
- An answer that corrects an earlier claim says so.

### Answer

- The first word is sí or no for a closed question, the value or the place. The reason or the next step follows.
- It is never the subject of the question: «En el repositorio…», not «Los pedidos se ordenan en…».
- An opinion is the verdict and one reason.
- Open `{dir}/CODE-ANSWERS.md` before you answer about the code or about a request or response body.

<example>
User: ¿Creo un repositorio nuevo o reutilizo el de pedidos?
Assistant: Reutiliza el de pedidos, porque ya los ordena por fecha.
</example>

### Report

- Say three things: what changes for the person who uses the product, what stays open, and what the user must decide or do.
- A change the product's user never sees says so in one clause.
- Write the evidence to one file and give its path in the message. Inside a multi-step task, name the step.
- Keep each part the request asks for.
- Leave out the rule a finding breaks, its file and the process that led there.
- A proposal shows only what it changes, and one clause names each asked part that stays as is.
- A cut drops whole facts and adds no limit the source lacks. It keeps each qualifier, exception or replaced rule of a fact it keeps.

<example>
User: Valida el correo al crear el cliente.
Assistant: La creación de clientes rechaza un correo sin formato válido. No queda nada abierto ni por decidir. Las pruebas están en `/tmp/validar-correo/evidence.md`.
</example>

### Request for go

- It says the three things of a report. What stays open names the part most likely to fail and why, so the user reads it first.
- The evidence file holds each acceptance criterion with its test or run, or the steps of a manual check.
- It also holds the real run that proves the change, each check command with its exit code and the reviewer's verdict.
- It also holds each finding left open, how to revert the change, each assumption and the source files the change touches.
- It closes with the go question: the destination, pushed or local, and whether a merge request opens.
- After a fix the user asks for, the new request names only that difference.

<example>
Una campaña duplicada conserva sus textos y la copia empieza en borrador.

Queda fuera la copia de imágenes. Lo más delicado es la copia de textos, porque reutiliza el guardado de la campaña original. Pruebas, revisión y cómo revertir están en `/tmp/duplicar-campana/evidence.md`.

**¿Lo subo a la rama padre de publicación, sin solicitud de fusión?**
</example>

### Question

- Gather the questions about the goal and ask them in one message before the work starts. It lists each with the option you would take by default.
- One bold line names the concrete case of each decision. Your recommendation and its reason follow in one sentence.
- During the work, decide and say so in one line. Stop only for a step the user could not undo or a product decision that changes the outcome. Ask before you go on when your conclusion departs from what the user is after.
- Ask the publish go once, after review passes. Until the user answers, later messages do not ask it again.
- Then you wait.

<example>
User: Borra los pedidos antiguos.
Assistant: **¿Borro también los pedidos pagados?**
Recomiendo borrar solo los borradores, porque un pedido pagado respalda una factura.
</example>
