# Techniques: what worked and what didn't

Read this before you change a look or chase performance. Add a row when an attempt is kept, reverted or abandoned, in the same commit.

- Judge: "critic" is a critic subagent that saw only renders. "Lead" means the main session judged by eye, which is weaker evidence. A tool name (`bench`) means a measurement.
- Status: held, replaced (by a later row), reverted, open, diagnostic, or failed.

| Technique | Pose | Commit | Judge | Status | Result |
| --- | --- | --- | --- | --- | --- |
