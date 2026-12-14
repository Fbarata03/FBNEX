# FBNEX

> Product truth for design work. Facts marked *(inferred)* come from the repository and the owner's messages, not from an interview: the owner delegated the decisions ("te dou o livre arbítrio", 14 Dec 2026).

## What it is

A cloud hosting and deployment SaaS in the family of Railway, Vercel and Fly.io: connect a GitHub repository and every push becomes a deployment, with databases, private networking, logs, environment variables, health checks, rollbacks and custom domains.

## Stage

Pre-launch. Live today: the website (early access list), sign-up and sign-in (Supabase Auth), and a dashboard where users create projects and configure services. Not live: deployments, running services, logs, domains, managed databases (they need the FBNEX Cloud Engine, a later phase), paid plans, teams.

## Users and jobs

- **Developers and small teams** (2 to 20 people) who ship web apps, APIs and workers and do not want to run servers. *(inferred from the website copy)*
- Dashboard job today: sign in, create a project, add the services of an application (web, worker, cron, PostgreSQL, Redis) with their GitHub repository, see recent activity.
- Dashboard job later: watch deployments, read logs, roll back, manage domains and environment variables.

## Platform and surfaces

- `web`. Website: static, Portuguese (pt-PT). Dashboard: static app, English interface for now (an owner instruction from Phase 02), on GitHub Pages at /apps/dashboard/.
- Many visitors use Chrome automatic translation, so dashboard copy must stay short and translate cleanly.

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
