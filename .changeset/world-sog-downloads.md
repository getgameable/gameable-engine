---
'@gameable/core': patch
'gameable': patch
---

Load large imported Sandbox worlds in parallel when the server supports consistent byte ranges. Files still use the asset cache and fall back to an ordinary download if any range cannot be verified.
