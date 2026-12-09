# @labdigital/graphql-fetcher

## 3.3.0

### Minor Changes

- 20540f7: Ship less to the browser.
  
  - The persisted query hash uses Web Crypto instead of `@apollo/utils.createhash`, which pulled a SHA-256 polyfill and Node's `buffer` into browser bundles. The hash is the same. The dependency is dropped.
  - graphql's `print` is loaded only when a document is an AST. A site that sends string documents (codegen `documentMode: "string"`) no longer ships it.
  - Where Web Crypto is unavailable, which in a browser means any page outside a secure context (HTTPS or localhost), a request carries its query without a persisted query hash, and the client fetcher posts it instead of trying a persisted GET.

## 3.2.0

### Minor Changes

- c2918c9: Publish as ESM-only. The CommonJS builds (`dist/*.cjs`) are removed; the `.`, `./server` and `./react` entry points now ship `dist/<entry>.js` + `dist/<entry>.d.ts` with `types` and `default` conditions. This also fixes the type resolution for `require`, which previously used the ESM declarations. CommonJS consumers on Node.js >= 22.12 can still `require()` the package.
- 4e62e93: Require Node.js >= 22 (Node 20 is EOL) and update development dependencies to resolve security advisories (vitest 4.1.12, @changesets/cli 3, knip 6.41, vite 8.3, postcss 8.5.30).

## 3.1.0

### Minor Changes

- 064894c: Make Automatic Persisted Queries (APQ) opt-in on the server fetcher
  (`initServerFetcher` / `initStrictServerFetcher`) via a new `apq` option,
  defaulting to `false` — matching the client fetcher.

  When APQ is off (the default), operations without a `documentId` are sent as a
  full-query POST directly, skipping the APQ GET round-trip and the
  `PersistedQueryNotFound` fallback. Operations that resolve to a `documentId`
  (persisted/trusted documents) are always sent as a cacheable GET, regardless of
  this flag.

  This makes the server fetcher work against gateways that do not implement APQ
  (e.g. local development without a persisted-document store).

  Based on the opt-in design from #47 by @pvaneveld.

## 3.0.1

### Patch Changes

- baf8af0: Add the GraphQL `query` string to the error-hook context (`RequestContext`), so `onGraphQLErrors` and `onRequestError` callbacks can log the actual query for diagnostics — not just the `operationName` / `documentId`. Purely additive; existing callbacks are unaffected.

## 3.0.0

### Major Changes

- 153146a: Move the React provider/hook exports to a dedicated `./react` entry so the package root is framework-neutral.

  The root entry previously re-exported the React providers, which call `createContext` at module load. Because the bundle is not code-split, importing **anything** from the root (even the plain `GraphQLFetcherError` class or a type) evaluated `createContext` — which crashes in React Server Components (`createContext is not a function`). The root entry is now React-free and safe to import in RSC / server code; the providers live in `./react` (marked `"use client"`).

  **Breaking change — migrate provider/hook imports:**

  ```diff
  - import { ClientGqlFetcherProvider, useClientGqlFetcher } from "@labdigital/graphql-fetcher";
  + import { ClientGqlFetcherProvider, useClientGqlFetcher } from "@labdigital/graphql-fetcher/react";
  ```

  This also applies to `StrictClientGqlFetcherProvider` and `useStrictClientGqlFetcher`. All other exports — `initClientFetcher`, `initStrictClientFetcher`, `GraphQLFetcherError`, and every type (`GqlResponse`, `GraphQLError`, `OnGraphQLErrors`, `OnRequestError`, `RetryOptions`, …) — remain on the package root. The `./server` entry is unchanged.

## 2.4.0

### Minor Changes

