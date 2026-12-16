---
'@gameable/assets': patch
---

Sanitize game addresses through one idempotent resolver. Preserve bundler URLs already under the game folder, support canonical game: paths, and reject unsafe addresses with GameAddressError.
