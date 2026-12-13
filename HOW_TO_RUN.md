# How to run the Mudal app (frontend)

1. Install Node.js 18+ (https://nodejs.org) and, on your phone, the **Expo Go** app (SDK 54).
2. Open a terminal in `App/mudal` and run:

   ```bash
   npm install
   npx expo start
   ```
3. Scan the QR code with Expo Go (Android) or the Camera app (iOS).
   Press `w` in the terminal to open it in the browser instead.
   If the QR code won't connect, use `npx expo start --tunnel`.

## Backend
`App/mudal/.env` points to the hosted API (`EXPO_PUBLIC_API_URL`). The free Render server
sleeps, so the first request can take ~30–60 s.
To use your own backend, run it (`cd Backend/mudal-backend && npm install && npm start`),
then set `EXPO_PUBLIC_API_URL=http://<your-computer-LAN-IP>:5001/api` in `.env` and restart
with `npx expo start -c`.

## Backend notes
`Backend/mudal-backend/.env` needs `MONGO_URI`, `JWT_SECRET` and `PORT` (5001). The backend now also
provides `PUT /api/users/change-password` and `DELETE /api/users/account`, which the app uses.
If you deploy it, redeploy to Render so the hosted API gets these fixes too.

## AI assistant (floating chat button)
A lime sparkle button floats above the tab bar on the main screens. Tap it to chat: "I spent 1,200 on lunch",
"Set a 15,000 food budget", "Create a goal to save 200,000 for a laptop in 8 months", "Make my Netflix subscription
recurring monthly, 1,500", "How much did I spend on travel last month?", "Delete my last transaction".

**Setup (backend only – the API key never goes in the app):** edit `Backend/mudal-backend/.env`

```
LLM_MODEL=gemini-2.5-flash      # or gpt-4o-mini, claude-haiku-5-5, groq/llama-3.3-70b-versatile, ...
LLM_API_KEY=your-key-for-that-provider
```
Restart the backend. The startup log prints `AI assistant: provider=... model=...` so you can confirm what is active.
To switch models change those two lines and restart – no code changes. Any provider is supported:
- auto-detected from the model name: `gpt-*`/`o*` (OpenAI), `gemini-*`, `claude-*`, `deepseek-*`, `mistral-*`, `grok-*`
- anything else: use `provider/model` (e.g. `groq/...`, `openrouter/...`) or set `LLM_PROVIDER`
  (openai, anthropic, gemini, openrouter, groq, deepseek, mistral, xai, together, fireworks, cerebras, ollama, openai-compatible)
- self-hosted / proxy (Ollama, LM Studio, vLLM, LiteLLM, Azure): set `LLM_BASE_URL`
See `.env.example` for every option.

**Safety built in:** tools always run as the logged-in user; every argument is validated on the server; deletes and
amounts >= `ASSISTANT_CONFIRM_AMOUNT` (default 50,000) show a Yes/No card and only run after the user taps it
(signed, single-use, 10-minute token); per-user rate limits (`ASSISTANT_RATE_LIMIT_PER_MIN` / `_PER_DAY`).
Note: if you deploy to Render, add `LLM_MODEL` and `LLM_API_KEY` in the service's Environment settings.
