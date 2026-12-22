// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLinksValidator from 'starlight-links-validator';
import starlightLlmsTxt from 'starlight-llms-txt';

const repo = 'https://github.com/hasdfa/openbao-ui';

export default defineConfig({
  site: 'https://hasdfa.github.io',
  base: '/openbao-ui',
  integrations: [
    starlight({
      title: 'OpenBao UI',
      description:
        'A modern UI for OpenBao, shipped as Docker images. Guides for self-hosting, configuration and operations.',
      favicon: '/favicon.svg',
      social: [{ icon: 'github', label: 'GitHub', href: repo }],
      editLink: { baseUrl: `${repo}/edit/main/website/` },
      lastUpdated: true,
      customCss: ['./src/styles/theme.css'],
      plugins: [
        // Pages tell the reader to open http://localhost:3000; those links are intended.
        starlightLinksValidator({ errorOnLocalLinks: false }),
        starlightLlmsTxt({
          projectName: 'OpenBao UI',
          description:
            'OpenBao UI is a web UI for OpenBao. A Next.js server sits in front of OpenBao, keeps the token in an httpOnly cookie, and serves the pages under /ui2. It ships as two Docker images: one with OpenBao inside, one with only the UI.',
          details: [
            'Facts that are easy to get wrong:',
            '',
            '- The combined image is `ghcr.io/hasdfa/openbao-ui`. The UI-only image is `ghcr.io/hasdfa/openbao-ui-standalone` and needs `OPENBAO_ADDR`.',
            '- The UI listens on port 3000. Its own pages live under `/ui2`. In compatibility transport the same port also serves the OpenBao API at `/v1` and the stock UI at `/ui`.',
            '- `OPENBAO_UI_TRANSPORT` is `compatibility` (default) or `hardened`. `OPENBAO_UI_INVASIVE_MODE` is `managed` (default in the combined image) or `raw` (default in the UI-only image).',
            '- An environment is a KV mount. A project is a folder that exists in one or more of those mounts.',
          ].join('\n'),
          // Design notes describe work that is not built. Keep them out of the short file.
          demote: ['project/**'],
        }),
      ],
      sidebar: [
        {
          label: 'Start here',
          items: [
            { label: 'What OpenBao UI is', slug: 'start/overview' },
            { label: 'Quick start', slug: 'start/quick-start' },
            { label: 'How it works', slug: 'start/how-it-works' },
          ],
        },
        {
          label: 'Images',
          items: [
            { label: 'Choose an image', slug: 'images' },
            { label: 'Combined image', slug: 'images/combined' },
            { label: 'UI-only image', slug: 'images/ui-only' },
          ],
        },
        {
          label: 'Modes',
          items: [
            { label: 'Transport: compatibility and hardened', slug: 'modes/transport' },
            { label: 'Managed and raw mode', slug: 'modes/managed-and-raw' },
          ],
        },
        {
          label: 'Self-hosting',
          items: [
            { label: 'Requirements', slug: 'self-hosting/requirements' },
            { label: 'Docker', slug: 'self-hosting/docker' },
            { label: 'Docker Compose', slug: 'self-hosting/docker-compose' },
            { label: 'Kubernetes with the Helm chart', slug: 'self-hosting/kubernetes' },
            { label: 'Next to an existing OpenBao', slug: 'self-hosting/existing-openbao' },
            { label: 'External database', slug: 'self-hosting/external-database' },
            { label: 'Behind a reverse proxy', slug: 'self-hosting/reverse-proxy' },
          ],
        },
        {
          label: 'Operations',
          items: [
            { label: 'Initialize and unseal', slug: 'operations/initialize-and-unseal' },
            { label: 'Auto-unseal with a static key', slug: 'operations/auto-unseal' },
            { label: 'Audit log', slug: 'operations/audit-log' },
            { label: 'Back up and restore', slug: 'operations/backup' },
            { label: 'Upgrade', slug: 'operations/upgrade' },
            { label: 'Security model', slug: 'operations/security' },
          ],
        },
        {
          label: 'Guides',
          items: [{ label: 'Give your app an identity', slug: 'guides/app-identity' }],
        },
        {
          label: 'Reference',
          items: [
            { label: 'Configuration', slug: 'reference/configuration' },
            { label: 'HTTP routes', slug: 'reference/http-routes' },
            { label: 'Image tags and versions', slug: 'reference/image-tags' },
          ],
        },
        {
          label: 'Project',
          collapsed: true,
          items: [
            { label: 'Develop locally', slug: 'project/development' },
            { label: 'Contribute to the docs', slug: 'project/contributing-docs' },
            { label: 'Roadmap', slug: 'project/roadmap' },
            { label: 'Design: approval workflows', slug: 'project/approval-workflows' },
            { label: 'Design: Settings section', slug: 'project/settings-design' },
          ],
        },
      ],
    }),
  ],
});
