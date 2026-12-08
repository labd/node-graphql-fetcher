---
"@labdigital/graphql-fetcher": minor
---

Ship less to the browser.

- The persisted query hash uses Web Crypto instead of `@apollo/utils.createhash`, which pulled a SHA-256 polyfill and Node's `buffer` into browser bundles. The hash is the same. The dependency is dropped.
- graphql's `print` is loaded only when a document is an AST. A site that sends string documents (codegen `documentMode: "string"`) no longer ships it.
- Where Web Crypto is unavailable, which in a browser means any page outside a secure context (HTTPS or localhost), a request carries its query without a persisted query hash, and the client fetcher posts it instead of trying a persisted GET.
