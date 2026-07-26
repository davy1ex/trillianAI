# SimpleAgent Desktop (Electron)

## Структура

```
simpleagent/
├── backend/          # Express API (TypeScript → CJS)
├── web/              # React SPA (Vite)
└── electron/         # Electron обёртка
    ├── src/
    │   ├── main.ts       # Main process
    │   └── preload.ts    # Preload script
    ├── out/              # Сборка main + preload (electron-vite)
    ├── electron.vite.config.ts
    ├── electron-builder.yml
    └── package.json
```

## Как работает

### Development

```bash
cd electron && npm run dev
```

Запускает три процесса через `concurrently`:

| Процесс | Команда | Порт |
|---|---|---|
| Backend | `tsx watch src/index.ts` | `:3001` |
| Frontend | `vite` | `:5173` |
| Electron | `electron-vite dev` | — |

1. Backend стартует, загружает `.env` из `backend/.env`
2. Vite запускает dev-сервер, проксирует `/api/*` на `:3001`
3. Electron ждёт health-check (`GET /api/health` на `:3001`), затем открывает `http://localhost:5173/` в BrowserWindow

В Electron-окне открыты DevTools.

### Production сборка

```bash
cd backend && npm run build   # → dist/index.js
cd web && npm run build       # → dist/
cd electron && npm run build  # → out/main, out/preload
cd electron && npm run package:mac  # или :linux, :win
```

**Структура собранного приложения (macOS .app):**

```
SimpleAgent.app/
└── Contents/
    └── Resources/
        ├── backend/
        │   ├── dist/index.js     # скомпилированный API
        │   ├── .env              # конфигурация
        │   └── openapi.yaml
        └── web/
            └── index.html        # собранный фронтенд
```

В production:
1. Electron запускает `node backend/dist/index.js` как дочерний процесс
2. Ждёт health-check
3. Открывает BrowserWindow с `file://` загрузкой из `Resources/web/index.html`

### .env

Файл `backend/.env`:
```
OPENROUTER_API_KEY=sk-or-v1-...
```

Backend читает его вручную при старте (без `dotenv` зависимостей). В production Electron создаёт `.env` если его нет.

### Провайдеры

По умолчанию — **OpenRouter** (модель `openai/gpt-4o-mini`). Переключение на LM Studio — в интерфейсе `/settings`.

**LM Studio:** если модель не поддерживает `reasoning`, backend автоматически перезапрашивает без этого параметра.

### Безопасность

- `contextIsolation: true`, `nodeIntegration: false`
- Preload только пробрасывает `window.electronAPI.platform`
