# Authentik setup

Ridgeline signs people in with Authentik over OpenID Connect (authorization code flow with PKCE).
It has no passwords of its own.

## 1. Create the application and provider

In the Authentik admin interface: **Applications → Applications → Create with provider**
(older versions: create the provider under **Providers** first, then an application that uses it).

| Setting | Value |
|---|---|
| Application name / slug | `Ridgeline` / `ridgeline` |
| Provider type | **OAuth2/OpenID Provider** |
| Client type | **Confidential** |
| Redirect URI (Strict, Authorization) | `https://ridgeline.example.com/auth/callback` |
| Redirect URI (Strict, Post Logout) | `https://ridgeline.example.com/` (only if your version shows the type selector) |
| Signing key | **authentik Self-signed Certificate** (or any RSA/EC key) |
| Encryption key | leave empty |
| Scopes | `openid`, `email`, `profile` (the defaults) |

Write down the **Client ID** and **Client Secret**.

The issuer URL is `https://auth.example.com/application/o/<slug>/` - with the trailing slash.
You can open `https://auth.example.com/application/o/ridgeline/.well-known/openid-configuration`
in a browser to check it.

## 2. Decide who may sign in

Two layers, use both:

1. **In Authentik (main control):** on the application, open **Policy / Group / User Bindings**
   and bind a group such as `ridgeline-users`. People outside it can't even reach the consent step.
2. **In Ridgeline (extra check):** set `OIDC_ALLOWED_GROUPS=ridgeline-users`. Ridgeline reads the
   `groups` claim from the ID token and the userinfo endpoint and refuses anyone else.
   If no groups arrive, nobody gets in (it fails closed). In that case, in Authentik go to
   **Customization → Property Mappings → Create → Scope Mapping**, name and scope `groups`, expression

   ```python
   return {"groups": [g.name for g in request.user.ak_groups.all()]}
   ```

   add it to the provider's selected scopes, and set `OIDC_SCOPES=openid profile email groups`
   in `/etc/ridgeline/ridgeline.env`.

Each Authentik user gets their own separate data in Ridgeline.

## 3. Logout

Signing out of Ridgeline deletes the server session and then sends you to Authentik's
end-session endpoint, so the Authentik session ends too.

## Troubleshooting

- *"Sign-in failed: could not be verified"* - check the issuer URL (slug, trailing slash) and that
  a signing key is selected.
- *redirect_uri error in Authentik* - the redirect URI must match `APP_URL` + `/auth/callback` exactly.
- *"not allowed to use this app"* - the user is not in `OIDC_ALLOWED_GROUPS`, or no groups claim is sent.
- Logs: `journalctl -u ridgeline -f` inside the container.
