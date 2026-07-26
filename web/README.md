# Web — React SPA

Frontend для SimpleAgent. React 19, Vite 8, TypeScript, Zustand, react-router-dom.

## Изменения

### HashRouter

`BrowserRouter` заменён на `HashRouter` (`main.tsx`) для совместимости с Electron (file:// протокол в production).

### Vite config

- Фиксированный порт `5173` с `strictPort: true`
- Прокси `/api/*` → `http://localhost:3001`

### Провайдер по умолчанию

В `entities/settings/model/store.ts`:

- `provider` по умолчанию: `openrouter` (было `lmstudio`)
- `modelName` по умолчанию: `openai/gpt-4o-mini` (было `qwen/qwen3-4b-2507`)

### Настройки через API

Настройки синхронизируются с бэкендом: `loadFromApi()` при инициализации, `saveToApi()` при каждом изменении. Бэкенд хранит их в SQLite (`settings` table). localStorage остаётся как fallback/cache.
