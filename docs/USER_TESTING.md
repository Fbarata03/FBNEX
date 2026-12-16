# Testing FBNEX with external users

How to run the first sessions with people outside the project, before opening FBNEX to the public. The task sheet for testers is in Portuguese (section 3), because they are the people FBNEX is built for.

## 1. Who to invite

Five to eight people, mixed on purpose:

- Two or three who **do not work in technology** and have, or could have, a simple site (a shop, a portfolio, a small association). This group decides whether FBNEX is simple enough.
- Two or three who **code a little** (students, hobbyists) with a project on GitHub.
- One or two **developers** who already used Railway, Render, Netlify or Vercel, to compare.

## 2. Before each session

1. The tester creates an account at https://fbnex.com/apps/dashboard/auth.html and confirms the email.
2. Approve the account on the dashboard's **Administração** page (only administrators see it).
3. Give the tester the task sheet below. Do not explain the dashboard first: the point is to see where people get stuck.
4. Watch (in person or by screen share) and write down every hesitation, wrong click and question, with the time it happened.

## 3. Folha de tarefas para quem testa (pt-PT)

> Obrigado por experimentares o FBNEX. Não há respostas erradas: se alguma coisa for difícil, o problema é nosso, não teu. Vai dizendo em voz alta o que pensas enquanto fazes cada tarefa.

1. **Entra** no FBNEX com a tua conta.
2. **Publica um site sem GitHub.** Usa a pasta que te demos (ou a de um site teu) e põe-na na internet. Quando estiver no ar, abre o link.
3. **Muda alguma coisa no site** (por exemplo um texto) e publica a nova versão.
4. *(Se tiveres GitHub)* **Publica um repositório**: cola o link e segue os passos.
5. **Encontra onde está a ajuda** e lê o que te parecer útil.
6. **Muda a língua** do painel para inglês e volta para português.
7. **Diz-nos**: o que foi mais fácil? O que foi mais difícil? Usarias isto para um site teu? Recomendarias a alguém?

No fim, preenche o formulário de opinião: https://github.com/Fbarata03/fbnex-site/issues/new?template=feedback.yml (ou envia-nos as respostas por email).

## 4. What to measure

| Measure | Target before launch |
|---|---|
| Testers who publish a site without help | All of the non-technical group |
| Time from sign-in to a site online (uploaded folder) | Under 5 minutes |
| Questions asked during task 2 | At most one per tester |
| Errors whose message the tester understood | All |
| "Would recommend" (task 7) | Most testers |

## 5. After the sessions

Group the notes by where people got stuck, fix the three most common problems first, and run a second round with new people. Record the results in `docs/PRODUCTION_READINESS.md`.
