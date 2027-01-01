# Browser sign-in for a protected tunnel

Use this with an existing tunnel and a self-hosted Access application that protects the **whole dashboard hostname**. The router keeps its own access key. Browser sign-in authorizes a person to reach the hostname. Creating the tunnel and setting the policy are separate steps.

For a new tunnel, **Open tunnels in browser** in the dashboard takes you to the [tunnel setup page](https://dash.cloudflare.com/?to=/:account/tunnels). Follow the [tunnel setup instructions](https://developers.cloudflare.com/tunnel/get-started/) and protect the hostname before pairing.

## Account-owner setup

A new protected connection can offer **Set up browser sign-in** after a matching sign-in challenge or a rejected return address. It requires an existing single-host Access application with an allow policy. It never creates tunnels, handles tunnel tokens or grants account management to a paired phone.

The private management client uses authorization code with S256 PKCE and no secret or refresh grant. Keep the authorization and token origins pinned. The three required scopes are `account-settings.read`, `access-app.read` and `access-app.write`. Write access covers other applications in the selected account. The hostname restriction is enforced by Lookout. Only approve setup on a trusted release build. The management request takes a normalized origin and never receives the dashboard key.

The phone requires one account, one exact app match and one destination. This lookup does not audit other path-specific or wildcard apps. Only reusable policies are sent by ID and precedence. Legacy policies, unknown settings, SCIM configuration and unrestricted allow rules require manual setup. Lookout never converts or detaches policies. A second read catches intervening edits. The provider requires a full PUT, so avoid concurrent changes during setup. A mismatched readback or uncertain write requires manual verification. The phone never retries or rolls back a write. It checks all returned settings and policy rules, ignoring changes to update timestamps.

Lookout keeps setup tokens in memory and requests revocation in a finally block, including on rejected grants and configuration failures. A failed revocation is retried once. Killing the process, losing connectivity or losing a token response can prevent cleanup. Check [authorized applications](https://developers.cloudflare.com/fundamentals/oauth/authorizing-an-application/) and revoke the grant manually after interruptions. Ordinary tunnel sign-in remains separate and can store its own refresh grant. Android can leave the account signed in to the phone’s browser. Revoking the setup token does not sign that browser out.

### Release prerequisites

The management redirect is `https://lookout.rohitm.dev/oauth/cloudflare/callback`. Only a verified HTTPS link should return the code to the app. The existing custom scheme is reserved for ordinary dashboard access. Build for iOS 17.4+ or Android 12+ to use automatic setup. Keep the management client private until reviewed and tested with a dedicated account.

1. Confirm proxying and review the three host routes in `callback/wrangler.jsonc` for conflicts with existing routing. Configure `APPLE_TEAM_ID` with the release app's verified identifier prefix and `ANDROID_CERT_SHA256` with the uppercase colon-separated release signing certificate fingerprint. Omit an unsupported platform. Never publish debug, simulator or placeholder identities.
2. Deploy the callback handler with those bindings. Exclude callback queries from proxy logs, analytics and redirects. Check each association URL over HTTPS without redirects. The fallback must redirect only to the fixed query-free closed page and never forward a code. Never configure a token proxy.
3. Rebuild native projects for the iOS webcredentials entitlement and Android intent filter in `app.json`. Confirm the signed app handles the exact HTTPS path on real devices. A simulator build without a release identity cannot verify this flow.
4. In a dedicated test account compare the field names in a real GET against the update allowlist. Check for server-added OAuth defaults after saving. Never log the complete response. Check cancellation, intentional policy mismatch, successful setup, removal of the management token and ordinary browser sign-in. Compare all non-OAuth fields before and after. Confirm a legacy policy causes no write, a reusable policy retains its ID and rules, and the revoked token can no longer read accounts. Test that pairing and existing connections never open management consent.
5. On signed devices verify that ordinary sign-in opens after setup, Android delivers the link before the browser session closes, and cancellation never starts a second browser request. With a test transport and synthetic token, confirm that an API redirect fails without sending credentials to another URL.

## Manual setup

1. In the [management dashboard](https://dash.cloudflare.com/), go to **Zero Trust → Access controls → Applications**. Edit the self-hosted application for your dashboard.
2. In **Advanced settings**, turn on **Managed OAuth** and enable dynamic client registration. Add this exact allowed redirect URI, including its case and punctuation.

   ```text
   dev.rohitm.lookout://oauth/callback
   ```

3. Keep the existing policy that limits access to the intended users. Save. There is no need to enable localhost clients, loopback clients or wildcard redirects.
4. Use an installed development or release build of Lookout. The app must register the callback scheme. A generic preview client cannot receive this callback.

See the [provider’s Managed OAuth settings](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/) and [protocol examples](https://developers.cloudflare.com/cloudflare-one/access-controls/authenticate-agents/).

## Connect

In the dashboard, open **Remote access → Pair phone**. Choose the protected hostname. **Set up browser sign-in** includes a button to copy the redirect URI above. Select **Show code** and scan it in Lookout. The code grants read-only access, works once and expires after one minute. If sign-in takes longer, generate and scan a fresh code. **Revoke paired phones** invalidates every paired phone and every outstanding code.

For manual setup, enter the dashboard’s HTTPS hostname and your Lookout key in the network profile. When prompted, start browser sign-in and complete the usual identity check. The browser returns to Lookout automatically. Only the router needs the tunnel token.

Lookout discovers the provider from the hostname’s anonymous challenge, registers a public client and exchanges a single-use code with PKCE. It saves the grant for that hostname in device storage protected by the operating system. It renews the session silently until the grant expires or the policy requires another sign-in. Deleting the last profile for the hostname clears its local grant. This does not sign you out of your browser or revoke the account.

## If sign-in fails

- Check that the hostname is correct, has no path, and is protected at its root. A browser login page alone is insufficient. The app needs a Managed OAuth challenge and an allowed callback.
- The router’s anonymous tunnel check recognizes a matching Managed OAuth challenge when curl exposes the response headers. Systems using only uclient-fetch may report an inconclusive check because it hides response headers. Verify the policy separately. Never disable Access to make the check succeed.
- If the router rejects your key after browser sign-in, correct the key in the profile.
- Do not embed a client secret, tunnel secret or service token in the mobile app.
