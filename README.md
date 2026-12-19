# KUVIKA

Plataforma fintech B2B para validação de comprovativos, conciliação bancária e operações contabilísticas em Angola.

**Preview atual:** https://kuvika.lovable.app

## Stack

- React + Vite + TypeScript
- Tailwind CSS + Shadcn/UI
- Supabase externo: Auth, PostgreSQL e Storage
- Backend futuro: Node.js + Express + Baileys na Railway

## Supabase externo

O frontend utiliza exclusivamente o projeto Supabase externo do Kuvika. Não ativar Lovable Cloud nem configurar uma base de dados interna do Lovable.

Configuração recomendada para Netlify:

```env
VITE_SUPABASE_URL=https://zthrmxltbntzxtsfkfwj.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_publishable_key
```

A chave publishable pode ser usada no frontend com RLS corretamente configurado. **Nunca colocar a service_role/secret key em variáveis VITE_, no GitHub público ou no navegador.**

No Supabase Auth, configurar o domínio de preview e o domínio final da Netlify como Redirect URLs permitidos. O registo pode exigir confirmação de email, conforme a configuração do projeto.

## Desenvolvimento

Requer Node.js 22 ou superior.

```sh
npm install
npm run dev
npm run build
```

## Estado de integração

- Autenticação e perfil: Supabase Auth + trigger PostgreSQL.
- Empresas e membros: PostgreSQL com RLS multi-tenant.
- Comprovativos: leitura/atualização na tabela e acesso a ficheiros por URLs assinados.
- Extratos: upload para Storage privado e registo em `bank_statements`.
- Contas bancárias e templates: PostgreSQL com RLS.
- WhatsApp/Baileys, ingestão de comprovativos, parser de extratos, convites seguros e exportação contabilística: dependem da integração do backend.

Os dados financeiros não são preenchidos com fixtures de demonstração. As áreas sem backend mostram estados vazios ou indisponíveis em vez de simular operações reais.
