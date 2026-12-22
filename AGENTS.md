# OpenBao UI

A Next.js server and UI in front of OpenBao, shipped as Docker images. The app is at the repository root. The documentation site is in `website/`.

## Documentation

The docs live in `website/src/content/docs/` and are published at <https://hasdfa.github.io/openbao-ui/>. They are the one place that explains how to run and configure the project. The README only points there.

### Keep the docs current

If your change touches any of the following, update the matching page in `website/` in the same pull request.

| You changed | Update |
| --- | --- |
| An environment variable: added, removed, renamed, new default | `reference/configuration.md` and the page for the feature |
| `Dockerfile`, `docker/*`, or what an image contains | `images/` |
| Transport or invasive mode behavior | `modes/` |
| An API route users or scripts call | `reference/http-routes.md` |
| Compose files, Helm behavior, deployment steps | `self-hosting/` |
| Backup, upgrade, seal or audit log behavior | `operations/` |
| Schemas in `lib/schemas/` or migrations in `lib/migrations/` | `project/development.md`, and `operations/upgrade.md` if upgrading or rolling back changes |
| Tags or the publish workflows | `reference/image-tags.md` |
| A feature people can see | `start/overview.md` |
| Security behavior | `operations/security.md` and `SECURITY.md` |

The code is the source of truth. Check each claim against the code before you write it. Do not guess resource numbers: the figures in `self-hosting/requirements.md` are measured, so measure again and update the date and commit.

### Run the docs

```bash
pnpm --dir website install
pnpm --dir website dev      # preview at http://localhost:4321/openbao-ui/
pnpm --dir website build    # fails on a broken internal link
```

`website/` is its own package with its own lockfile. Do not add docs dependencies to the root `package.json`.

A new page needs `title` and `description` front matter and an entry in the `sidebar` of `website/astro.config.mjs`. Internal links include the base path and a trailing slash: `/openbao-ui/modes/transport/`.

### Writing style

- Plain, calm, precise. Short sentences, one idea each.
- No marketing words and no filler. Say what the thing does.
- Use the product's words from `PRODUCT.md`: "environment" for a KV mount, "project" for a folder, "disable" when the engine is destroyed.
- Answer first, then detail. Real commands and real values.
- Tables for things to compare or look up, numbered lists for steps, prose for the rest.
- Sentence case in headings. Plain Markdown, so a page reads well as raw text.
- Every page must make sense on its own, to a person skimming and to an agent reading `llms-full.txt`.
