# School Pickup — API (Cloudflare Workers + Neon)

Backend inicial para a aplicação School Pickup. Este repositório contém apenas a API e a migração PostgreSQL; o frontend será desenvolvido numa fase seguinte.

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
- GET /v1/students/:id/qr (gera na primeira consulta e devolve o QR pessoal do aluno a utilizadores autorizados)\n- POST /v1/students/:id/qr/revoke (revogação administrativa; a próxima consulta gera um novo QR)\n- POST /v1/attendance/qr-check-in (leitura de QR do aluno; apenas entrada)\n- POST /v1/attendance/check-in
- GET /v1/attendance/inside
- GET /v1/audit

## Ainda por implementar antes de produção
- Frontend para portaria, encarregados, administração e mostrador.
- QR codes de encarregados/autorizados e temporários, com expiração, revogação e validação de identidade. O QR do aluno está limitado a entradas.
- Importação XLSX/CSV com validação e relatório de erros.
- Gestão de utilizadores, convites, recuperação e verificação de email.
- Rate limiting, sessões seguras e MFA quando aplicável.
- Cifragem dos números de Cartão de Cidadão com chave gerida e lookup HMAC; minimização e retenção.
- TTS e repetição da chamada de 2 em 2 minutos no cliente/mostrador.
- Testes automatizados, isolamento multi-escola, revisão de segurança e avaliação RGPD.

Consulte DEPLOY_GUIDE.md para instruções adicionais.
