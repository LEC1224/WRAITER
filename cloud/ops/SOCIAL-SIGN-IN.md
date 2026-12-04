# Enable social sign-in

The web app and desktop Cloud library discover the providers configured for the current WRAITER Cloud hostname. Desktop uses the same server-side web application registration and opens the system browser. Client secrets belong in the cloud service's protected environment. The Windows supervisor reads them from `config/server.env` under the deployed service directory.

## Register the callbacks

For each hosted origin, use its full public HTTPS origin followed by the path in the table. For example, the Google callback for the primary site is `https://wraiter.lecani.se/api/social/callback/google`. Register the equivalent URL under the alternate hostname for writers using that site. The desktop's temporary loopback address is handled by WRAITER after the provider callback.

| Provider | Registration | Exact callback path | Service environment variables |
| --- | --- | --- | --- |
| Google | Create a Web application OAuth client, configure its consent screen and add both authorized redirect URIs. Publish the app for the intended audience. | `/api/social/callback/google` | `WRAITER_GOOGLE_CLIENT_ID`, `WRAITER_GOOGLE_CLIENT_SECRET` |
| Facebook | Add Facebook Login to a Meta app, enable web OAuth login and enter both valid OAuth redirect URIs. Use `/privacy.html` for the published policy and `/privacy.html#account-deletion` for the deletion instructions. Complete Meta's applicable publishing requirements and switch to Live for public use. | `/api/social/callback/facebook` | `WRAITER_FACEBOOK_CLIENT_ID` (App ID), `WRAITER_FACEBOOK_CLIENT_SECRET` (App Secret) |
| GitHub | Register both callbacks in the same OAuth App. For an existing installation with a separate alternate app, keep its credentials in `WRAITER_ALIAS_GITHUB_CLIENT_ID` and `WRAITER_ALIAS_GITHUB_CLIENT_SECRET`. | `/api/social/callback/github` | `WRAITER_GITHUB_CLIENT_ID`, `WRAITER_GITHUB_CLIENT_SECRET` |

Facebook sign-in requests the public profile identifier. WRAITER asks new Facebook users for a contact email and verifies it by code. Keep the same Facebook app on both hosts so its account identifiers continue to match. The Google sign-in button uses Google's locally bundled artwork. [Google](https://developers.google.com/identity/openid-connect/openid-connect) · [Google button assets](https://developers.google.com/identity/branding-guidelines) · [Facebook](https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/) · [GitHub](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)

## Enable and verify

1. Deploy the matching service and browser builds, and install the archive's locked dependencies with `npm ci --omit=dev`. Stage the alternate web build as usual. Set the desired pairs of environment variables, in the service environment. Restart the service. In-progress sign-ins expire on restart and can be restarted immediately.
2. Visit `/api/social/providers` on each hostname. It lists enabled provider names and IDs. Both credentials must be configured for a button to appear. Keep callback query strings out of proxy and application access logs. They contain short-lived authorization codes. Keep tokens and secrets out of diagnostics.
3. Use a test account to complete each provider in the browser and the desktop Cloud library. On a new account, WRAITER sends a code to verify the contact address when the provider cannot authoritatively confirm it. Configure account email delivery for each site that accepts new accounts. An alternate hostname in sign-in-only mode accepts previously connected accounts.
4. With an existing test library, sign in the usual way and use **Sign-in methods → Connect**. Verify that a fresh browser opens the same account, asks for private document access when appropriate and opens an explicitly unencrypted library after sign-in. Test disconnecting one of two methods and signing in with the remaining method.

Provider tokens are transient. SQLite stores provider identifiers, account links and WRAITER sessions. Back up the database before rolling out the additive schema. Provider registration changes that change app-scoped identifiers can require writers to reconnect their provider from another working sign-in method.
