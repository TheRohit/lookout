# Browser sign-in for a protected tunnel

Use this with an existing tunnel and a self-hosted Access application that protects the **whole dashboard hostname**. The router keeps its own access key. Browser sign-in authorizes a person to reach the hostname. Creating the tunnel and setting the policy are separate steps.

For a new tunnel, **Open tunnels in browser** in the dashboard takes you to the [tunnel setup page](https://dash.cloudflare.com/?to=/:account/tunnels). Follow the [tunnel setup instructions](https://developers.cloudflare.com/tunnel/get-started/) and protect the hostname before pairing. Automating that setup across accounts would require a [registered, domain-verified OAuth client](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/) with permission to manage account resources. Lookout does not request those permissions.

## One-time setup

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