- a3a7b68: Add `onGraphQLErrors` and `onRequestError` hooks so consumers can observe and act on failures the fetcher previously swallowed — both on the client and server fetchers. The library takes no action of its own; each hook decides whether to log, ignore, or `throw` to escalate, and both are awaited so a throwing callback rejects the fetch call. They are orthogonal to `retry` (which controls whether to try again) and fire terminally, after retries are exhausted.

  - **`onGraphQLErrors`** — fires when a `2xx` response carries GraphQL errors (e.g. a partial-data response where one field errored), which were previously returned in `errors` and easily ignored.
    `(errors: GraphQLError[], context: { operationName, documentId?, variables, response, httpResponse }) => void | Promise<void>`. The context includes the parsed `response` (so the callback can inspect partial `data` alongside the errors) and the raw `httpResponse` (status/headers, e.g. a gateway request id). The internal `PersistedQueryNotFound` signal is filtered out of `errors`.
  - **`onRequestError`** — fires when a request fails with a thrown error: a non-2xx response (a `GraphQLFetcherError` carrying `.status`/`.body`/`.response`), or a network/timeout error (which previously logged nothing at all).
    `(error: unknown, context: { operationName, documentId?, variables }) => void | Promise<void>`. Not triggered when `onGraphQLErrors` itself throws (that is a GraphQL-error escalation, not a request failure).
  - Exports `OnGraphQLErrors`, `OnRequestError`, `GraphQLErrorContext`, and `RequestContext` types.
  - The `GraphQLError` type now includes optional `path` and `locations`.
  - The `logger` is now transport-only: it no longer logs GraphQL errors on a 2xx (that is `onGraphQLErrors`' job). It still logs failed requests, persisted-query fallbacks, and retries.

## 2.3.0

### Minor Changes

- b09752b: Add a retry seam, a typed error, and an optional logger to surface failures the fetcher previously swallowed.

  - **`retry` option** on the client fetcher: `{ max?, shouldRetry(ctx), onRetry?(ctx) }`. `shouldRetry` receives both the thrown `error` (HTTP-level, e.g. a 401) and the parsed `result` (GraphQL-level, e.g. an auth error code on a 2xx), so an access-token refresh-and-retry can be expressed without wrapping the fetcher.
  - **`GraphQLFetcherError`** (exported): thrown on a non-2xx response, carrying `status`, `statusText`, `response`, and the parsed `body`. Previously a non-2xx threw a generic error with only a message string (stripped to `"Invariant failed"` in production builds) and discarded the body.

    Behavioral note: non-2xx responses still throw, and the new error extends `Error`, so `catch`/`instanceof Error`/`.message` consumers are unaffected. Two narrow exceptions: code asserting on the exact error message string (the server message changed from `"… errored: …"` to `"… not ok: …"`), or using strict `error.constructor === Error` equality.

  - **`logger` option** (`Logger` type, exported) on both the client and server fetchers: logs failed requests, persisted-query fallbacks, GraphQL errors returned on a 2xx, and retries — conditions that were otherwise silently swallowed.

## 2.2.3

### Patch Changes

- 7e84e2a: Fix memory leak because of unclosed spans

## 2.2.2

### Patch Changes

- 29fb19d: Fix query serialization producing `[object Object]` instead of the actual query string

## 2.2.1

### Patch Changes

- 931a46b: Resolve ESM import issue

## 2.2.0

### Minor Changes

- 1bf53a8: Update dependencies

## 2.1.0

### Minor Changes

- 612b90d: Added strict server and client fetchers that use the graphql errors array and magic getters to determine if fields failed to fetch

### Patch Changes

- d7d5337: Updated dependencies

## 2.0.0

### Minor Changes

- 9de0947: Support GraphQL trusted documents by adding documentId and default headers
- bd2d55c: Require the default timeout signal to be explicitly set since the presence of
  the signal disables nextjs request deduplication

### Patch Changes

- 83ff174: update `@apollo/utils.createhash` to fix issue with require() in nextjs
- 1b03cc8: Resolve import eror when using library by setting `jsx` to `react` in `tsconfig.json`
- 0fae2a8: Replace `mode` flag via simpler `includeQuery` to indicate if the query should be sent even if there is a documentId available

## 2.0.0-next.5

### Minor Changes

- bd2d55c: Remove the default timeout signal since the presence of the signal disables nextjs request deduplication

## 2.0.0-next.4

### Patch Changes

- 0fae2a8: Replace `mode` flag via simpler `includeQuery` to indicate if the query should be sent even if there is a documentId available

## 2.0.0-next.3

### Major Changes

- 3dc1d79: Internal refactor to better support persisted operations / trusted documents

## 1.5.0-next.2

### Patch Changes

- 1b03cc8: Resolve import erorr when using library

## 1.5.0-next.1

### Patch Changes

- 83ff174: update `@apollo/utils.createhash` to fix issue with require() in nextjs

## 1.5.0-next.0

### Minor Changes

- Added documentId and default headers

## 1.4.1

### Patch Changes

- 1e1d13d: update imports for ast

## 1.4.0

### Minor Changes

- d5d1ffa: Allow passing headers in server fetcher, mirroring functionality of client fetcher

## 1.3.2

### Patch Changes

- 0686af7: remove json parse from ast node

## 1.3.1

### Patch Changes

- 9a078cf: Fix string serialization of query

## 1.3.0

### Minor Changes

- 27e253b: Skip persisted queries for server-side mutations

## 1.2.0

### Minor Changes

- 549714b: Support passing extra HTTP headers to client fetcher

## 1.1.0

### Minor Changes

- e32ea87: Added request timeout with support for custom signals for request cancelling

## 1.0.1

### Patch Changes

- b14681d: add correct cache property

## 1.0.0

### Major Changes

- 13f885c: Major API update

  ## Background

  Current versions had some inconsistencies in the API and a few bugs related to persisted queries if they would fail.
  They would also trigger a lot of Next.js errors during development as we force both revalidate to 0 and cache to `no-cache`.

  To make error usage more consistent we'll just throw if fetching fails or parsing of JSON fails. Any other errors (like GraphQL body errors) need to be handled by the consumer package.
  There are also no longer any event hooks available as the only one current in use (`beforeRequest`) could just as well be run before calling the fetcher.

  ## Breaking changes

  - initServerFetcher() options `disableCache` has been renamed to `dangerouslyDisableCache` because it can be dangerous when enabled in production
  - Server fetcher params now use a single object for cache and next options instead of positional arguments
    - e.g. `{ cache: "force-cache", next: { revalidate: 900 }}`
  - Server fetcher default fetch cache option has been changed (`"force-cache"` -> `"default"`)
  - Server fetcher with dangerouslyDisableCache will now set `cache: "no-store"` and remove the revalidate key from the next object as to not trigger warnings and errors in Next.js
  - Client fetcher option has been renamed (`persisted` -> `persistedQueries`)
  - Client fetcher option `onBeforeRequest` has been removed, package consumers will have to run their own function before starting the fetch

## 0.3.1

### Patch Changes

- f4c2e08: Don't handle graphql errors

## 0.3.0

### Minor Changes

- 5090d2a: Add opentelemetry support for server fetcher

## 0.2.0

### Minor Changes

- 171ad72: Fix APQ and only use it for queries (not mutations)
- 1ac8ef4: Rename package to @labdigital/graphql-fetcher

### Patch Changes

- b59f448: Export the ClientFetcher type

## 0.1.2

### Patch Changes

- 46e0779: Add option to disable cache in server fetcher. This can be set when NODE_ENV === development

## 0.1.1

### Patch Changes

- de89891: Make cache parameter optional for server client

## 0.1.0

### Minor Changes

- 4268399: Allow passing cache (RequestCache) parameter
- 4268399: Remove outputting errors to console.log

## 0.0.5

### Patch Changes

- 35de25c: Move react to peerDependencies

## 0.0.4

### Patch Changes

- ec16b7b: Export GraphQLError type

## 0.0.3

### Patch Changes

- f064b9b: Export the GqlResponse type

## 0.0.2

### Patch Changes

- c7cc1fa: Initial release
