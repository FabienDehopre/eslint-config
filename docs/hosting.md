# Host the documentation site on the VPS

Every release deploys the documentation site, so the site always shows the version on npm. A push to `main` does not deploy it.

1. After `.github/workflows/publish.yml` publishes the npm package, it calls `.github/workflows/deploy.yml`, which builds the image, tests the running container, and pushes the image to `ghcr.io/fabiendehopre/eslint-config`.
2. The workflow commits a `compose.yaml` that pins the image by digest to the `deploy` branch.
3. Portainer polls that branch and replaces the container, which listens on `127.0.0.1:8092`.
4. Caddy on the VPS terminates TLS and forwards requests to the container. Cloudflare proxies the public traffic.

[ADR 0002 of `dehopre.dev`](https://github.com/FabienDehopre/dehopre.dev/blob/main/docs/adr/0002-static-container-on-vps.md) explains why. Both sites use the same setup, but `dehopre.dev` deploys on every push to `main`.

## Deploy without a release

This command deploys the current state of `main`, including changes that are not on npm yet:

```sh
gh workflow run deploy.yml --ref main
```

## Set up the VPS

Do this once. First [deploy without a release](#deploy-without-a-release), and wait until the run succeeds. The [hosting guide of `dehopre.dev`](https://github.com/FabienDehopre/dehopre.dev/blob/main/docs/hosting.md) must be complete, because this site uses the same origin certificate for `*.dehopre.dev`.

1. In the GitHub [package settings](https://github.com/users/FabienDehopre/packages/container/eslint-config/settings), set the visibility to **Public**. Portainer can then pull the image without credentials.
2. On the VPS, check that port 8092 is free. This command must print nothing:

   ```sh
   sudo ss -Hltnp 'sport = :8092'
   ```

   If another program uses the port, change `8092` in `deploy/compose.yaml`, `scripts/test-image.ts`, and this guide. Push the change to `main`, then [deploy without a release](#deploy-without-a-release).
3. In Portainer, select the VPS environment and add a stack from a Git repository:
   - Name: `eslint-config-docs`
   - Repository URL: `https://github.com/FabienDehopre/eslint-config`
   - Repository reference: `refs/heads/deploy`
   - Compose path: `compose.yaml`
   - GitOps updates: on, with **Polling** every `5m`
4. On the VPS, check that `curl -I http://127.0.0.1:8092/` answers 200.
5. Add this block to `/etc/caddy/Caddyfile`:

   ```caddy
   eslint-config.dehopre.dev {
   	tls /etc/caddy/certs/dehopre.dev.pem /etc/caddy/certs/dehopre.dev.key

   	reverse_proxy 127.0.0.1:8092 {
   		# Hold requests while Portainer replaces the container.
   		lb_try_duration 15s
   	}
   }
   ```

6. Load the configuration:

   ```sh
   sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
   ```

## Switch the DNS

1. From your own computer, test the VPS before any visitor reaches it. `-k` is needed because only Cloudflare trusts its origin certificates:

   ```sh
   curl -kI --resolve eslint-config.dehopre.dev:443:<VPS address> https://eslint-config.dehopre.dev/
   ```

2. In Cloudflare, point the `eslint-config` record at the VPS address, and keep it **Proxied**. Browsers reject the origin certificate on an unproxied record.
3. Check that `curl -sI https://eslint-config.dehopre.dev/` no longer returns an `x-nf-request-id` header, which only Netlify sends.
4. Delete the Netlify site. Until then, a DNS change back to Netlify undoes the switch.

## Roll back a deployment

Revert the last commit of the `deploy` branch. Portainer restores the previous image at its next poll.

```sh
git fetch origin deploy && git switch deploy && git pull
git revert --no-edit HEAD && git push
```

The next release deploys again, so fix `main` before it.

## Run the production container on your computer

```sh
pnpm build:image
IMAGE=eslint-config-docs:local docker compose --file deploy/compose.yaml up --wait
pnpm exec playwright install --only-shell chromium
pnpm test:image
```
