# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Tests

Vitest lives in `tests/`, mirroring `src/`. Playwright stays in `e2e/`.

```
tests/
  setup.ts
  api/                 client, refresh, errors, types, profile
  lib/                 auth storage, laundry dates, dashboard agenda
  components/auth/     login, register, route guard, password rules
  pages/resident/      resident card
e2e/
  auth.spec.ts
  api-stub.ts
```

```bash
npm test          # Vitest: unit and component tests (jsdom + React Testing Library)
npm run test:watch
npm run e2e       # Playwright: browser tests; starts Vite on :5173, mocks /api/v1
npm run e2e:ui
```

Playwright needs a browser on first run: `npx playwright install --with-deps chromium`.
E2E tests intercept every `/api/v1/**` request, so no backend, database or MinIO is required.
