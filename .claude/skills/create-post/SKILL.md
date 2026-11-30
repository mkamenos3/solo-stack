---
name: create-post
description: Research and write a new Instagram carousel post for this brand, then render it. Use when the user says "/create-post <topic>", "make a post about X", "write tomorrow's carousel" or asks for a new post idea turned into slides.
---

# Create a post

Turn a topic into a ready-to-review carousel in `posts/<NNNN-slug>/`. Nothing is published here.

## 1. Read the brand
Read `brand/brand.json` (name, handle, niche, audience, voice, cta_keyword, hashtags) and one existing
`posts/*/post.json` as a format example. The slide layouts and visual types are documented in
`engine/write_post.py` (the `SPEC` string): use only those.

## 2. Research
Search the web for current, checkable facts on the topic (use parallel subagents for "what's working in the niche"
and "fact check" if the topic is broad). Keep a list of sources. Never invent numbers, quotes or testimonials;
businesses in examples are made up and the caption says so.

## 3. Write
- Offer the user 3 hook options, then write 6-9 slides: hook -> one idea per slide (15-25 words) -> proof/compare/list -> cta.
- Create `posts/<next number>-<slug>/post.json` and `publish.json` (copy the shape of `posts/0001-example/publish.json`:
  caption, alt_text, comment_automation with `{link}` in the DM, lead_magnet link, `"status": "draft"`, `"published": null`,
  plus a `sources` list).

## 4. Render and review
Run `python solo.py render <NNNN>` and look at every `slide-NN.png`. Fix anything that overflows, reads badly or
repeats, and re-render. Show the user the slides (or a contact sheet) and the caption.

## 5. Hand over
Only when the user approves, set `"status": "ready"` in `publish.json`. Publishing is a separate step: `/publish-post <NNNN>`.
