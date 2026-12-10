# GitHub Actions CI and deployment

The workflows are split by responsibility:

- `.github/workflows/ci.yml` runs automatically for pull requests targeting `main` and pushes to `main`. It validates the application; pull requests also build both Docker images without publishing them.
- `.github/workflows/cd.yml` never runs automatically. Start it from **Actions → CD → Run workflow** and select the branch or tag to deploy. It builds and publishes immutable commit-SHA tags plus `latest`, then deploys the SHA-tagged images over SSH.

The CD workflow begins with image publishing and does not repeat CI validation. Deploy only a ref whose CI checks have passed. Production deployments are serialized, so a second manual run will not execute concurrently with one already in progress.

## GitHub secrets

Configure `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` as repository secrets because the image-publishing jobs use them. Configure the `DEPLOY_*` values as secrets in a GitHub environment named `production` (repository secrets also work, but environment secrets provide tighter deployment scoping):

| Secret               | Purpose                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `DOCKERHUB_USERNAME` | Docker Hub account or organization that owns `todoapp-backend` and `todoapp-frontend`    |
| `DOCKERHUB_TOKEN`    | Docker Hub access token with push access; the server also uses it to pull private images |
| `DEPLOY_HOST`        | Production server hostname or IP address                                                 |
| `DEPLOY_USER`        | SSH user with Docker access                                                              |
| `DEPLOY_PORT`        | SSH port; optional, defaults to `22`                                                     |
| `DEPLOY_PATH`        | Absolute deployment directory on the server, for example `/home/deployer/todoapp`        |
| `DEPLOY_SSH_KEY`     | Private key matching a public key in the server user's `authorized_keys`                 |
| `DEPLOY_KNOWN_HOSTS` | Trusted known-hosts entry for the server                                                 |

Generate the known-hosts value from a trusted network and verify its fingerprint before saving it:

```bash
ssh-keyscan -p 22 your-server.example.com
```

The optional repository variable `DOCKER_PLATFORM` selects the target architecture. It defaults to `linux/amd64`; use `linux/arm64` for an ARM server.

## Server prerequisites

Install Docker Engine and the Docker Compose plugin. Add `DEPLOY_USER` to the Docker group or otherwise grant it permission to run Docker commands.

The workflow uploads `docker-compose.prod.yml`, but deliberately does not upload application secrets. Create the backend environment file once on the server:

```text
<DEPLOY_PATH>/backend/.env
```

Populate it with the variables documented in `backend/.env.example`, including MongoDB, JWT, and optional AI settings. The deployment stops before replacing containers if this file is missing.

Create the two Docker Hub repositories before the first deployment if the account does not create repositories automatically:

- `todoapp-backend`
- `todoapp-frontend`

For safer production releases, configure a protected GitHub environment named `production` and require approval before deployment.

## General Agent Defaults, Verification, and Rollback

Chat UI capabilities (task proposals, composition, interactive actions, forms, contextual actions, block messages, progressive delivery, surface updates, and suggested replies) are enabled when their environment flags are unset. Deploy matching backend/frontend builds and skill assets. No `=true` entries are needed for normal operation. Existing explicit `false` entries still disable their features; remove those entries to adopt the defaults. See [capability overrides and dependencies](a2ui-task-proposals.md#backend-environment-variables).

1. **Verify:** Confirm `/healthz` returns `200 {"ok":true}`, `/api/ai/conversations/capabilities` advertises the expected capabilities, and a canary turn renders correctly. Monitor `agent_turn_metrics` and `suggested_reply_publication_metrics`.
2. **Disable a capability:** Set its flag to `false` through the deployment's configuration process and restart the backend. Suggested Replies remains independent of the A2UI parent gates. Preserve stored history, receipt recovery, and v3-aware readers when disabling contextual actions.
3. **Image/skill rollback:** Deploy a compatible previous immutable commit-SHA Docker image and check readiness/capabilities again. Keep v3-aware readers for stored contextual forms. Never edit production secrets or real environment files from automated scripts.

Web search automatically enables when `BRAVE_SEARCH_API_KEY` is configured; `WEB_SEARCH_ENABLED=false` opts out. An explicit `WEB_SEARCH_ENABLED=true` still requires a valid nonempty key. The web tool permits up to 20 network calls per turn (cached identical queries do not consume another call), with the existing time budget and up to 5 results per query.
