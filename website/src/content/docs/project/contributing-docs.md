---
title: Contribute to the docs
description: Where the documentation lives, how to run it locally, when it must be updated, and how to write for it.
---

This site is built with [Astro Starlight](https://starlight.astro.build) from the `website/` directory of the repository. Each page is a Markdown file under `website/src/content/docs/`.

## Edit a page

Every page has an "Edit page" link at the bottom that opens the file on GitHub. For a larger change, work locally.

```bash
pnpm --dir website install
pnpm --dir website dev      # live preview at http://localhost:4321/openbao-ui/
pnpm --dir website build    # full build, fails on a broken internal link
```

`website/` is its own package with its own lockfile. It shares nothing with the app's `package.json`.

## When the docs must change

A pull request that changes any of the following updates the matching page in the same pull request.

| You changed | Update |
| --- | --- |
| An environment variable: added, removed, renamed, new default | [Configuration](/openbao-ui/reference/configuration/), and the page for the feature |
| The `Dockerfile`, an entrypoint or what an image contains | [Combined image](/openbao-ui/images/combined/) or [UI-only image](/openbao-ui/images/ui-only/), and [Choose an image](/openbao-ui/images/) |
| Transport or invasive mode behavior | [Transport](/openbao-ui/modes/transport/) or [Managed and raw mode](/openbao-ui/modes/managed-and-raw/) |
| A route users or scripts call | [HTTP routes](/openbao-ui/reference/http-routes/) |
| Compose files, Helm behavior, deployment steps | The pages under Self-hosting |
| Backup, upgrade, seal or audit log behavior | The pages under Operations |
| Tags or the publish workflows | [Image tags and versions](/openbao-ui/reference/image-tags/) |
| A feature people can see | [What OpenBao UI is](/openbao-ui/start/overview/) |
| Security behavior | [Security model](/openbao-ui/operations/security/) and `SECURITY.md` |

The same rule is written for coding agents in `AGENTS.md` at the root of the repository.

The code is the source of truth. Check a claim against the code before you write it down. Resource figures on the [Requirements](/openbao-ui/self-hosting/requirements/) page are measurements: if you change them, measure again and update the date and commit.

## Add a page

1. Create a `.md` file under `website/src/content/docs/` with `title` and `description` in the front matter.
2. Add it to the `sidebar` in `website/astro.config.mjs`.
3. Link to it from at least one related page.

Internal links start with the site's base path and end with a slash: `/openbao-ui/modes/transport/`. The build checks every internal link and anchor.

Put images in `website/src/assets/` and reference them with a relative path. Give each image alt text that says what it shows.

## Writing style

Write the way you would explain it to a colleague: calm, precise, plain.

- Short sentences. One idea each.
- Say what the thing does. No marketing words, and no claims you cannot point to in the code.
- Use the product's words exactly. An environment is a KV mount. A project is a folder. "Disable" an engine when the engine is destroyed.
- Put the answer first, then the detail.
- Use real commands and real values. Mark placeholders with angle brackets: `<container>`.
- Use a table for things the reader compares or looks up. Use a numbered list for steps. Use prose for everything else.
- Sentence case in headings.
- Prefer plain Markdown, so a page reads well as raw text. Agents read these pages through [`llms.txt`](/openbao-ui/llms.txt).

## Readers that are not people

The build publishes [`llms.txt`](/openbao-ui/llms.txt), [`llms-full.txt`](/openbao-ui/llms-full.txt) and [`llms-small.txt`](/openbao-ui/llms-small.txt). They are generated from the same Markdown, so there is nothing extra to maintain. Write each page so it makes sense on its own, without the sidebar around it.

## Publishing

The site deploys to GitHub Pages from `main`. The workflow in `.github/workflows/docs.yml` builds on every pull request that touches `website/`, and deploys when such a change reaches `main`.
