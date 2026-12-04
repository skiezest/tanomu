---
name: scop-knowledge
description: Keep Tanomu's knowledge base (knowledge/) current when Alex shares new ideas, answers an open question, or changes direction. Use whenever Alex describes how Tanomu should work.
---

# Keeping the Tanomu knowledge base current

## When Alex says something new about Tanomu

1. Append it **verbatim**, with the date, to `knowledge/source/brief.md`. Never edit earlier entries.
2. Update the matching concept doc's **Asked for** section, linking to the new quote.
3. If it answers something in `knowledge/open-questions.md`, remove the question there and the matching line in the concept doc.
4. If it contradicts a **Proposed** section, rewrite that section; don't leave both versions.
5. Bump `updated:` in the front matter of every file you touched.

## When you have a new idea

Add it to `knowledge/explore/ideas.md` with a one-line bet and a cheap test. Don't put it in a concept doc until Alex agrees.

## Format

- One subject per file, relative markdown links between files, front matter with `type`, `status`, `updated`.
- Plain sentences, short paragraphs, tables for structured facts.
- Every concept doc keeps the three sections: Asked for, Proposed, Open questions.
