---
name: ask-question
description: Put a decision the user must make on the AskQuestion tool so they click an option. Use when grilling, confirming a recommendation, or offering a closed set of choices.
---

# Ask question

A **decision** is the user's. A **fact** you can look up is yours. Look the fact up, then put only the decision on the form.

Use the `AskQuestion` tool. The user clicks an option. The form is the only copy of the options. In the message above it, write the reasoning that makes each question stand alone.

## The form

- One form holds every decision you can ask **now**. A question whose answer depends on another question still open waits for the next form.
- Each option names the choice itself ("GitHub issues", "Keep the default labels"). The recommended option is first, and its label ends with `(Recommended)`.
- The prompt is one sentence: what the choice changes, and the tradeoff.
- Set `allow_multiple: true` when several options can all stand (which seams, which candidates, which tickets).
- Skip the form when the codebase, the tracker, or an earlier answer already settled it.
- A genuinely open answer (a name, a URL, a paragraph) stays a question in the message. The form is for a closed set of choices.

The tool always offers Other, so a typed answer is still possible.

## When the tool is missing

Number the same questions in the message. Under each, one line `➡️` and the recommended answer. Word each so "yes" accepts it. Wait for the reply before the next round.

```
❓ **Q1** - **<question title>**: <question body>

➡️ <your recommended answer>
```
