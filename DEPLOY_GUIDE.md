# School Pickup — guia de instalação

## Estado atual
O repositório contém o scaffold inicial do backend Cloudflare Workers + Neon. Ainda não contém o frontend e não está publicado nem ligado a um Worker. Não importar dados reais de menores nesta fase.

## 1. Neon
1. O projeto Neon encontrado chama-se SchoolApp e está na região AWS Ohio (`us-east-2`). Antes de dados reais de alunos, avaliar a criação/migração para uma região da UE e validar transferências internacionais e RGPD.
2. Rodar a password anteriormente exposta. Não usar a role `neondb_owner` como credencial runtime.
3. Executar `migrations/0001_initial.sql` uma vez no SQL Editor usando a role de migração.
4. Criar uma role runtime dedicada, por exemplo `school_pickup_app`, com apenas `CONNECT`, `USAGE` no schema e permissões CRUD necessárias nas tabelas/sequences. Rever `ALTER DEFAULT PRIVILEGES` para o owner que cria futuras tabelas.
5. Guardar a connection string runtime como secret `DATABASE_URL` no Cloudflare. Nunca a enviar por chat nem a guardar no Git.

## 2. Cloudflare Worker
Requer Node.js 20+ (preferencialmente 22 LTS).

    npm install
    npx wrangler login
    npx wrangler secret put DATABASE_URL
    npx wrangler secret put JWT_SECRET
    npx wrangler secret put BOOTSTRAP_SECRET
    npm run typecheck
    npm run deploy

Introduzir cada secret apenas no prompt interativo. Usar valores aleatórios fortes e independentes para JWT_SECRET e BOOTSTRAP_SECRET. Ajustar `APP_ORIGIN` em `wrangler.toml` para o domínio real do frontend antes de abrir o acesso.

## 3. Primeiro administrador
A rota `POST /v1/bootstrap` está temporariamente no scaffold. Só deve ser utilizada depois de configurar o Worker e a base de dados, com um segredo forte no header `x-bootstrap-secret`. Password do administrador com pelo menos 12 caracteres. Após criar o primeiro administrador, remover a rota do código e fazer novo deploy; não deixar bootstrap ativo.

## 4. GitHub e deploy contínuo
No Cloudflare Dashboard > Workers & Pages, ligar o repositório privado `renatotavares-school/schoolpickup` a um Worker. Root `/`; build command `npm install`; deploy command `npm run deploy`. Configurar os secrets diretamente no Worker.

## 5. Limitações conhecidas — não usar em produção
- O frontend ainda não foi criado.
- Importação aceita JSON normalizado, não XLSX diretamente.
- Fluxos QR de encarregado/terceiro ainda não têm endpoints implementados. O QR do aluno está implementado na API apenas para entrada.
- Gestão de utilizadores, convites, recuperação/verificação de email e MFA não estão implementados.
- Sem rate limiting e com JWT Bearer; rever estratégia de sessão/cookies.
- Os campos de Cartão de Cidadão existem no schema, mas a API atual não implementa cifragem nem lookup HMAC. Não enviar nem armazenar esses dados até implementar cifragem com chave gerida.
- O TTS e repetição a cada 2 minutos ainda precisam de implementação no cliente.
- Exigir testes automatizados, revisão de segurança, isolamento multi-escola, plano de retenção e avaliação RGPD antes de piloto com dados reais.

## 6. Projeto Neon europeu criado
- Projeto: `SchoolPickup-EU`
- Project ID: `frosty-river-71441352`
- Região: `aws-eu-central-1` (Frankfurt, UE)
- PostgreSQL: 17
- Branch: `production`
- Database: `schoolpickup`
- Owner role: `school_pickup_owner`
- Runtime role: `school_pickup_app` (acesso read/write limitado ao schema `school_pickup`)
- Migração `migrations/0001_initial.sql`: aplicada e verificada; 13 tabelas e 1 view no schema `school_pickup`.

A password da role runtime foi gerada no Neon. Não a copiar para este ficheiro nem para o Git. Obter a connection string da role `school_pickup_app` no Neon Console e guardá-la no Cloudflare como secret `DATABASE_URL`. O projeto antigo `SchoolApp` em Ohio não foi alterado.
