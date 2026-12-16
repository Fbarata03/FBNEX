# FBNEX

> Product truth for design work. Facts marked *(inferred)* come from the repository and the owner's messages, not from an interview: the owner delegated the decisions ("te dou o livre arbítrio", 14 Dec 2026).

## What it is

A cloud hosting and deployment SaaS in the family of Railway, Render, Vercel and Fly.io: connect a GitHub repository and every push becomes a deployment, with databases, private networking, logs, environment variables, health checks, rollbacks and custom domains.

**What sets it apart: it is much simpler.** It must work for people who cannot configure servers or do not understand much about technology (owner, 16 Dec 2026). Paste a GitHub link, or simply drop the site's folder (like Netlify, for people who only have a front end), FBNEX says in plain words what it found (including whether a database is needed), press Publish, watch the progress until the link appears. Everything technical (projects, services, variables, logs) stays available but never stands in the way of a first site.

## Stage

Pre-launch, running end to end: sign-up, the publish assistant, builds and deployments on the FBNEX Cloud Engine, managed databases, logs, custom domains, backups. Not yet: paid plans, teams, cron jobs.

## Users and jobs

- **People who are not technical**: shop owners, students, freelancers with a site someone built for them on GitHub. They need plain words, one obvious next step, and errors that say what to do.
- **Developers and small teams** (2 to 20 people) who ship web apps, APIs and workers and do not want to run servers. *(inferred from the website copy)*
- Dashboard job today: sign in, create a project, add the services of an application (web, worker, cron, PostgreSQL, Redis) with their GitHub repository, see recent activity.
- Dashboard job later: watch deployments, read logs, roll back, manage domains and environment variables.

## Platform and surfaces

- `web`. Website: static, Portuguese (pt-PT), at https://fbnex.com/. Dashboard: static app at https://fbnex.com/apps/dashboard/, **Portuguese by default with English as an option** (owner, 16 Dec 2026). Portuguese copy uses plain words: Publicar, Registos, Site ou API, Partes.

## Constraints

- Free tiers only for now (GitHub Pages, Supabase Free). No paid dependencies.
- Plain HTML, CSS and ES modules, no framework, no build step.
- Never show a deployment, a running service or a number that did not happen: runtime state comes only from the future Cloud Engine.
- Accessibility: keyboard navigation and WCAG AA contrast.

## Brand commitments

- Name: FBNEX. Mark: the arc (a rounded arch, `favicon.svg`), kept.
- Slogan: "Deploy. Scale. Grow."
- The owner finds the current dashboard "AI-looking" and asked for better colour, design and UX (14 Dec 2026).

## Stack

Static site and dashboard (vanilla JS modules), Supabase for auth and data, GitHub Actions to publish.
