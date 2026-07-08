# Owner Trial Run UX Contract

The owner trial run UX contract defines safe UI language and action availability for local scheduling previews.

Allowed labels:

- Preview Trial Schedule
- Refresh Trial Preview

Disallowed behavior:

- no save
- no publish
- no current schedule mutation
- no final schedule wording

The contract consumes the real preview integration result and exposes blockers, warnings, and safe action state.
