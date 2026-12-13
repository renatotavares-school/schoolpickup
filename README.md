# School Pickup — API (Cloudflare Workers + Neon)

Aplicação School Pickup com API Cloudflare Workers + Neon PostgreSQL e frontend web (Vite + TypeScript). A interface inclui gestão básica de alunos, QR de entrada para encarregados e Administração, e leitura de QR na Portaria.

## Stack
- Cloudflare Workers + Hono
- Neon PostgreSQL (@neondatabase/serverless)
- TypeScript e Web Crypto
- Autenticação inicial por email/password e JWT Bearer

## Estado e segurança
Este é um scaffold de desenvolvimento, não uma aplicação pronta para operar recolhas reais de menores. Não introduza dados reais de alunos até concluir a revisão de segurança e RGPD.

Rode qualquer credencial Neon anteriormente exposta. Nunca inclua DATABASE_URL, JWT_SECRET, BOOTSTRAP_SECRET ou QR_TOKEN_SECRET no Git, frontend ou variáveis VITE_*.

## Preparação
1. Execute `migrations/0001_initial.sql` e depois `migrations/0002_student_qr.sql` no SQL Editor Neon com uma role de migração.
2. Crie uma role runtime dedicada, com privilégios mínimos no schema school_pickup.
3. Configure os secrets DATABASE_URL, JWT_SECRET, BOOTSTRAP_SECRET e QR_TOKEN_SECRET no Cloudflare Worker. `QR_TOKEN_SECRET` deve ser aleatório, independente e ter pelo menos 32 caracteres.
4. Configure APP_ORIGIN para o domínio do frontend.

## Desenvolvimento e deploy
Requer Node.js 20+.

    npm install
    npx wrangler login
    npm run dev

Para executar o frontend em desenvolvimento, noutro terminal:

    npm run dev:web

Para gerar os ficheiros estáticos para Cloudflare Pages:

    npm run build:web

O diretório de saída é `dist/`.

Para publicar:

    npx wrangler secret put DATABASE_URL
    npx wrangler secret put JWT_SECRET
    npx wrangler secret put BOOTSTRAP_SECRET
    npx wrangler secret put QR_TOKEN_SECRET
    npm run deploy

## Endpoints implementados
- GET /health
- POST /v1/bootstrap (provisionamento único; desativar/remover após uso)
- POST /v1/auth/login
- GET /v1/me
- GET /v1/students
- POST /v1/students
- PATCH /v1/students/:id
- POST /v1/students/import (JSON normalizado, não XLSX)
- POST /v1/pickups
- GET /v1/pickups
- POST /v1/pickups/:id/announce
- POST /v1/pickups/:id/complete
- QR do aluno criado automaticamente na criação manual ou importação; a primeira consulta também cria códigos em falta
- GET /v1/students/:id/qr (devolve o QR pessoal do aluno a utilizadores autorizados)
- POST /v1/students/:id/qr/renew (revoga o QR atual e cria um novo, apenas pela Administração)
- POST /v1/attendance/qr-check-in (leitura de QR do aluno; apenas entrada)
- POST /v1/attendance/check-in
- GET /v1/attendance/inside
- GET /v1/audit

## Ainda por implementar antes de produção
- Fluxos completos de recolha e restantes ecrãs de operação; a interface atual é uma primeira versão para gestão de alunos, QR de entrada e consulta de presenças.
- QR codes de encarregados/autorizados e temporários, com expiração, revogação e validação de identidade. O QR do aluno está limitado a entradas.
- Revisão de segurança da sessão no browser e configuração final do domínio da aplicação.
- Importação XLSX/CSV com validação e relatório de erros.
- Gestão de utilizadores, convites, recuperação e verificação de email.
- Rate limiting, sessões seguras e MFA quando aplicável.
- Cifragem dos números de Cartão de Cidadão com chave gerida e lookup HMAC; minimização e retenção.
- TTS e repetição da chamada de 2 em 2 minutos no cliente/mostrador.
- Testes automatizados, isolamento multi-escola, revisão de segurança e avaliação RGPD.

Consulte DEPLOY_GUIDE.md para instruções adicionais.
