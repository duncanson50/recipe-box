# Monthly "New to try" picks

`picks.json` is filled in by the monthly recipe-picks task. Each time the app
opens, it adds any pick it hasn't seen before to the recipe box, where it shows
on the "New to try" shelf. Kept, skipped and deleted picks are never re-added.

Format: an object keyed by a stable id (`mc-<slug>` for Meat Church,
`hgh-<slug>` for Hey Grill Hey, `tr-<slug>` for Traeger,
`fn-<slug>` for Food Network), each value a recipe:

```json
{
  "hgh-cranberry-bbq-sauce": {
    "title": "Cranberry BBQ Sauce",
    "from": "Hey Grill Hey",
    "source": "https://heygrillhey.com/cranberry-bbq-sauce/",
    "photo": "https://…/image.jpg",
    "minutes": 30, "serves": 8,
    "tags": ["sauce", "bbq"],
    "ingredients": ["…"], "steps": ["…"],
    "notes": "From Hey Grill Hey. Steps are condensed, so check the source for details.",
    "why": "One line on why it fits what you cook.",
    "created": 1798761600000,
    "color": 3
  }
}
```

Keep old entries in the file (they cost nothing and stop re-adds on new devices).
Optional fields: `part` + `kinds` for sauces/rubs, `fried`, `bake`, `bakeTip`.
