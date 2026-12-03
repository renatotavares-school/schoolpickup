# School Pickup — Frontend

React + TypeScript + Vite admin MVP for Colégio do Sardão.

## Local development
```bash
cd frontend
npm install
npm run dev
```

## Cloudflare Pages
Create a separate Pages project connected to this repository:
- Production branch: `main`
- Root directory: `frontend`
- Build command: `npm run build`
- Build output directory: `dist`

The API is currently hosted at `https://schoolpickup.renato-tavares.workers.dev`.
The Worker CORS allow-origin must match the Pages production URL before browser access. Do not expose database credentials or API secrets in frontend variables.

This MVP supports administrator login, student search/filter, manual student creation, and CSV import using the columns Número do Aluno, Nome, Ano, Turma. It does not import CC fields and must not be used with real student data until security, privacy, encryption, and GDPR work is completed.
