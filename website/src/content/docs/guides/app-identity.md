---
title: Give your app an identity
description: How an application gets its own short-lived OpenBao token with AppRole, instead of a human or root token.
---

Never ship a human or root token with your app. Give the app a machine identity. It logs in at runtime and receives a short-lived token that can read exactly the secrets it needs.

The standard mechanism in OpenBao is AppRole. Your app presents a `role_id`, which is stable like a username, and a `secret_id`, which is sensitive like a password. OpenBao returns a token.

## Let the UI write the commands

Open Guides in the UI and choose AppRole. Pick the environment and the secret path. The page shows the setup commands for that exact secret, and code to read it in Go, Python, Node, curl or OpenBao Agent.

![The AppRole guide with setup commands for the payments project.](../../../assets/screenshots/guides-app-identity.png)

In managed mode you can also issue a project credential under Access. The UI creates the AppRole and its policy for you and shows the `secret_id` once.

The rest of this page does the same by hand.

## Which address to use

Set `BAO_ADDR` to the address your clients use for the OpenBao API.

| Transport | `BAO_ADDR` |
| --- | --- |
| Compatibility | The UI's own address, for example `https://bao.example.com` |
| Hardened | The separate OpenBao address from your operator. The UI's guides show `OPENBAO_UI_API_URL`. |

The examples use the root namespace. For an identity in a child namespace, export `BAO_NAMESPACE`, for example `team/payments`, before the setup, the AppRole login and every read. When you call the HTTP API directly, send the `X-Vault-Namespace` header on both the login and the reads.

## 1. Create the identity

Run this once, as an admin.

```bash
# A policy that grants read on just the secrets this app needs
bao policy write payments-read - <<'EOF'
path "prod/data/payments/*" {
  capabilities = ["read"]
}
path "prod/metadata/payments/*" {
  capabilities = ["read"]
}
EOF

# Enable AppRole, once per OpenBao
bao auth enable approle 2>/dev/null || true

# A role bound to that policy, issuing short-lived tokens
bao write auth/approle/role/payments \
  token_policies="payments-read" \
  token_ttl=1h token_max_ttl=4h secret_id_ttl=24h

# The two credentials your app needs
bao read  auth/approle/role/payments/role-id       # ROLE_ID
bao write -f auth/approle/role/payments/secret-id  # SECRET_ID
```

Here `prod` is a KV v2 mount, which the UI calls an environment, and `payments` is a folder in it, which the UI calls a project.

## 2. Log in from your app

Give the app `ROLE_ID` and `SECRET_ID` through environment variables, your platform's secret store, or your CI's secret injection. Do not commit them to git. The app exchanges them for a token:

```bash
export BAO_ADDR="https://bao.example.com"
export BAO_TOKEN=$(bao write -field=token auth/approle/login \
  role_id="$ROLE_ID" secret_id="$SECRET_ID")

bao kv get -mount=prod payments/config
```

## In production

- Use one role per app, with a policy scoped to that app's paths.
- Keep `token_ttl` short. Have the app log in again or renew before the token expires. OpenBao Agent does this for you and writes the secrets to a file.
- Protect the `secret_id`. It is the sensitive half. Deliver it through your platform, such as Kubernetes or a cloud secret manager, and rotate it with `secret_id_ttl` and `secret_id_num_uses`. The `role_id` is far less sensitive.
- For more protection, let a trusted orchestrator fetch a response-wrapped `secret_id` and hand the app only the single-use unwrap token.
- Treat CI/CD as one more app. Give the pipeline its own AppRole with a tightly scoped policy.

## Other ways to authenticate

If your app runs on Kubernetes, or on a cloud with workload identity, the Kubernetes, JWT and OIDC auth methods let the platform vouch for the app. Then there is no `secret_id` to manage. Enable them under Access, Auth methods.

Plain tokens are fine for local development and quick scripts with `bao login`. They are the wrong tool for long-running services.
