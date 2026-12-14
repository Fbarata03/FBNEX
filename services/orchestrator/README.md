# services/orchestrator

Running containers, health checks, the traffic switch, rollbacks and logs are implemented in [services/engine](../engine/README.md) (`src/engine.mjs`, `src/proxy.mjs`), one process for now (TD-16). Custom domains with HTTPS come later.
