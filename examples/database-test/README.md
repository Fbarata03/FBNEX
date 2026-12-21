# Teste da base de dados

Uma app pequena para confirmar que uma base de dados PostgreSQL funciona a partir do FBNEX: a da Neon, a do Supabase ou a que o FBNEX cria. Ao arrancar cria a tabela `notes`; depois deixa criar, ver, alterar e apagar notas. Nunca mostra a palavra-passe: só o nome do servidor.

## Testar com a Neon

1. Em neon.tech, cria um projeto (região Frankfurt) e copia a **connection string**. Tem de terminar em `?sslmode=require`.
2. Põe esta pasta num repositório do GitHub (ou arrasta-a para **Publicar um site** no painel). É uma app, por isso precisa do plano **Starter** ou superior. O painel vê que a app usa PostgreSQL e propõe criar uma base de dados: **desmarca** essa opção, porque vais usar a tua.
3. No site, abre **Variáveis**, junta `DATABASE_URL` com a connection string e publica de novo.
4. Abre o endereço do site: deve dizer **✅ Ligado a** `ep-….neon.tech`.
5. Cria, altera e apaga notas.
6. Troca a palavra-passe da variável por uma errada e publica: a página diz **❌ A base de dados recusou**, e os registos do FBNEX não mostram a palavra-passe.
7. Remove a variável e publica: a página diz **❌ Falta a variável**.

## Testar com o Supabase

Igual, mas em **Connect** copia o endereço **Session pooler** (não o "Direct connection", que só funciona por IPv6).
